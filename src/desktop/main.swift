// Stripbay.app: one executable, three roles.
//
//   Stripbay                    Stripbay in the menu bar, with its server and its window: what the Dock, Spotlight,
//                               `stripbay open` and a click on a notification launch (host.swift)
//   Stripbay --background       the same without the window: at login, and when the app starts again by itself
//   Stripbay '<notice json>'    posts the notice and exits (notifier.swift)
//   Stripbay --icon <path>      writes the app icon (.icns), at build time
//
// Built from the sources by a server, the app finds that server in its Info.plist. Built as a package, it carries
// the binary of Stripbay in Contents/Resources and asks it.

import AppKit

let args = CommandLine.arguments.dropFirst()
if args.first == "--icon", let path = args.dropFirst().first {
  writeIcon(to: path)
  exit(0)
}
let notice = args.first.flatMap { try? JSONDecoder().decode(Notice.self, from: Data($0.utf8)) }
let role: NSApplicationDelegate
if let notice {
  role = Notifier(notice: notice)
} else {
  role = StripbayApp(setup: readSetup(), opensWindow: !args.contains("--background"))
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
  let binary: String?  // in Contents/Resources

  enum CodingKeys: String, CodingKey {
    case server = "StripbayServer"
    case stamp = "StripbayAppStamp"
    case binary = "StripbayBinary"
  }
}

func readSetup() -> Setup {
  let plist = Bundle.main.bundleURL.appendingPathComponent("Contents/Info.plist")
  do {
    let info = try PropertyListDecoder().decode(Info.self, from: Data(contentsOf: plist))
    if let server = info.server { return Setup(server: server, stamp: info.stamp) }
    if let binary = info.binary { return Setup(server: try serverPlan(of: binary), stamp: nil) }
    fail("\(plist.path) names neither its server nor its binary")
  } catch {
    fail("\(plist.path) does not tell how to run its server: \(error)")
  }
}

// What `stripbay serve --plan` says: the server of the home and port this app runs with, its environment included.
private func serverPlan(of binary: String) throws -> ServerPlan {
  let process = Process()
  process.executableURL = Bundle.main.resourceURL!.appendingPathComponent(binary)
  process.arguments = ["serve", "--plan"]
  let output = Pipe()
  process.standardOutput = output
  try process.run()
  let plan = output.fileHandleForReading.readDataToEndOfFile()
  process.waitUntilExit()
  return try JSONDecoder().decode(ServerPlan.self, from: plan)
}

private func fail(_ why: String) -> Never {
  FileHandle.standardError.write(Data("Stripbay.app: \(why)\n".utf8))
  exit(1)
}
