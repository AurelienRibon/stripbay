import AppKit
import WebKit

// The window of Stripbay: the UI of its server in a WKWebView. While it is open Stripbay has its Dock icon, with how
// many tickets need the owner as its badge. Closed, it keeps its page for the next time it is shown. Its pages may ask
// the app to check for updates (AppBridge).
final class StripbayWindow: NSObject, NSWindowDelegate {
  var onClose: () -> Void = {}
  private(set) var isOpen = false
  private let pages: PagePolicy
  private let web: WKWebView
  private let window: NSWindow
  private var titleWatch: NSKeyValueObservation?

  init(server: URL, checkForUpdates: @escaping () -> Void) {
    pages = PagePolicy(server: server)
    web = makeWebView(pages, AppBridge(pages: pages, checkForUpdates: checkForUpdates))
    window = makeWindow(showing: web)
    super.init()
    window.delegate = self
    titleWatch = web.observe(\.title) { [weak self] web, _ in self?.show(title: web.title ?? "") }
  }

  // The page of the server it is on.
  var page: URL? {
    web.url.flatMap { pages.isServer($0) ? $0 : nil }
  }

  // In front, on this page of the server, else on the one it was on, or the home the first time. Stripbay.app is a
  // background app (LSUIElement), which macOS launches behind the app in front, from Spotlight too, and whose
  // plain activate() it turns down: the window takes a Dock icon and the front by force.
  func present(_ page: URL? = nil) {
    if let page, pages.isServer(page) {
      open(page)
    } else if web.url == nil {
      web.load(URLRequest(url: pages.server))
    }
    isOpen = true
    takePlaceInDock()
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
  }

  func close() {
    window.close()
  }

  // The page that waits for the server comes back at once.
  func serverAnswers() {
    pages.retry(in: web)
  }

  func windowWillClose(_ notification: Notification) {
    isOpen = false
    onClose()
  }

  // The actions of the View menu reach the delegate of the window in front.
  @objc func zoomIn(_ sender: Any?) { setZoom(web.pageZoom * 1.1) }
  @objc func zoomOut(_ sender: Any?) { setZoom(web.pageZoom / 1.1) }
  @objc func actualSize(_ sender: Any?) { setZoom(1) }

  // The pages as a 2560 px screen lays them out, whatever the size of this window: a look at wide layouts from a
  // laptop. Again, or Actual Size, comes back. Not kept from one launch to the next.
  @objc func wideScreen(_ sender: Any?) {
    let wide = web.bounds.width / 2560
    web.pageZoom = abs(web.pageZoom - wide) < 0.001 ? keptZoom() : wide
  }

  // The title of the page, "(3) STORM-12 … | Stripbay": what needs the owner becomes the badge of the Dock icon.
  private func show(title: String) {
    window.title = title
    let count = title.hasPrefix("(") ? title.dropFirst().prefix { $0.isNumber } : ""
    NSApp.dockTile.badgeLabel = count.isEmpty ? nil : String(count)
  }

  private func setZoom(_ zoom: CGFloat) {
    web.pageZoom = min(3, max(0.5, zoom))
    UserDefaults.standard.set(Double(web.pageZoom), forKey: "pageZoom")
  }

  // The page shown opens it as one of its links (stripbayOpen, web/src/lib/app-bridge.ts): no reload, no white flash,
  // a ticket comes in with its motion once the window is in sight, and Back returns where the owner was. Loaded when
  // no page of the server takes it: none shown yet, the server unreachable, a page still loading.
  private func open(_ page: URL) {
    guard self.page != nil else {
      web.load(URLRequest(url: page))
      return
    }
    let script = "return window.stripbayOpen?.(url) === true"
    web.callAsyncJavaScript(script, arguments: ["url": page.absoluteString], in: nil, in: .page) { [weak self] result in
      if case .success(let taken as Bool) = result, taken { return }
      self?.web.load(URLRequest(url: page))
    }
  }
}

private func makeWebView(_ pages: PagePolicy, _ bridge: AppBridge) -> WKWebView {
  let configuration = WKWebViewConfiguration()
  configuration.userContentController.add(bridge, name: AppBridge.name)
  let web = WKWebView(frame: .zero, configuration: configuration)
  web.navigationDelegate = pages
  web.uiDelegate = pages
  // A horizontal swipe scrolls the page, it never goes back or forward: the pages have their own buttons for that.
  web.allowsBackForwardNavigationGestures = false
  web.isInspectable = true
  web.pageZoom = keptZoom()
  return web
}

