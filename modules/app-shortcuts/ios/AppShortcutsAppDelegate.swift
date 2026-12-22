import ExpoModulesCore

let shortcutTapped = Notification.Name("AppShortcutsTapped")

// The shortcut pressed last, until JavaScript asks for it. Pressed with the app
// closed, it arrives long before any JavaScript runs, so it has to wait here.
final class PendingShortcut {
  static let shared = PendingShortcut()
  private let lock = NSLock()
  private var id: String?

  func put(_ newId: String) {
    lock.lock()
    defer { lock.unlock() }
    id = newId
  }

  func take() -> String? {
    lock.lock()
    defer { lock.unlock() }
    let taken = id
    id = nil
    return taken
  }
}

public class AppShortcutsAppDelegate: ExpoAppDelegateSubscriber {
  // Expo calls this for a closed app too: its scene delegate passes on the
  // shortcut the app was opened with.
  public func application(
    _ application: UIApplication,
    performActionFor shortcutItem: UIApplicationShortcutItem,
    completionHandler: @escaping (Bool) -> Void
  ) {
    PendingShortcut.shared.put(shortcutItem.type)
    NotificationCenter.default.post(name: shortcutTapped, object: nil)
    completionHandler(true)
  }
}
