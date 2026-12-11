import AppKit
import UserNotifications

// Stripbay.app as the owner runs it: an icon in the menu bar that keeps the server running and tells how it is
// doing, and the window of the UI. The Dock icon belongs to the window: it is there while the window is open.
// Quitting from the window (Cmd-Q, the Dock) closes the UI only; quitting from the menu bar stops the server too.
final class StripbayApp: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
  static let rebuiltCheckEvery = 5.0

  private let setup: Setup
  private let opensWindow: Bool
  private let server: ServerHost
  private let builtFrom: String?  // what the stamp said when the app started
  private let launchedFrom: Int?  // the file of its executable when the app started
  private var name: AppName?  // held while the app hosts the server
  private var menuBar: MenuBarIcon?
  private var updates: Updates?  // a package that updates itself
  private var window: StripbayWindow?  // from its first showing until the UI is quit
  private var quittingEverything = false
  private var startingAgain = false
  private var atLogin = false
  private var awake: NSObjectProtocol?

  init(setup: Setup, opensWindow: Bool) {
    self.setup = setup
    self.opensWindow = opensWindow
    server = ServerHost(plan: setup.server)
    builtFrom = setup.stamp.flatMap { try? String(contentsOfFile: $0, encoding: .utf8) }
    launchedFrom = executableFile()
  }

  // Takes the name of the server's app, under which copies send what they were opened for (instance.swift). The app
  // that starts again in the place of this one takes it once this one has quit. False when another app hosts the
  // server.
  func hostServer(successor: Bool) -> Bool {
    let name = AppName(of: setup.server) { [weak self] opening in self?.open(opening) }
    self.name = name
    if successor {
      name.takeOnceFree()
      return true
    }
    return name.take()
  }

  // Set before launching ends: the URL or the notification click that launches the app arrives in between.
  func applicationWillFinishLaunching(_ notification: Notification) {
    NSApp.mainMenu = mainMenu()
    UNUserNotificationCenter.current().delegate = self
    atLogin = launchedAtLogin()
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    // The event that opens the app is not always there yet when it will finish launching.
    atLogin = atLogin || launchedAtLogin()
    replaceLoginAgent()
    refreshIconCacheIfChanged()
    // macOS slows down the timers of an app without a window: the server would be checked late.
    awake = ProcessInfo.processInfo.beginActivity(
      options: .userInitiatedAllowingIdleSystemSleep, reason: "Keeps Stripbay's server running")
    let updates = startUpdates(host: self, server: setup.server)
    self.updates = updates
    let menuBar = MenuBarIcon(port: setup.server.port, app: self, checksForUpdates: updates != nil)
    self.menuBar = menuBar
    server.onChange = { [weak self] state in
      menuBar.show(state)
      updates?.serverChanged(state)
      if state == .running { self?.window?.serverAnswers() }
    }
    server.watch()
    Timer.scheduledTimer(withTimeInterval: StripbayApp.rebuiltCheckEvery, repeats: true) { [weak self] _ in
      self?.startAgainIfRebuilt()
    }
    if opensWindow, !atLogin { DispatchQueue.main.async { self.present() } }
  }

  // Launched again while it runs, from Spotlight or the Dock.
  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
    present()
    return true
  }

  // `stripbay open` hands over the page to show: open -a Stripbay.app <url>.
  func application(_ application: NSApplication, open urls: [URL]) {
    present(urls.last)
  }

  // A click on a notification: its ticket, or the update that waits.
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler done: @escaping () -> Void
  ) {
    open(Opening(response.notification.request.content.userInfo))
    done()
  }

  // Shown while Stripbay is in front too: the notice may be about another ticket.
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

  // Asked to quit by the Dock or another app while the UI is open: the UI closes, Stripbay stays in the menu bar.
  // The session ending, or the menu bar, quits it all.
  func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
    if window?.isOpen == true, !quittingEverything, !sessionIsEnding() {
      quitUI(nil)
      return .terminateCancel
    }
    server.stop()
    return .terminateNow
  }

  @objc func openStripbay(_ sender: Any?) { present() }

  @objc func openInBrowser(_ sender: Any?) {
    NSWorkspace.shared.open(window?.page ?? setup.server.address)
  }

  // Cmd-Q: the window and its page go, with the Dock icon.
  @objc func quitUI(_ sender: Any?) {
    window?.close()
    window = nil
    startAgainIfRebuilt()
  }

  @objc func checkForUpdates(_ sender: Any?) {
    updates?.check()
  }

  @objc func quitEverything(_ sender: Any?) {
    quittingEverything = true
    NSApp.terminate(nil)
  }

  // A click on a notification, or what a copy of the app was opened for.
  private func open(_ opening: Opening) {
    switch opening {
    case .page(let page): present(page)
    case .update: updates?.check()
    }
  }

  private func present(_ page: URL? = nil) {
    let window = self.window ?? makeWindow()
    self.window = window
    window.present(page)
  }

  private func makeWindow() -> StripbayWindow {
    let window = StripbayWindow(server: setup.server.address) { [weak self] in self?.updates?.check() }
    window.onClose = { NSApp.setActivationPolicy(.accessory) }
    return window
  }

  // The app was built again, or replaced: the new one takes over, once no page is left to lose. The server stays. A
  // package learns its server from its environment: the new one is given the same. It hosts the server as the
  // successor of this one, which quits once it is launched.
  private func startAgainIfRebuilt() {
    guard window == nil, !startingAgain, rebuilt() else { return }
    startingAgain = true
    let environment = setup.server.environment.sorted { $0.key < $1.key }.flatMap { ["--env", "\($0.key)=\($0.value)"] }
    let open = Process()
    open.executableURL = URL(fileURLWithPath: "/usr/bin/open")
    open.arguments = ["-n", "-g", Bundle.main.bundlePath] + environment + ["--args", "--background", "--successor"]
    open.terminationHandler = { open in
      if open.terminationStatus == 0 { exit(0) }
      DispatchQueue.main.async { self.startingAgain = false }
    }
    do { try open.run() } catch { startingAgain = false }
  }

  // From the sources, the server writes its stamp once the new app is whole. A package is swapped whole, by its
  // updater: its executable is another file.
  private func rebuilt() -> Bool {
    if let path = setup.stamp {
      let stamp = try? String(contentsOfFile: path, encoding: .utf8)
      return stamp != nil && stamp != builtFrom
    }
    let file = executableFile()
    return file != nil && file != launchedFrom
  }
}

private func executableFile() -> Int? {
  guard let path = Bundle.main.executablePath else { return nil }
  return (try? FileManager.default.attributesOfItem(atPath: path))?[.systemFileNumber] as? Int
}

extension StripbayApp: UpdatesHost {
  func showUpdate(_ version: String?) {
    menuBar?.show(update: version)
  }

  // A background app is launched behind the app in front, and its plain activate() is turned down.
  func comeForward() {
    takePlaceInDock()
    NSApp.activate(ignoringOtherApps: true)
  }

  func stepBack() {
    if window?.isOpen != true { NSApp.setActivationPolicy(.accessory) }
  }

  // The window open or not, the app quits when Sparkle asks, and its server with it. The agents of the server stay.
  func prepareToBeReplaced(then: @escaping () -> Void) {
    quittingEverything = true
    server.stop(then: then)
  }
}

// Log out, restart and shut down say why they ask the app to quit.
private func sessionIsEnding() -> Bool {
  let quit = NSAppleEventManager.shared().currentAppleEvent
  return quit?.attributeDescriptor(forKeyword: kAEQuitReason) != nil
}
