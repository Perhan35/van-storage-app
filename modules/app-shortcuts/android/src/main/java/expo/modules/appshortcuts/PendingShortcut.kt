package expo.modules.appshortcuts

import android.content.Intent

// The shortcut pressed last, until JavaScript asks for it. Pressed with the app
// closed, it arrives long before any JavaScript runs, so it has to wait here.
internal object PendingShortcut {
  const val ACTION = "expo.modules.appshortcuts.OPEN"
  const val EXTRA_ID = "shortcut_id"

  private var id: String? = null

  @Volatile
  var onReceived: (() -> Unit)? = null

  fun receive(intent: Intent?) {
    val received = intent?.takeIf { it.action == ACTION }?.getStringExtra(EXTRA_ID)
    synchronized(this) { id = received }
    if (received != null) onReceived?.invoke()
  }

  fun take(): String? = synchronized(this) {
    val taken = id
    id = null
    taken
  }
}
