// Stripbay.app: one executable, four roles.
//
//   Stripbay                    Stripbay in the menu bar, with its server and its window: what the Dock, Spotlight,
//                               `stripbay open` and a click on a notification launch (host.swift). Without the
//                               window when macOS opens it at login.
//   Stripbay --background       the same without the window: opened by `stripbay service install`, and when the app
//                               starts again by itself (with --successor)
//   Stripbay '<notice json>'    posts the notice and exits (notifier.swift)
//   Stripbay --open-at-login [on|off]
//                               says whether macOS opens the app at login, after turning it on or off (login.swift)
//   Stripbay --icon <path>      writes the app icon (.icns), at build time
//
// Built from the sources by a server, the app finds that server in its Info.plist. Built as a package, it carries
// the binary of Stripbay in Contents/Helpers and asks it. A server has one app: a copy launched for a server that has
// its app hands over to it and quits (instance.swift).

import AppKit

let args = CommandLine.arguments.dropFirst()
if args.first == "--icon", let path = args.dropFirst().first {
  writeIcon(to: path)
  exit(0)
}
if args.first == "--open-at-login" { openAtLogin(args.dropFirst().first) }
let notice = args.first.flatMap { try? JSONDecoder().decode(Notice.self, from: Data($0.utf8)) }
let role: NSApplicationDelegate
if let notice {
  role = Notifier(notice: notice)
} else {
  let setup = readSetup()
  let opensWindow = !args.contains("--background")
  let host = StripbayApp(setup: setup, opensWindow: opensWindow)
  let hosts = host.hostServer(successor: args.contains("--successor"))
  role = hosts ? host : Copy(server: setup.server, opensWindow: opensWindow)
}
NSApplication.shared.delegate = role
NSApplication.shared.run()

// The server the app hosts, and the file that tells what the sources built the app from: a running app that reads
// another one starts again. A package has none, its binary is the one it was signed with.
struct Setup {
  let server: ServerPlan
  let stamp: String?
}

// What Info.plist says of the server: the sources write it there when they build the app, a package names its
// binary, which says how to run the server on this machine.
private struct Info: Decodable {
  let server: ServerPlan?
  let stamp: String?
  let binary: String?  // from Contents

  enum CodingKeys: String, CodingKey {
    case server = "StripbayServer"
    case stamp = "StripbayAppStamp"
    case binary = "StripbayBinary"
  }
}

func readSetup() -> Setup {
  let contents = Bundle.main.bundleURL.appendingPathComponent("Contents")
  do {
    let info = try PropertyListDecoder().decode(
      Info.self, from: Data(contentsOf: contents.appendingPathComponent("Info.plist")))
    if let server = info.server { return Setup(server: server, stamp: info.stamp) }
    guard let binary = info.binary else { throw SetupError("Info.plist names neither its server nor its binary") }
    return Setup(server: try serverPlan(of: contents.appendingPathComponent(binary)), stamp: nil)
  } catch {
    fail(error.localizedDescription)
  }
}

// What `stripbay serve --plan` says: the server of the home and port this app runs with, its environment included.
// Its error, when it fails.
private func serverPlan(of binary: URL) throws -> ServerPlan {
  let process = Process()
  process.executableURL = binary
  process.arguments = ["serve", "--plan"]
  let output = Pipe()
  let errors = Pipe()
  process.standardOutput = output
  process.standardError = errors
  try process.run()
  let plan = output.fileHandleForReading.readDataToEndOfFile()
  let said = String(decoding: errors.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
  process.waitUntilExit()
  guard process.terminationStatus == 0 else {
    throw SetupError(said.isEmpty ? "stripbay serve --plan exited with \(process.terminationStatus)" : said)
  }
  return try JSONDecoder().decode(ServerPlan.self, from: plan)
}

private struct SetupError: LocalizedError {
  let errorDescription: String?
  init(_ why: String) { errorDescription = why.trimmingCharacters(in: .whitespacesAndNewlines) }
}

// Launched from the Finder, the app has no terminal to say why it quits: it says it in an alert too. A package that
// updates itself may be a new version that does not start: the releases page has the previous one.
private func fail(_ why: String) -> Never {
  FileHandle.standardError.write(Data("Stripbay.app: \(why)\n".utf8))
  let alert = NSAlert()
  alert.alertStyle = .critical
  alert.messageText = "Stripbay cannot start its server"
  alert.informativeText = why
  if releasesPage != nil {
    alert.addButton(withTitle: "Open Releases Page")
    alert.addButton(withTitle: "Quit")
  }
  NSApplication.shared.activate(ignoringOtherApps: true)
  if alert.runModal() == .alertFirstButtonReturn, let releasesPage { NSWorkspace.shared.open(releasesPage) }
  exit(1)
}
