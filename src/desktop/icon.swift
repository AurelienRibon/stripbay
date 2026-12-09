// macOS keeps the icon of an app in a cache under its identifier, and goes on showing it in the Dock and the
// notifications once the app is replaced by one with another icon: the cache outlives a new version, a rebuild, a
// new registration. At launch, the app clears it when its icon is not the one it last saw. A first launch only takes
// note of its icon.

import CryptoKit
import Foundation

func refreshIconCacheIfChanged() {
  guard let url = Bundle.main.url(forResource: "AppIcon", withExtension: "icns"), let icon = try? Data(contentsOf: url)
  else { return }
  let digest = SHA256.hash(data: icon).map { String(format: "%02x", $0) }.joined()
  let seen = UserDefaults.standard.string(forKey: iconSeen)
  if seen == digest { return }
  if seen != nil { evictIconCache() }
  UserDefaults.standard.set(digest, forKey: iconSeen)
}

private let iconSeen = "iconSeen"  // the digest of AppIcon.icns at the last launch

// No public API clears it: this is IconServices' own call, which drops every icon it keeps, macOS draws them again as
// they are asked for. Nothing happens on a macOS that no longer has it.
private func evictIconCache() {
  guard let services = dlopen("/System/Library/PrivateFrameworks/IconServices.framework/IconServices", RTLD_LAZY),
    let evict = dlsym(services, "_ISInvalidateCacheEntries")
  else { return }
  unsafeBitCast(evict, to: (@convention(c) () -> Void).self)()
}
