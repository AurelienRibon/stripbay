// The notifier of Docket.app: posts one notice under Docket's name and icon, then exits. A click on it reaches the
// window (window.swift), which macOS launches when it is not running. It never starts an NSApplication: LaunchServices
// never hears of it, so Docket.app, a regular app, shows no Dock icon while it posts.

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

final class Notifier: NSObject, UNUserNotificationCenterDelegate {
  // The first notice asks the owner for permission, and waits for the answer.
  static let authorizationWait = 120.0

  let notice: Notice

  init(notice: Notice) {
    self.notice = notice
  }

  func run() -> Never {
    UNUserNotificationCenter.current().delegate = self
    post(notice) { exit(0) }
    DispatchQueue.main.asyncAfter(deadline: .now() + Notifier.authorizationWait) { exit(0) }
    dispatchMain()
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
  let image = Picture(side: side, flipped: false) { rect in
    hexColor(notice.color).setFill()
    NSBezierPath(roundedRect: rect, xRadius: side * 0.22, yRadius: side * 0.22).fill()
    let text = NSAttributedString(
      string: notice.badge,
      attributes: [
        .font: NSFont.systemFont(ofSize: side * 0.5, weight: .semibold), .foregroundColor: NSColor.white,
      ])
    let size = text.size()
    text.draw(at: NSPoint(x: (side - size.width) / 2, y: (side - size.height) / 2))
  }
  let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).png")
  guard let png = image.png(pixels: Int(side)), (try? png.write(to: file)) != nil else { return nil }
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
  let icon = Picture(side: 1024, flipped: true) { _ in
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
  }
  let url = URL(fileURLWithPath: path) as CFURL
  let sizes = [16, 32, 64, 128, 256, 512, 1024]
  guard let icns = CGImageDestinationCreateWithURL(url, "com.apple.icns" as CFString, sizes.count, nil) else { exit(1) }
  for pixels in sizes {
    guard let image = icon.cgImage(pixels: pixels) else { exit(1) }
    CGImageDestinationAddImage(icns, image, nil)
  }
  if !CGImageDestinationFinalize(icns) { exit(1) }
}

// A square drawn with AppKit into a bitmap of CoreGraphics. Never an NSImage: rendering one reaches the window
// server, which registers the process with LaunchServices, and Docket would show in the Dock while it notifies.
struct Picture {
  let side: CGFloat  // the size the drawing is made for, scaled to the pixels asked
  let flipped: Bool
  let draw: (NSRect) -> Void

  func cgImage(pixels: Int) -> CGImage? {
    guard let sRGB = CGColorSpace(name: CGColorSpace.sRGB),
      let context = CGContext(
        data: nil, width: pixels, height: pixels, bitsPerComponent: 8, bytesPerRow: 0, space: sRGB,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    else { return nil }
    context.scaleBy(x: CGFloat(pixels) / side, y: CGFloat(pixels) / side)
    if flipped {
      context.translateBy(x: 0, y: side)
      context.scaleBy(x: 1, y: -1)
    }
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: flipped)
    draw(NSRect(x: 0, y: 0, width: side, height: side))
    NSGraphicsContext.restoreGraphicsState()
    return context.makeImage()
  }

  func png(pixels: Int) -> Data? {
    cgImage(pixels: pixels).flatMap { NSBitmapImageRep(cgImage: $0).representation(using: .png, properties: [:]) }
  }
}

