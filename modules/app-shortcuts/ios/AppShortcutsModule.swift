import ExpoModulesCore
import UIKit

struct ShortcutRecord: Record {
  @Field var id: String = ""
  @Field var title: String = ""
}

private let symbols = [
  "add": "plus",
  "search": "magnifyingglass",
  "expiring": "hourglass",
  "shopping": "cart",
]

public class AppShortcutsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AppShortcuts")

    // Only says that there is one to take.
    Events("onShortcut")

    OnStartObserving("onShortcut") {
      NotificationCenter.default.addObserver(
        self,
        selector: #selector(self.handleTap),
        name: shortcutTapped,
        object: nil
      )
    }

    OnStopObserving("onShortcut") {
      NotificationCenter.default.removeObserver(self, name: shortcutTapped, object: nil)
    }

    Function("take") { () -> String? in
      PendingShortcut.shared.take()
    }

    AsyncFunction("setItems") { (items: [ShortcutRecord]) in
      UIApplication.shared.shortcutItems = items.map { item in
        UIApplicationShortcutItem(
          type: item.id,
          localizedTitle: item.title,
          localizedSubtitle: nil,
          icon: symbols[item.id].map { UIApplicationShortcutIcon(systemImageName: $0) }
        )
      }
    }
    .runOnQueue(.main)
  }

  @objc
  private func handleTap() {
    sendEvent("onShortcut")
  }
}
