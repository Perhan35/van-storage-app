import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import type { ItemWithExpiration } from "../db/repository";
import { formatLongIso, toIsoDate } from "../utils/date";
import { ancestorsOf, indexById } from "../utils/itemTree";
import { nextReminder, Snoozes } from "../utils/reminder";
import i18n from "../i18n";

// Expo Go (SDK 53+) dropped support for expo-notifications and logs warnings
// on every API call. Local scheduled notifications work fine in a real dev
// client or standalone build (what this app ships via EAS/CI), so only skip
// them here — everywhere else reminders still show visually in the app.
const isWeb = Platform.OS === "web";
const isExpoGo = Constants.appOwnership === "expo";
const notificationsUnavailable = isWeb || isExpoGo;

export function configureNotificationHandler(): void {
  if (notificationsUnavailable) return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

export async function requestNotificationPermissions(): Promise<boolean> {
  if (notificationsUnavailable) return false;
  const { status } = await Notifications.requestPermissionsAsync();
  return status === "granted";
}

// Reads the current status without ever showing the system prompt — for the
// background resync, which must not pop a permission dialog on its own.
async function hasNotificationPermission(): Promise<boolean> {
  if (notificationsUnavailable) return false;
  const { status } = await Notifications.getPermissionsAsync();
  return status === "granted";
}

// The buttons under a reminder. No "-" or ":" in the category's name: iOS
// may then not find it.
const CATEGORY = "expiration_reminder";
const SHOW_ACTION = "show";
const SNOOZE_ACTION = "snooze";

// Both open the app, "Me le rappeler demain" too: with the app closed, iOS
// doesn't reliably run any JavaScript for a button that leaves it closed. To
// be said explicitly, iOS takes a missing option as false.
async function setReminderButtons(): Promise<void> {
  const options = { opensAppToForeground: true };
  await Notifications.setNotificationCategoryAsync(CATEGORY, [
    { identifier: SHOW_ACTION, buttonTitle: i18n.t("reminder.show"), options },
    { identifier: SNOOZE_ACTION, buttonTitle: i18n.t("reminder.tomorrow"), options },
  ]);
}

// The date comes first: folded, Android only shows the first line.
function reminderContent(
  item: ItemWithExpiration,
  byId: Map<string, ItemWithExpiration>,
  showLocation: boolean,
  at: Date
): Notifications.NotificationContentInput {
  const expires = item.expiration_date as string;
  // Put off day after day, it can come after the date.
  const passed = toIsoDate(at) > expires;
  const lines = [
    i18n.t(passed ? "reminder.expired" : "reminder.expires", {
      date: formatLongIso(expires, i18n.language),
    }),
    showLocation ? `${item.location_name}, ${item.zone_name}` : item.zone_name,
  ];
  const inside = ancestorsOf(item.id, byId).reverse();
  if (inside.length > 0) {
    lines.push(i18n.t("reminder.inside", { path: inside.map((i) => i.name).join(" › ") }));
  }
  const notes = item.notes?.trim();
  if (notes) lines.push(notes);
  return {
    title: item.quantity > 1 ? `${item.name} ×${item.quantity}` : item.name,
    body: lines.join("\n"),
    categoryIdentifier: CATEGORY,
  };
}

// One at a time: a pass overtaken by a newer one could put back reminders the
// newer one had just removed.
let queue: Promise<unknown> = Promise.resolve();
function inTurn(run: () => Promise<void>): Promise<void> {
  const result = queue.then(run);
  queue = result.catch(() => {});
  return result;
}

// Resyncs every scheduled reminder from scratch. Item counts in this app are
// small, so a full cancel-and-reschedule pass is simpler than diffing.
// `allItems` also has the items without a date: others can be stored in them.
export async function syncReminders(
  allItems: ItemWithExpiration[],
  options: { snoozes: Snoozes; mutedLocations: Set<string>; showLocation: boolean }
): Promise<void> {
  if (notificationsUnavailable) return;
  return inTurn(async () => {
    // The "reminders on" preference can outlive the OS permission: it travels
    // in backups to devices that denied notifications, and the user can revoke
    // it in system settings at any time. Scheduling then throws (iOS: "Source
    // is not authorized"), so skip quietly — the in-app expiry badges remain.
    if (!(await hasNotificationPermission())) return;
    await setReminderButtons();
    await Notifications.cancelAllScheduledNotificationsAsync();
    const byId = indexById(allItems);
    for (const item of allItems) {
      if (options.mutedLocations.has(item.location_id)) continue;
      // A moment already past is skipped; the item form warns about it.
      const at = nextReminder(item, options.snoozes);
      if (!at) continue;
      await Notifications.scheduleNotificationAsync({
        identifier: item.id,
        content: reminderContent(item, byId, options.showLocation, at),
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
      });
    }
  });
}

export async function cancelAllReminders(): Promise<void> {
  if (notificationsUnavailable) return;
  return inTurn(() => Notifications.cancelAllScheduledNotificationsAsync());
}

export type ReminderTap = { itemId: string; snooze: boolean };

// The reminder tapped last, or whose button was, once. Also has the one the
// app was opened with.
export function takeReminderTap(): ReminderTap | null {
  if (notificationsUnavailable) return null;
  const response = Notifications.getLastNotificationResponse();
  if (!response) return null;
  Notifications.clearLastNotificationResponse();
  const itemId = response.notification.request.identifier;
  // Android leaves it on screen when one of its buttons is pressed.
  Notifications.dismissNotificationAsync(itemId).catch((e) =>
    console.warn("Removing the reminder failed", e)
  );
  return { itemId, snooze: response.actionIdentifier === SNOOZE_ACTION };
}

// Calls back when there is one to take.
export function onReminderTap(listener: () => void): () => void {
  if (notificationsUnavailable) return () => {};
  const subscription = Notifications.addNotificationResponseReceivedListener(listener);
  return () => subscription.remove();
}
