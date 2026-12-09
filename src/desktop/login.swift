import AppKit
import ServiceManagement

// Stripbay.app opens at login as itself: macOS lists it under its name and icon in Login Items, and starts it without
// arguments. macOS only lets an app register itself: `stripbay service`, the doctor and Settings ask its executable.

// Stripbay --open-at-login [on|off]: turns it on or off, then prints where it stands: on, off, or approval when macOS
// waits for the owner in System Settings, which opens there.
func openAtLogin(_ change: String?) -> Never {
  do {
    switch change {
    case nil: break
    case "on": try SMAppService.mainApp.register()
    case "off": try SMAppService.mainApp.unregister()
    default: throw LoginError("expected on or off, got \(change ?? "")")
    }
  } catch {
    FileHandle.standardError.write(Data("\(error.localizedDescription)\n".utf8))
    exit(1)
  }
  let status = SMAppService.mainApp.status
  if change == "on", status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
  print(status == .enabled ? "on" : status == .requiresApproval ? "approval" : "off")
  exit(0)
}

// Started by macOS at login, the app has no business opening its window: the event that opens it says so.
// keyAELaunchedAsLogInItem is the value keyAEPropData carries, not a keyword to read an attribute by.
func launchedAtLogin() -> Bool {
  guard let event = NSAppleEventManager.shared().currentAppleEvent else { return false }
  return event.eventID == kAEOpenApplication
    && event.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
}

// A LaunchAgent that opens this app at login through /usr/bin/open, which macOS lists as "open": the app registers
// itself in its place.
func replaceLoginAgent() {
  let agent = URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent(
    "Library/LaunchAgents/dev.stripbay.app.plist")
  let bundle = Bundle.main.bundleURL.resolvingSymlinksInPath().path
  guard let job = NSDictionary(contentsOf: agent), let program = job["ProgramArguments"] as? [String],
    program.contains(where: { URL(fileURLWithPath: $0).resolvingSymlinksInPath().path == bundle })
  else { return }
  do {
    try SMAppService.mainApp.register()
    try FileManager.default.removeItem(at: agent)
  } catch {
    FileHandle.standardError.write(Data("Stripbay.app: the LaunchAgent stays: \(error.localizedDescription)\n".utf8))
  }
}

private struct LoginError: LocalizedError {
  let errorDescription: String?
  init(_ why: String) { errorDescription = why }
}
