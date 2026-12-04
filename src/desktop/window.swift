import AppKit
import UserNotifications
import WebKit

// The window of Docket: the UI of its server in a WKWebView. The Dock shows how many tickets need the owner, a
// closed window comes back from the Dock, and a click on a notification or `docket open` shows its page here.
final class DocketWindow: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
  private let pages: PagePolicy
  private var window: NSWindow!
  private var web: WKWebView!
  private var titleWatch: NSKeyValueObservation?

  init(server: URL) {
    pages = PagePolicy(server: server)
  }

  // Built before launching ends: the URL or the notification click that launches the app arrives in between.
  func applicationWillFinishLaunching(_ notification: Notification) {
    NSApp.setActivationPolicy(.regular)
    NSApp.mainMenu = mainMenu()
    UNUserNotificationCenter.current().delegate = self
    web = makeWebView()
    window = makeWindow(showing: web)
    titleWatch = web.observe(\.title) { [weak self] web, _ in self?.show(title: web.title ?? "") }
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    if web.url == nil { web.load(URLRequest(url: pages.server)) }
    present()
  }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
    present()
    return true
  }

  // `docket open` hands over the page to show: open -a Docket.app <url>.
  func application(_ application: NSApplication, open urls: [URL]) {
    guard let url = urls.last, pages.isServer(url) else { return }
    web.load(URLRequest(url: url))
    present()
  }

  // A click on a notification: its ticket.
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler done: @escaping () -> Void
  ) {
    let link = response.notification.request.content.userInfo["url"] as? String
    if let url = link.flatMap(URL.init(string:)), pages.isServer(url) { web.load(URLRequest(url: url)) }
    present()
    done()
  }

  // Shown while Docket is in front too: the notice may be about another ticket.
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    done([.banner, .list])
  }

  // A right click on the Dock icon: the page in the browser too, for what WebKit renders worse than a browser.
  func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
    let menu = NSMenu()
    let open = item("Open in Browser", "openInBrowser:")
    open.target = self
    menu.addItem(open)
    return menu
  }

  @objc func openInBrowser(_ sender: Any?) {
    let page = web.url.flatMap { pages.isServer($0) ? $0 : nil } ?? pages.server
    NSWorkspace.shared.open(page)
  }

  @objc func zoomIn(_ sender: Any?) { setZoom(web.pageZoom * 1.1) }
  @objc func zoomOut(_ sender: Any?) { setZoom(web.pageZoom / 1.1) }
  @objc func actualSize(_ sender: Any?) { setZoom(1) }

  // Docket.app is a background app (LSUIElement), for the notifier: macOS launches it behind the app in front, from
  // Spotlight too, and turns down a plain activate().
  private func present() {
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
  }

  // The title of the page, "(3) STOIC-12 … | Docket": what needs the owner becomes the badge of the Dock icon.
  private func show(title: String) {
    window.title = title
    let count = title.hasPrefix("(") ? title.dropFirst().prefix { $0.isNumber } : ""
    NSApp.dockTile.badgeLabel = count.isEmpty ? nil : String(count)
  }

  private func makeWebView() -> WKWebView {
    let web = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
    web.navigationDelegate = pages
    web.uiDelegate = pages
    web.allowsBackForwardNavigationGestures = true
    web.isInspectable = true
    let zoom = UserDefaults.standard.double(forKey: "pageZoom")
    web.pageZoom = zoom > 0 ? zoom : 1
    return web
  }

  // Closing it hides it: the app stays, and a click on its Dock icon brings it back where it was.
  private func makeWindow(showing web: WKWebView) -> NSWindow {
    let window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1440, height: 900),
      styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.contentView = web
    window.contentMinSize = NSSize(width: 720, height: 480)
    window.isReleasedWhenClosed = false
    window.tabbingMode = .disallowed
    window.center()
    window.setFrameAutosaveName("Docket")
    return window
  }

  private func setZoom(_ zoom: CGFloat) {
    web.pageZoom = min(3, max(0.5, zoom))
    UserDefaults.standard.set(Double(web.pageZoom), forKey: "pageZoom")
  }
}

