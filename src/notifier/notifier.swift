// Docket.app: shows Docket's notifications under Docket's own name and icon, so a click on one opens the
// ticket in the browser instead of Script Editor.
//
//   docket-notifier '<notice json>'   posts the notice and exits
//   docket-notifier                   what macOS runs on a click: opens the notice's URL and exits
//   docket-notifier --icon <path>     writes the app icon (.icns), at build time

import AppKit
import UserNotifications

let args = CommandLine.arguments.dropFirst()
if args.first == "--icon", let path = args.dropFirst().first {
  writeIcon(to: path)
  exit(0)
}
let notice = args.first.flatMap { try? JSONDecoder().decode(Notice.self, from: Data($0.utf8)) }
let notifier = Notifier(notice: notice)
NSApplication.shared.delegate = notifier
NSApplication.shared.run()

struct Notice: Decodable {
  let title: String
  let subtitle: String
  let body: String
  let color: String  // #rgb or #rrggbb, behind the badge
  let badge: String  // a letter or two on the color
  let url: String
}

final class Notifier: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
  // The first notice asks the owner for permission, and waits for the answer.
  static let authorizationWait = 120.0
  static let clickWait = 5.0

  let notice: Notice?

  init(notice: Notice?) {
    self.notice = notice
  }

  // A click on a notice reaches the delegate set before launching ends.
  func applicationWillFinishLaunching(_ notification: Notification) {
    UNUserNotificationCenter.current().delegate = self
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    guard let notice else { return quit(after: Notifier.clickWait) }
    post(notice) { exit(0) }
    quit(after: Notifier.authorizationWait)
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler done: @escaping () -> Void
  ) {
    let url = response.notification.request.content.userInfo["url"] as? String
    if let url = url.flatMap(URL.init(string:)) { NSWorkspace.shared.open(url) }
    done()
    quit(after: 0)
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    done([.banner, .list])
  }

  private func quit(after seconds: Double) {
    DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { exit(0) }
  }
}

// Failures go to stderr, which the server writes to its log.
func post(_ notice: Notice, then done: @escaping () -> Void) {
  let center = UNUserNotificationCenter.current()
  center.requestAuthorization(options: [.alert]) { granted, error in
    guard granted else {
      report(error?.localizedDescription ?? "notifications are turned off for Docket in System Settings")
      return done()
    }
    let content = UNMutableNotificationContent()
    content.title = notice.title
    content.subtitle = notice.subtitle
    content.body = notice.body
    content.userInfo = ["url": notice.url]
    if let badge = badgeAttachment(notice) { content.attachments = [badge] }
    let request = UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)
    center.add(request) { error in
      if let error { report(error.localizedDescription) }
      done()
    }
  }
}

func report(_ message: String) {
  FileHandle.standardError.write(Data("docket-notifier: \(message)\n".utf8))
}

// The app's color with its letter, shown beside the text.
func badgeAttachment(_ notice: Notice) -> UNNotificationAttachment? {
  let side = 128.0
  let image = NSImage(size: NSSize(width: side, height: side), flipped: false) { rect in
    hexColor(notice.color).setFill()
    NSBezierPath(roundedRect: rect, xRadius: side * 0.22, yRadius: side * 0.22).fill()
    let text = NSAttributedString(
      string: notice.badge,
      attributes: [
        .font: NSFont.systemFont(ofSize: side * 0.5, weight: .semibold), .foregroundColor: NSColor.white,
      ])
    let size = text.size()
    text.draw(at: NSPoint(x: (side - size.width) / 2, y: (side - size.height) / 2))
    return true
  }
  let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).png")
  guard let png = pngData(image, pixels: Int(side)), (try? png.write(to: file)) != nil else { return nil }
  return try? UNNotificationAttachment(identifier: "badge", url: file)
}

func hexColor(_ hex: String) -> NSColor {
  var digits = String(hex.dropFirst())
  if digits.count == 3 { digits = digits.map { "\($0)\($0)" }.joined() }
  let value = UInt32(digits, radix: 16) ?? 0x6366f1
  return NSColor(
    srgbRed: CGFloat((value >> 16) & 0xff) / 255, green: CGFloat((value >> 8) & 0xff) / 255,
    blue: CGFloat(value & 0xff) / 255, alpha: 1)
}

// Docket's favicon on the macOS icon grid: a dark rounded square, a dot and two lines.
func writeIcon(to path: String) {
  let icon = NSImage(size: NSSize(width: 1024, height: 1024), flipped: true) { _ in
    let unit = 51.5  // one unit of the favicon's 20 unit viewBox, its 16 unit square spanning 824 px
    func point(_ x: Double, _ y: Double) -> NSPoint { NSPoint(x: 100 + (x - 2) * unit, y: 100 + (y - 2) * unit) }
    NSColor(srgbRed: 0x14 / 255, green: 0x17 / 255, blue: 0x18 / 255, alpha: 1).setFill()
    NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 4.5 * unit, yRadius: 4.5 * unit)
      .fill()
    let ink = NSColor(srgbRed: 0xf0 / 255, green: 0xf2 / 255, blue: 0xf2 / 255, alpha: 1)
    ink.set()
    let dot = point(6.6, 6.6)
    NSBezierPath(ovalIn: NSRect(x: dot.x - 1.5 * unit, y: dot.y - 1.5 * unit, width: 3 * unit, height: 3 * unit)).fill()
    let lines = NSBezierPath()
    lines.lineWidth = 1.6 * unit
    lines.lineCapStyle = .round
    lines.move(to: point(6, 11.2))
    lines.line(to: point(14, 11.2))
    lines.move(to: point(6, 14.2))
    lines.line(to: point(11, 14.2))
    lines.stroke()
    return true
  }
  let url = URL(fileURLWithPath: path) as CFURL
  let sizes = [16, 32, 64, 128, 256, 512, 1024]
  guard let icns = CGImageDestinationCreateWithURL(url, "com.apple.icns" as CFString, sizes.count, nil) else { exit(1) }
  for pixels in sizes {
    guard let image = cgImage(icon, pixels: pixels) else { exit(1) }
    CGImageDestinationAddImage(icns, image, nil)
  }
  if !CGImageDestinationFinalize(icns) { exit(1) }
}

func cgImage(_ image: NSImage, pixels: Int) -> CGImage? {
  var rect = NSRect(x: 0, y: 0, width: pixels, height: pixels)
  return image.cgImage(forProposedRect: &rect, context: nil, hints: nil)
}

func pngData(_ image: NSImage, pixels: Int) -> Data? {
  cgImage(image, pixels: pixels).flatMap { NSBitmapImageRep(cgImage: $0).representation(using: .png, properties: [:]) }
}

