import { useEffect, useRef } from "react";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { showToast } from "../components/sheets/base/overlayStore";
import { getItemPlace } from "../db/repository";
import { makeRoom } from "../shortcuts/makeRoom";
import { useShortcutStore } from "../shortcuts/shortcutStore";
import { useAppStore } from "../store/useAppStore";
import { onReminderTap, takeReminderTap } from "./reminders";

function takeTap() {
  const tap = takeReminderTap();
  if (!tap) return;
  // Saved at once: the app may be left before it has finished opening.
  const snoozed = tap.snooze
    ? useAppStore
        .getState()
        .snoozeReminder(tap.itemId)
        .catch((e) => {
          console.warn("Putting the reminder off failed", e);
          return false;
        })
    : null;
  useShortcutStore.setState({ reminder: { ...tap, snoozed } });
}

// Follows a tap on an expiration reminder, or on one of its buttons. Draws
// nothing.
export function ReminderTaps() {
  const { t } = useTranslation();
  const router = useRouter();
  // Sheets draw above the startup animation and the tutorial.
  const ready = useAppStore((s) => s.initialized && s.splashDone && !s.tutorialVisible);
  const reminder = useShortcutStore((s) => s.reminder);
  const running = useRef(false);

  useEffect(() => {
    const stop = onReminderTap(takeTap);
    // The one the app was opened with.
    takeTap();
    return stop;
  }, []);

  useEffect(() => {
    if (!reminder || !ready || running.current) return;
    running.current = true;
    (async () => {
      const place = await getItemPlace(reminder.itemId);
      if (!place) {
        // Deleted since the reminder was shown.
        showToast(t("reminder.gone"));
      } else if (reminder.snooze) {
        // The launch list would only repeat what was just put off.
        useAppStore.getState().setExpirationAlertShown(true);
        // Reminders may have been turned off with this one still on screen.
        const done = (await reminder.snoozed) && useAppStore.getState().remindersEnabled;
        showToast(t(done ? "reminder.snoozed" : "reminder.not_snoozed"));
      } else if (await makeRoom()) {
        if (router.canDismiss()) router.dismissAll();
        // The zone screen only knows the active location's zones.
        const { activeLocationId, setActiveLocation } = useAppStore.getState();
        if (place.location_id !== activeLocationId) {
          await setActiveLocation(place.location_id, { keepOverviewMode: true });
        }
        router.push(`/zone/${place.zone_id}?highlightItemId=${reminder.itemId}`);
      }
    })()
      .catch((e) => console.warn("Following a reminder failed", e))
      .finally(() => {
        running.current = false;
        // Another one tapped meanwhile stays, and runs next.
        useShortcutStore.setState((s) => ({
          reminder: s.reminder === reminder ? null : s.reminder && { ...s.reminder },
        }));
      });
  }, [reminder, ready, router, t]);

  return null;
}
