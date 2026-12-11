// One Stripbay.app per server. The app that hosts it holds a name in the session, which macOS frees when the app
// exits, however it exits. Another copy launched for the same server (a build of the app that macOS picked for a
// click on a notification, a second app found by Spotlight) sends what it was opened for under that name, and quits:
// the app in place shows it. Apps of other servers (a demo, a test) run side by side.
//
//   copy launched ─▶ name of the server held? ─ no ─▶ it hosts the server (host.swift)
//                                              └ yes ─▶ page, notification or window sent to the host ─▶ quits

import AppKit
import UserNotifications

// What Stripbay.app is opened for: a page of the server in its window (the one the window shows when nil), or the
// update that waits. The userInfo of a click on its notifications says which.
enum Opening: Codable {
  case page(URL?)
  case update

  init(_ info: [AnyHashable: Any]) {
    self = info["update"] != nil ? .update : .page((info["url"] as? String).flatMap(URL.init(string:)))
  }
}

// The name of the server's app, under which copies send what they were opened for.
final class AppName {
  static let freeCheckEvery = 0.2

  private let name: CFString
  private let received: (Opening) -> Void
  private var port: CFMessagePort?

  init(of server: ServerPlan, received: @escaping (Opening) -> Void) {
    self.name = appName(of: server)
    self.received = received
  }

  // False when another app holds it. Refused for another reason, the app hosts the server all the same: better a
  // copy too many than no app.
  func take() -> Bool {
    var context = CFMessagePortContext(
      version: 0, info: Unmanaged.passUnretained(self).toOpaque(), retain: nil, release: nil, copyDescription: nil)
    var shouldFree: DarwinBoolean = false
    guard let port = CFMessagePortCreateLocal(nil, name, receiveMessage, &context, &shouldFree) else {
      return CFMessagePortCreateRemote(nil, name) == nil
    }
    CFRunLoopAddSource(CFRunLoopGetMain(), CFMessagePortCreateRunLoopSource(nil, port, 0), .commonModes)
    self.port = port
    return true
  }

  // The app that starts again in the place of another (host.swift) takes it once the other has quit.
  func takeOnceFree() {
    guard !take() else { return }
    Timer.scheduledTimer(withTimeInterval: AppName.freeCheckEvery, repeats: true) { [weak self] timer in
      if self?.take() != false { timer.invalidate() }
    }
  }

  fileprivate func receive(_ data: Data) {
    guard let opening = try? JSONDecoder().decode(Opening.self, from: data) else { return }
    received(opening)
  }
}

// A copy of Stripbay.app launched for a server another app hosts: what it was opened for goes to that app, then it
// quits. It shows nothing of its own.
final class Copy: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
  // The click on a notification that launches an app reaches it once launching is over.
  static let clickWait = 1.0
  static let sendWait = 2.0

  private let server: ServerPlan
  private let opensWindow: Bool

  init(server: ServerPlan, opensWindow: Bool) {
    self.server = server
    self.opensWindow = opensWindow
  }

  func applicationWillFinishLaunching(_ notification: Notification) {
    UNUserNotificationCenter.current().delegate = self
  }

  // Opened as an app (Spotlight, the Dock), the host shows its window. Opened in the menu bar only, nothing to send.
  func applicationDidFinishLaunching(_ notification: Notification) {
    DispatchQueue.main.asyncAfter(deadline: .now() + Copy.clickWait) {
      self.handOver(self.opensWindow ? .page(nil) : nil)
    }
  }

  func application(_ application: NSApplication, open urls: [URL]) {
    handOver(.page(urls.last))
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler done: @escaping () -> Void
  ) {
    done()
    handOver(Opening(response.notification.request.content.userInfo))
  }

  private func handOver(_ opening: Opening?) {
    if let opening { send(opening) }
    exit(0)
  }

  private func send(_ opening: Opening) {
    guard let host = CFMessagePortCreateRemote(nil, appName(of: server)),
      let data = try? JSONEncoder().encode(opening)
    else { return }
    let sent = CFMessagePortSendRequest(host, 0, data as CFData, Copy.sendWait, 0, nil, nil)
    if sent != kCFMessagePortSuccess {
      FileHandle.standardError.write(Data("Stripbay.app: the app of \(server.url) did not answer (\(sent))\n".utf8))
    }
  }
}

// Of the server, not of the app: apps under other identifiers (a build from the sources, a package) serve the same
// server on the same port.
private func appName(of server: ServerPlan) -> CFString {
  "com.aurelienribon.stripbay.app.\(server.port)" as CFString
}

private let receiveMessage: CFMessagePortCallBack = { _, _, data, info in
  guard let data, let info else { return nil }
  Unmanaged<AppName>.fromOpaque(info).takeUnretainedValue().receive(data as Data)
  return nil
}
