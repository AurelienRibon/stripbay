// Stripbay.app: one executable, three roles.
//
//   Stripbay                    Stripbay in the menu bar, with its server and its window: what the Dock, Spotlight,
//                               `stripbay open` and a click on a notification launch (host.swift)
//   Stripbay --background       the same without the window: at login, and when the app starts again by itself
//   Stripbay '<notice json>'    posts the notice and exits (notifier.swift)
//   Stripbay --icon <path>      writes the app icon (.icns), at build time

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

// What the server wrote into Info.plist when it built the app.
struct Setup: Decodable {
  let server: ServerPlan
  let stamp: String  // the file that tells what the app was built from

  enum CodingKeys: String, CodingKey {
    case server = "StripbayServer"
    case stamp = "StripbayAppStamp"
  }
}

func readSetup() -> Setup {
  let plist = Bundle.main.bundleURL.appendingPathComponent("Contents/Info.plist")
  do {
    return try PropertyListDecoder().decode(Setup.self, from: Data(contentsOf: plist))
  } catch {
    FileHandle.standardError.write(Data("Stripbay.app: \(plist.path) does not name its server: \(error)\n".utf8))
    exit(1)
  }
}