// What a page may do in the window. Docket's own pages stay, those of other hosts open in the default browser;
// downloads land in ~/Downloads; the microphone and the file panel serve dictation and attachments; a server that
// does not answer gets its page back once it starts.
final class PagePolicy: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
  let server: URL
  private var unreachable: URL?  // a page of the server that failed, loaded again until it answers
  private var downloads: [WKDownload: URL] = [:]

  init(server: URL) {
    self.server = server
  }

  // The server answers on localhost and 127.0.0.1, on its port.
  func isServer(_ url: URL) -> Bool {
    url.scheme == "http" && isServerHost(url.host, url.port ?? 80)
  }

  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    if action.shouldPerformDownload { return decisionHandler(.download) }
    guard let url = action.request.url, leavesDocket(url, action) else { return decisionHandler(.allow) }
    openOutside(url)
    decisionHandler(.cancel)
  }

  // What the window cannot show is downloaded, as a browser does.
  func webView(
    _ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
    decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
  ) {
    decisionHandler(response.canShowMIMEType ? .allow : .download)
  }

  // target="_blank" and window.open: the default browser.
  func webView(
    _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
    for action: WKNavigationAction, windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    if let url = action.request.url { openOutside(url) }
    return nil
  }

  // Dictation: the server's pages get the microphone, macOS asks the owner once.
  func webView(
    _ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
    initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
    decisionHandler: @escaping (WKPermissionDecision) -> Void
  ) {
    decisionHandler(isServerHost(origin.host, origin.port) ? .grant : .deny)
  }

  // <input type="file"> of the attach button: WebKit leaves the panel to the app.
  func webView(
    _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo,
    completionHandler: @escaping ([URL]?) -> Void
  ) {
    guard let window = webView.window else { return completionHandler(nil) }
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection
    panel.canChooseDirectories = parameters.allowsDirectories
    panel.beginSheetModal(for: window) { answer in completionHandler(answer == .OK ? panel.urls : nil) }
  }

  // The server is stopped or restarting: a page says so, and the one that failed loads again every two seconds.
  func webView(
    _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error
  ) {
    let failure = error as NSError
    guard failure.domain == NSURLErrorDomain, failure.code != NSURLErrorCancelled,
      let url = failure.userInfo[NSURLErrorFailingURLErrorKey] as? URL, isServer(url)
    else { return }
    unreachable = url
    webView.loadHTMLString(unreachablePage(url), baseURL: nil)
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self, weak webView] in
      guard let self, let webView, self.unreachable == url else { return }
      webView.load(URLRequest(url: url))
    }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    if let url = webView.url, isServer(url) { unreachable = nil }
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    webView.reload()
  }

  func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
    download.delegate = self
  }

  func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
    download.delegate = self
  }

  func download(
    _ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
    completionHandler: @escaping (URL?) -> Void
  ) {
    let folder = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
    let file = freeFile(named: suggestedFilename, in: folder)
    downloads[download] = file
    completionHandler(file)
  }

  // The Downloads stack of the Dock bounces, as for a download of a browser.
  func downloadDidFinish(_ download: WKDownload) {
    guard let file = downloads.removeValue(forKey: download) else { return }
    DistributedNotificationCenter.default().post(name: .init("com.apple.DownloadFileFinished"), object: file.path)
  }

  func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
    downloads.removeValue(forKey: download)
  }

  // A page of another host, in the window or clicked in a frame (a link of a report), opens in the browser.
  private func leavesDocket(_ url: URL, _ action: WKNavigationAction) -> Bool {
    if isServer(url) || ["about", "blob", "data"].contains(url.scheme ?? "") { return false }
    return action.targetFrame?.isMainFrame != false || action.navigationType == .linkActivated
  }

  // As a browser would: a page cannot open a file or another app (file:, a custom scheme), whoever wrote its links.
  private func openOutside(_ url: URL) {
    if ["http", "https", "mailto"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
  }

  private func isServerHost(_ host: String?, _ port: Int) -> Bool {
    ["localhost", "127.0.0.1"].contains(host ?? "") && port == server.port ?? 80
  }
}

func unreachablePage(_ url: URL) -> String {
  """
  <meta name="color-scheme" content="light dark">
  <title>Docket</title>
  <body style="font: 15px -apple-system; display: grid; place-items: center; height: 90vh; color: gray">
  <p>Docket's server does not answer on port \(url.port ?? 80). This page comes back once it starts.</p>
  </body>
  """
}

// report.html, then report 2.html, report 3.html…
func freeFile(named name: String, in folder: URL) -> URL {
  let stem = (name as NSString).deletingPathExtension
  let suffix = (name as NSString).pathExtension
  var file = folder.appendingPathComponent(name)
  var copy = 2
  while FileManager.default.fileExists(atPath: file.path) {
    file = folder.appendingPathComponent(suffix.isEmpty ? "\(stem) \(copy)" : "\(stem) \(copy).\(suffix)")
    copy += 1
  }
  return file
}

// The menus of a Mac app. Without Edit, Cmd-C and Cmd-V do nothing in a web view.
func mainMenu() -> NSMenu {
  let bar = NSMenu()
  bar.add("Docket", [
    item("About Docket", "orderFrontStandardAboutPanel:"), .separator(),
    item("Hide Docket", "hide:", "h"), item("Hide Others", "hideOtherApplications:", "h", [.command, .option]),
    item("Show All", "unhideAllApplications:"), .separator(),
    item("Quit Docket", "terminate:", "q"),
  ])
  bar.add("Edit", [
    item("Undo", "undo:", "z"), item("Redo", "redo:", "z", [.command, .shift]), .separator(),
    item("Cut", "cut:", "x"), item("Copy", "copy:", "c"), item("Paste", "paste:", "v"),
    item("Paste and Match Style", "pasteAsPlainText:", "v", [.command, .option, .shift]),
    item("Select All", "selectAll:", "a"),
  ])
  bar.add("View", [
    item("Reload", "reload:", "r"), item("Back", "goBack:", "["), item("Forward", "goForward:", "]"), .separator(),
    item("Actual Size", "actualSize:", "0"), item("Zoom In", "zoomIn:", "+"), item("Zoom Out", "zoomOut:", "-"),
    .separator(), item("Open in Browser", "openInBrowser:"),
  ])
  NSApp.windowsMenu = bar.add("Window", [
    item("Minimize", "performMiniaturize:", "m"), item("Zoom", "performZoom:"), item("Close", "performClose:", "w"),
  ])
  return bar
}

func item(
  _ title: String, _ action: String, _ key: String = "", _ modifiers: NSEvent.ModifierFlags = .command
) -> NSMenuItem {
  let item = NSMenuItem(title: title, action: Selector(action), keyEquivalent: key)
  item.keyEquivalentModifierMask = modifiers
  return item
}

extension NSMenu {
  @discardableResult
  func add(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
    let menu = NSMenu(title: title)
    items.forEach(menu.addItem)
    let entry = NSMenuItem(title: title, action: nil, keyEquivalent: "")
    entry.submenu = menu
    addItem(entry)
    return menu
  }
}
