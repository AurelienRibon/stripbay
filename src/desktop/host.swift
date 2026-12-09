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
  private var menuBar: MenuBarIcon?
  private var window: StripbayWindow?  // from its first showing until the UI is quit
  private var quittingEverything = false
  private var startingAgain = false
  private var awake: NSObjectProtocol?

  init(setup: Setup, opensWindow: Bool) {
    self.setup = setup
    self.opensWindow = opensWindow
    server = ServerHost(plan: setup.server)
    builtFrom = setup.stamp.flatMap { try? String(contentsOfFile: $0, encoding: .utf8) }
    launchedFrom = executableFile()
  }

  // Set before launching ends: the URL or the notification click that launches the app arrives in between.
  func applicationWillFinishLaunching(_ notification: Notification) {
    NSApp.mainMenu = mainMenu()
    UNUserNotificationCenter.current().delegate = self
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    // macOS slows down the timers of an app without a window: the server would be checked late.
    awake = ProcessInfo.processInfo.beginActivity(
      options: .userInitiatedAllowingIdleSystemSleep, reason: "Keeps Stripbay's server running")
    let menuBar = MenuBarIcon(port: setup.server.port, app: self)
    self.menuBar = menuBar
    server.onChange = { [weak self] state in
      menuBar.show(state)
      if state == .running { self?.window?.serverAnswers() }
    }
    server.watch()
    Timer.scheduledTimer(withTimeInterval: StripbayApp.rebuiltCheckEvery, repeats: true) { [weak self] _ in
      self?.startAgainIfRebuilt()
    }
    if opensWindow { DispatchQueue.main.async { self.present() } }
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

  // A click on a notification: its ticket.
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler done: @escaping () -> Void
  ) {
    let link = response.notification.request.content.userInfo["url"] as? String
    present(link.flatMap(URL.init(string:)))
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

  @objc func quitEverything(_ sender: Any?) {
    quittingEverything = true
    NSApp.terminate(nil)
  }

  private func present(_ page: URL? = nil) {
    let window = self.window ?? makeWindow()
    self.window = window
    window.present(page)
  }

  private func makeWindow() -> StripbayWindow {
    let window = StripbayWindow(server: setup.server.address)
    window.onClose = { NSApp.setActivationPolicy(.accessory) }
    return window
  }

  // The app was built again, or replaced: the new one takes over, once no page is left to lose. The server stays. A
  // package learns its server from its environment: the new one is given the same.
  private func startAgainIfRebuilt() {
    guard window == nil, !startingAgain, rebuilt() else { return }
    startingAgain = true
    let environment = setup.server.environment.sorted { $0.key < $1.key }.flatMap { ["--env", "\($0.key)=\($0.value)"] }
    let open = Process()
    open.executableURL = URL(fileURLWithPath: "/usr/bin/open")
    open.arguments = ["-n", "-g", Bundle.main.bundlePath] + environment + ["--args", "--background"]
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

// Log out, restart and shut down say why they ask the app to quit.
private func sessionIsEnding() -> Bool {
  let quit = NSAppleEventManager.shared().currentAppleEvent
  return quit?.attributeDescriptor(forKeyword: kAEQuitReason) != nil
}
