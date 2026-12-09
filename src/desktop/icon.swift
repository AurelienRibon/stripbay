// The icon of Stripbay.app once the app is replaced by one with another icon. macOS keeps the old one twice: IconServices
// under the app's identifier, for the notifications and the Dock, which outlives a new version, a rebuild, a new
// registration; and the Dock its own copy, until the Dock restarts. The app clears the first at launch, and gives the
// Dock its icon itself whenever it takes its place there.

import AppKit
import CryptoKit

// When its icon is not the one it last saw. A first launch only takes note of it.
func refreshIconCacheIfChanged() {
  guard let url = iconFile, let icon = try? Data(contentsOf: url) else { return }
  let digest = SHA256.hash(data: icon).map { String(format: "%02x", $0) }.joined()
  let seen = UserDefaults.standard.string(forKey: iconSeen)
  if seen == digest { return }
  if seen != nil { evictIconCache() }
  UserDefaults.standard.set(digest, forKey: iconSeen)
}

// The .icns as it is: the Dock draws it as it draws the icon of any app.
func takePlaceInDock() {
  NSApp.setActivationPolicy(.regular)
  NSApp.applicationIconImage = dockIcon
}

private let iconFile = Bundle.main.url(forResource: "AppIcon", withExtension: "icns")
private let dockIcon = iconFile.flatMap(NSImage.init(contentsOf:))
private let iconSeen = "iconSeen"  // the digest of AppIcon.icns at the last launch

// No public API clears it: this is IconServices' own call, which drops every icon it keeps, macOS draws them again as
// they are asked for. Nothing happens on a macOS that no longer has it.
private func evictIconCache() {
  guard let services = dlopen("/System/Library/PrivateFrameworks/IconServices.framework/IconServices", RTLD_LAZY),
    let evict = dlsym(services, "_ISInvalidateCacheEntries")
  else { return }
  unsafeBitCast(evict, to: (@convention(c) () -> Void).self)()
}
