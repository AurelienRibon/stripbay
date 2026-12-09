// The notifier of Stripbay.app: posts one notice under Stripbay's name and icon, then exits. A click on it reaches the
// window (window.swift), which macOS launches when it is not running.

import AppKit
import UserNotifications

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

  let notice: Notice

  init(notice: Notice) {
    self.notice = notice
  }

  func applicationWillFinishLaunching(_ notification: Notification) {
    UNUserNotificationCenter.current().delegate = self
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    post(notice) { exit(0) }
    DispatchQueue.main.asyncAfter(deadline: .now() + Notifier.authorizationWait) { exit(0) }
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    done([.banner, .list])
  }
}

// Failures go to stderr, which the server writes to its log.
func post(_ notice: Notice, then done: @escaping () -> Void) {
  let center = UNUserNotificationCenter.current()
  center.requestAuthorization(options: [.alert]) { granted, error in
    guard granted else {
      report(error?.localizedDescription ?? "notifications are turned off for Stripbay in System Settings")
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
  FileHandle.standardError.write(Data("stripbay-notifier: \(message)\n".utf8))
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

// Stripbay's mark on the macOS icon grid: a bay in the brand color holding three strips, the middle one pulled out.
func writeIcon(to path: String) {
  let icon = NSImage(size: NSSize(width: 1024, height: 1024), flipped: true) { _ in
    let unit = 41.2  // one unit of the mark's 20 unit viewBox, which spans 824 px
    func rect(_ x: Double, _ y: Double, _ width: Double, _ height: Double) -> NSRect {
      NSRect(x: 100 + x * unit, y: 100 + y * unit, width: width * unit, height: height * unit)
    }
    hexColor("#fcdd5b").setFill()
    NSBezierPath(roundedRect: rect(0, 0, 20, 20), xRadius: 5.5 * unit, yRadius: 5.5 * unit).fill()
    hexColor("#141718").setFill()
    for (x, y) in [(3.4, 4.1), (6.8, 8.4), (3.4, 12.7)] {
      NSBezierPath(roundedRect: rect(x, y, 9.8, 3.2), xRadius: 1.3 * unit, yRadius: 1.3 * unit).fill()
    }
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

