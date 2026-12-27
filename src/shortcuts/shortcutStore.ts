import { create } from "zustand";
import type { ReminderTap } from "../notifications/reminders";
import type { Shortcut } from "./native";

type ShortcutState = {
  // Pressed on the app's icon, waiting for the app to be ready.
  pending: Shortcut | null;
  // Opens as a sheet over the map: for the main screen to do.
  onMap: "add" | "expiring" | null;
  // A tapped expiration reminder, waiting the same way (see ReminderTaps).
  // `snoozed`: whether putting it off worked, when that is what was asked.
  reminder: (ReminderTap & { snoozed: Promise<boolean> | null }) | null;
};

export const useShortcutStore = create<ShortcutState>(() => ({
  pending: null,
  onMap: null,
  reminder: null,
}));

// The launch prompts stay out of the way of what the user asked for.
export function isShortcutWaiting(): boolean {
  const { pending, onMap, reminder } = useShortcutStore.getState();
  return pending !== null || onMap !== null || reminder !== null;
}
