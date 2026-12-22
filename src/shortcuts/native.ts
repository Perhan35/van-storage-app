import { requireOptionalNativeModule } from "expo";

// The shortcuts shown by a long press on the app's icon, see
// modules/app-shortcuts. Not there on the web, nor in a build made before them.

export const SHORTCUTS = ["add", "search", "expiring", "shopping"] as const;
export type Shortcut = (typeof SHORTCUTS)[number];

type NativeShortcuts = {
  setItems: (items: { id: Shortcut; title: string }[]) => Promise<void>;
  // The one pressed last, once.
  take: () => string | null;
  addListener: (event: "onShortcut", listener: () => void) => { remove: () => void };
};

export const nativeShortcuts = requireOptionalNativeModule<NativeShortcuts>("AppShortcuts");

export function isShortcut(id: string | null): id is Shortcut {
  return SHORTCUTS.includes(id as Shortcut);
}