// Closing it hides it: the page stays for the next time it is shown.
// The zoom the owner left the pages at, 1 until he sets one.
private func keptZoom() -> CGFloat {
  let zoom = UserDefaults.standard.double(forKey: "pageZoom")
  return zoom > 0 ? zoom : 1
}

private func makeWindow(showing web: WKWebView) -> NSWindow {
  let window = NSWindow(
    contentRect: NSRect(x: 0, y: 0, width: 1440, height: 900),
    styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
  window.contentView = web
  window.contentMinSize = NSSize(width: 720, height: 480)
  window.isReleasedWhenClosed = false
  window.tabbingMode = .disallowed
  window.center()
  window.setFrameAutosaveName("Stripbay")
  return window
}

// What a page may do in the window. Stripbay's own pages stay, those of other hosts open in the default browser;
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
    guard let url = action.request.url, leavesStripbay(url, action) else { return decisionHandler(.allow) }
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

  // Loads the page that failed again, without waiting for its turn.
  func retry(in webView: WKWebView) {
    if let unreachable { webView.load(URLRequest(url: unreachable)) }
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
  private func leavesStripbay(_ url: URL, _ action: WKNavigationAction) -> Bool {
    if isServer(url) || ["about", "blob", "data"].contains(url.scheme ?? "") { return false }
    return action.targetFrame?.isMainFrame != false || action.navigationType == .linkActivated
  }

  // As a browser would: a page cannot open a file or another app (file:, a custom scheme), whoever wrote its links.
  private func openOutside(_ url: URL) {
    if ["http", "https", "mailto"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
  }

  func isServerHost(_ host: String?, _ port: Int) -> Bool {
    ["localhost", "127.0.0.1"].contains(host ?? "") && port == server.port ?? 80
  }
}

// What the pages of the server may ask of the app, by window.webkit.messageHandlers.stripbay.postMessage(<what>):
// "checkForUpdates", the check of the menu bar. Another page is not heard, a frame of a report neither.
final class AppBridge: NSObject, WKScriptMessageHandler {
  static let name = "stripbay"

  private let pages: PagePolicy
  private let checkForUpdates: () -> Void

  init(pages: PagePolicy, checkForUpdates: @escaping () -> Void) {
    self.pages = pages
    self.checkForUpdates = checkForUpdates
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    let origin = message.frameInfo.securityOrigin
    guard message.frameInfo.isMainFrame, origin.protocol == "http", pages.isServerHost(origin.host, origin.port)
    else { return }
    if message.body as? String == "checkForUpdates" { checkForUpdates() }
  }
}

func unreachablePage(_ url: URL) -> String {
  """
  <meta name="color-scheme" content="light dark">
  <title>Stripbay</title>
  <body style="font: 15px -apple-system; display: grid; place-items: center; height: 90vh; color: gray">
  <p>Stripbay's server does not answer on port \(url.port ?? 80). This page comes back once it starts.</p>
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
  bar.add("Stripbay", [
    item("About Stripbay", "orderFrontStandardAboutPanel:"), .separator(),
    item("Hide Stripbay", "hide:", "h"), item("Hide Others", "hideOtherApplications:", "h", [.command, .option]),
    item("Show All", "unhideAllApplications:"), .separator(),
    item("Quit Stripbay", "quitUI:", "q"),
  ])
  bar.add("Edit", [
    item("Undo", "undo:", "z"), item("Redo", "redo:", "z", [.command, .shift]), .separator(),
    item("Cut", "cut:", "x"), item("Copy", "copy:", "c"), item("Paste", "paste:", "v"),
    item("Paste and Match Style", "pasteAsPlainText:", "v", [.command, .option, .shift]),
    item("Select All", "selectAll:", "a"),
  ])
  bar.add("View", [
    item("Reload", "reload:", "r"), item("Back", "goBack:", "["), item("Forward", "goForward:", "]"), .separator(),
    item("Actual Size", "actualSize:", "0"), alternate("As on a 2560 px Screen", "wideScreen:", "0"),
    item("Zoom In", "zoomIn:", "+"), item("Zoom Out", "zoomOut:", "-"),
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

// Takes the place of the item before it while Option is held: same key, with Option.
func alternate(_ title: String, _ action: String, _ key: String) -> NSMenuItem {
  let entry = item(title, action, key, [.command, .option])
  entry.isAlternate = true
  return entry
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
