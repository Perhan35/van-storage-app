package expo.modules.appshortcuts

import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.os.Build
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class ShortcutRecord : Record {
  @Field
  val id: String = ""

  @Field
  val title: String = ""
}

class AppShortcutsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("AppShortcuts")

    // Only says that there is one to take.
    Events("onShortcut")

    OnStartObserving("onShortcut") {
      PendingShortcut.onReceived = { sendEvent("onShortcut") }
    }

    OnStopObserving("onShortcut") {
      PendingShortcut.onReceived = null
    }

    Function("take") {
      PendingShortcut.take()
    }

    AsyncFunction("setItems") { items: List<ShortcutRecord> ->
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N_MR1) {
        val manager = context.getSystemService(ShortcutManager::class.java)
        val activity = context.packageManager.getLaunchIntentForPackage(context.packageName)?.component
        if (manager != null && activity != null) {
          val shortcuts = items.mapIndexed { index, item ->
            ShortcutInfo.Builder(context, item.id)
              .setShortLabel(item.title)
              .setLongLabel(item.title)
              .setRank(index)
              .setIcon(Icon.createWithResource(context, iconOf(item.id)))
              .setIntent(
                Intent(PendingShortcut.ACTION)
                  .setComponent(activity)
                  .putExtra(PendingShortcut.EXTRA_ID, item.id)
              )
              .build()
          }
          manager.setDynamicShortcuts(shortcuts)
        }
      }
    }
  }

  private fun iconOf(id: String): Int = when (id) {
    "add" -> R.drawable.app_shortcut_add
    "expiring" -> R.drawable.app_shortcut_expiring
    "shopping" -> R.drawable.app_shortcut_shopping
    else -> R.drawable.app_shortcut_search
  }
}
