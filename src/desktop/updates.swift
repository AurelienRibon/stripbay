import AppKit
import UserNotifications

#if SPARKLE
  import Sparkle
#endif

// Stripbay.app as people download it updates itself with Sparkle, from the feed its Info.plist names: a check a day,
// the new version with its notes, installed on a click only. The app stops its server, Sparkle quits it, replaces it
// and opens the new one, which starts a server on the new binary. Built from the sources, or as a package without
// the updater (the owner's own app follows main), the app has none.

// What the updates ask of the app.
protocol UpdatesHost: AnyObject {
  func showUpdate(_ version: String?)  // a version waits for the owner, nil once it has their attention
  func comeForward()  // Sparkle shows a window: a background app takes the front for it
  func stepBack()  // the window is gone
  func prepareToBeReplaced(then: @escaping () -> Void)  // quits for good from now on, stops the server
}

protocol Updates: AnyObject {
  func check()  // brings the update that waits in front, else checks the feed now
  func serverChanged(_ state: ServerState)
}

func startUpdates(host: UpdatesHost, server: ServerPlan) -> Updates? {
  #if SPARKLE
    return SparkleUpdates(host: host, server: server)
  #else
    return nil
  #endif
}

// The page people download a version from by hand, in the Info.plist of a package that updates itself.
let releasesPage = (Bundle.main.object(forInfoDictionaryKey: "StripbayReleases") as? String).flatMap {
  URL(string: $0)
}

#if SPARKLE
  final class SparkleUpdates: NSObject, Updates, SPUUpdaterDelegate, SPUStandardUserDriverDelegate {
    static let notice = "update"  // the identifier of its notification
    private static let served = "versionServed"  // the last CFBundleVersion whose server answered

    private let host: UpdatesHost
    private let server: ServerPlan
    private var controller: SPUStandardUpdaterController?
    private var toldDown = false

    init(host: UpdatesHost, server: ServerPlan) {
      self.host = host
      self.server = server
      super.init()
      controller = SPUStandardUpdaterController(startingUpdater: true, updaterDelegate: self, userDriverDelegate: self)
    }

    func check() {
      host.comeForward()
      controller?.checkForUpdates(nil)
    }

    // The new version is in place before anyone knows whether its server starts: one that stays down after an
    // update says so, and where to get the previous version.
    func serverChanged(_ state: ServerState) {
      let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String
      if state == .running { return UserDefaults.standard.set(version, forKey: Self.served) }
      let served = UserDefaults.standard.string(forKey: Self.served)
      guard state == .down, !toldDown, let served, served != version else { return }
      toldDown = true
      DispatchQueue.main.async { self.tellDown() }
    }

    // Sparkle quits the app to replace it: its server goes first, the new app starts its own.
    func updater(
      _ updater: SPUUpdater, shouldPostponeRelaunchForUpdate item: SUAppcastItem,
      untilInvokingBlock installHandler: @escaping () -> Void
    ) -> Bool {
      host.prepareToBeReplaced(then: installHandler)
      return true
    }

    // Also when it installs as the app quits, without a relaunch.
    func updater(_ updater: SPUUpdater, willInstallUpdate item: SUAppcastItem) {
      host.prepareToBeReplaced {}
    }

    // Found by the daily check, an update never shows a window of its own: the sidebar of the UI announces it, and it
    // waits for the owner in the menu bar and in a notification. Sparkle's window comes on a click only.
    var supportsGentleScheduledUpdateReminders: Bool { true }

    func standardUserDriverShouldHandleShowingScheduledUpdate(
      _ update: SUAppcastItem, andInImmediateFocus immediateFocus: Bool
    ) -> Bool {
      false
    }

    func standardUserDriverWillHandleShowingUpdate(
      _ handleShowingUpdate: Bool, forUpdate update: SUAppcastItem, state: SPUUserUpdateState
    ) {
      if handleShowingUpdate { return host.comeForward() }
      host.showUpdate(update.displayVersionString)
      notify(update.displayVersionString)
    }

    func standardUserDriverDidReceiveUserAttention(forUpdate update: SUAppcastItem) {
      host.showUpdate(nil)
      UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [Self.notice])
    }

    func standardUserDriverWillFinishUpdateSession() {
      host.showUpdate(nil)
      host.stepBack()
    }

    // Sparkle ends some steps with a modal alert, which a background app shows behind the app in front: the app
    // would stay modal with no way to reach it.
    func standardUserDriverWillShowModalAlert() { host.comeForward() }
    func standardUserDriverDidShowModalAlert() { host.stepBack() }

    private func notify(_ version: String) {
      let content = UNMutableNotificationContent()
      content.title = "Stripbay \(version) is available"
      content.body = "Click to see what is new and install it."
      content.userInfo = ["update": true]
      let request = UNNotificationRequest(identifier: Self.notice, content: content, trigger: nil)
      UNUserNotificationCenter.current().add(request)
    }

    private func tellDown() {
      let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
      let alert = NSAlert()
      alert.alertStyle = .critical
      alert.messageText = "Stripbay \(version) cannot start its server"
      alert.informativeText = """
        The update is installed, but its server does not answer on port \(server.port). Its log says why: \
        \((server.log as NSString).abbreviatingWithTildeInPath). The previous version is on the releases page.
        """
      alert.addButton(withTitle: "Open Releases Page")
      alert.addButton(withTitle: "Close")
      host.comeForward()
      if alert.runModal() == .alertFirstButtonReturn, let releasesPage { NSWorkspace.shared.open(releasesPage) }
      host.stepBack()
    }
  }
#endif
