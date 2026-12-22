package expo.modules.appshortcuts

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

class AppShortcutsPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context?): List<ReactActivityLifecycleListener> {
    return listOf(AppShortcutsActivityListener())
  }
}

class AppShortcutsActivityListener : ReactActivityLifecycleListener {
  override fun onCreate(activity: Activity?, savedInstanceState: Bundle?) {
    val intent = activity?.intent ?: return
    // Opened again from the recent apps, Android hands over the intent the app
    // was first opened with: that shortcut was used long ago.
    val old = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
    PendingShortcut.receive(if (old) null else intent)
  }

  // Also called right after onCreate when the app's icon brings back an app
  // that Android had stopped: the plain intent then clears the old shortcut.
  override fun onNewIntent(intent: Intent?): Boolean {
    PendingShortcut.receive(intent)
    return false
  }
}
