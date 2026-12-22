import { create } from "zustand";
import type { Shortcut } from "./native";

type ShortcutState = {
  // Pressed on the app's icon, waiting for the app to be ready.
  pending: Shortcut | null;
  // Opens as a sheet over the map: for the main screen to do.
  onMap: "add" | "expiring" | null;
};

export const useShortcutStore = create<ShortcutState>(() => ({ pending: null, onMap: null }));

// The launch prompts stay out of the way of what the user asked for.
export function isShortcutWaiting(): boolean {
  const { pending, onMap } = useShortcutStore.getState();
  return pending !== null || onMap !== null;
}
