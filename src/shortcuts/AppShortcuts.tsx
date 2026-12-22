import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { closeOpenSheets } from "../components/sheets/base/overlayStore";
import { useAppStore } from "../store/useAppStore";
import { isShortcut, nativeShortcuts, Shortcut, SHORTCUTS } from "./native";
import { useShortcutStore } from "./shortcutStore";

const TITLES: Record<Shortcut, string> = {
  add: "map.add_item",
  search: "nav.search",
  expiring: "expiration.startup_title",
  shopping: "shop.title",
};

function takeShortcut() {
  const id = nativeShortcuts?.take() ?? null;
  if (isShortcut(id)) useShortcutStore.setState({ pending: id });
}

// Names the shortcuts of the app's icon, and does what the pressed one says.
// Draws nothing.
export function AppShortcuts() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const initialized = useAppStore((s) => s.initialized);
  // Sheets draw above the startup animation and the tutorial.
  const ready = useAppStore((s) => s.initialized && s.splashDone && !s.tutorialVisible);
  const pending = useShortcutStore((s) => s.pending);
  const running = useRef(false);

  useEffect(() => {
    if (!nativeShortcuts) return;
    const shortcut = nativeShortcuts.addListener("onShortcut", takeShortcut);
    // In case one was pressed before the listener was in place.
    const state = AppState.addEventListener("change", (s) => s === "active" && takeShortcut());
    takeShortcut();
    return () => {
      shortcut.remove();
      state.remove();
    };
  }, []);

  // Not before the app's own language is known. Again when it changes.
  useEffect(() => {
    if (!initialized) return;
    nativeShortcuts
      ?.setItems(SHORTCUTS.map((id) => ({ id, title: t(TITLES[id]) })))
      .catch((e) => console.warn("Setting the icon's shortcuts failed", e));
  }, [initialized, i18n.language, t]);

  useEffect(() => {
    if (!pending || !ready || running.current) return;
    running.current = true;
    (async () => {
      const free = await makeRoom();
      // Another one may have been pressed while a question was open.
      const shortcut = useShortcutStore.getState().pending;
      const onMap = shortcut === "add" || shortcut === "expiring" ? shortcut : null;
      if (free) {
        if (router.canDismiss()) router.dismissAll();
        if (shortcut === "search") router.push("/search?all=1");
        else if (shortcut === "shopping") router.push("/shopping?all=1");
      }
      useShortcutStore.setState({ pending: null, onMap: free ? onMap : null });
    })()
      .catch((e) => {
        console.warn("Following a shortcut failed", e);
        useShortcutStore.setState({ pending: null });
      })
      .finally(() => {
        running.current = false;
      });
  }, [pending, ready, router]);

  return null;
}

// Leaves what is open, asking about unsaved changes. False: the user stays.
async function makeRoom(): Promise<boolean> {
  if (!(await closeOpenSheets())) return false;
  // Out of the outline first, then out of editing the zones.
  if (useAppStore.getState().outlineEditMode) {
    await useAppStore.getState().requestDiscard();
    if (useAppStore.getState().outlineEditMode) return false;
  }
  await useAppStore.getState().requestDiscard();
  return !useAppStore.getState().editMode;
}
