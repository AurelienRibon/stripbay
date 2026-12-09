import AppKit

// Stripbay in the menu bar: its icon tells how the server is doing and when a new version waits, its menu opens the
// window, checks for updates and quits Stripbay, server included.
final class MenuBarIcon {
  static let pulseEvery = 0.6

  private let icon = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
  private let status = NSMenuItem(title: "", action: nil, keyEquivalent: "")
  private let checkForUpdates = item("Check for Updates…", "checkForUpdates:")
  private let port: Int
  private var pulse: Timer?
  private var state = ServerState.starting
  private var update: String?  // the version that waits for the owner

  // The actions of the menu go to `app`.
  init(port: Int, app: StripbayApp, checksForUpdates: Bool) {
    self.port = port
    icon.button?.toolTip = Bundle.main.object(forInfoDictionaryKey: "CFBundleName") as? String
    let menu = NSMenu()
    menu.autoenablesItems = false
    status.isEnabled = false
    let actions = [
      [item("Open Stripbay", "openStripbay:"), item("Open in Browser", "openInBrowser:"), .separator()],
      checksForUpdates ? [checkForUpdates] : [],
      [item("Quit Stripbay and Its Server", "quitEverything:")],
    ].joined()
    actions.forEach { $0.target = app }
    ([status, .separator()] + actions).forEach(menu.addItem)
    icon.menu = menu
    show(.starting)
  }

  func show(_ state: ServerState) {
    self.state = state
    status.title = line(state)
    pulse?.invalidate()
    pulse = nil
    icon.button?.appearsDisabled = state == .down
    switch state {
    case .running: icon.button?.image = statusGlyph(badge: update == nil ? nil : "arrow.down.circle.fill")
    case .held: icon.button?.image = statusGlyph(badge: "exclamationmark.circle.fill")
    case .down: icon.button?.image = statusGlyph(badge: "xmark.circle.fill")
    case .starting, .updating: startPulse()
    }
  }

  // A new version found by the daily check, nil once the owner has seen it.
  func show(update: String?) {
    self.update = update
    checkForUpdates.title = update.map { "Install Stripbay \($0)…" } ?? "Check for Updates…"
    show(state)
  }

  private func line(_ state: ServerState) -> String {
    switch state {
    case .starting: return "Starting the server…"
    case .running: return "Server running on port \(port)"
    case .updating: return "Updating to the latest version…"
    case .held(let why): return why
    case .down: return "Server not answering on port \(port)"
    }
  }

  // The pulled strip of the glyph blinks while the server is on its way.
  private func startPulse() {
    var lit = false
    let beat = { [weak self] in
      lit.toggle()
      self?.icon.button?.image = statusGlyph(solid: lit)
    }
    beat()
    pulse = Timer.scheduledTimer(withTimeInterval: MenuBarIcon.pulseEvery, repeats: true) { _ in beat() }
  }
}

// The glyph of Stripbay's mark, three strips with the middle one pulled out, as a template the menu bar colors.
// The middle strip is hollow when not `solid`, and `badge` is a symbol of the system set in its lower right corner.
func statusGlyph(solid: Bool = true, badge: String? = nil) -> NSImage {
  let side = 18.0
  let glyph = NSImage(size: NSSize(width: side, height: side), flipped: true) { _ in
    let unit = 1.1  // one unit of the mark's 20 unit viewBox, its strips centered on (10, 10)
    func strip(_ x: Double, _ y: Double) -> NSBezierPath {
      let frame = NSRect(
        x: side / 2 + (x - 10) * unit, y: side / 2 + (y - 10) * unit, width: 9.8 * unit, height: 3.2 * unit)
      return NSBezierPath(roundedRect: frame, xRadius: 1.3 * unit, yRadius: 1.3 * unit)
    }
    NSColor.black.set()
    strip(3.4, 4.1).fill()
    strip(3.4, 12.7).fill()
    let pulled = strip(6.8, 8.4)
    if solid {
      pulled.fill()
    } else {
      // Stroked inside its outline: a hollow strip is as tall as the two others.
      NSGraphicsContext.saveGraphicsState()
      pulled.addClip()
      pulled.lineWidth = 2
      pulled.stroke()
      NSGraphicsContext.restoreGraphicsState()
    }
    if let badge { draw(badge: badge, in: NSRect(x: side - 9.5, y: side - 9.5, width: 9.5, height: 9.5)) }
    return true
  }
  glyph.isTemplate = true
  return glyph
}

// Clears a disc under the badge, so it reads over the lines of the glyph.
private func draw(badge: String, in frame: NSRect) {
  guard let symbol = NSImage(systemSymbolName: badge, accessibilityDescription: nil) else { return }
  NSGraphicsContext.current?.compositingOperation = .clear
  NSBezierPath(ovalIn: frame.insetBy(dx: -1, dy: -1)).fill()
  NSGraphicsContext.current?.compositingOperation = .sourceOver
  symbol.draw(in: frame, from: .zero, operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
}
