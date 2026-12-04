// Docket.app: one executable, two roles.
//
//   Docket                    the window of Docket on the server its Info.plist names: what the Dock, Spotlight,
//                             `docket open` and a click on a notification launch (window.swift)
//   Docket '<notice json>'    posts the notice and exits (notifier.swift)
//   Docket --icon <path>      writes the app icon (.icns), at build time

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
  role = DocketWindow(server: serverURL())
}
NSApplication.shared.delegate = role
NSApplication.shared.run()

// Written into Info.plist when the server builds the app.
func serverURL() -> URL {
  let written = Bundle.main.object(forInfoDictionaryKey: "DocketServerURL") as? String
  return written.flatMap(URL.init(string:)) ?? URL(string: "http://localhost:7878")!
}
