import { RefObject, useCallback, useRef } from "react";
import { Alert } from "react-native";
import { useTranslation } from "react-i18next";
import type { AppSheetHandle } from "./AppSheet";

// What a sheet's buttons do. It may return something to do once the sheet has
// left the screen: navigate, show a message, delete what it was showing…
export type SheetAction = () => Promise<void | (() => void)>;

// Runs an action, then closes the sheet. Once at a time, so a double tap can't
// save twice. When it fails the sheet stays, with what was typed.
export function useSheetAction(sheet: RefObject<AppSheetHandle | null>) {
  const { t } = useTranslation();
  const busy = useRef(false);

  return useCallback(
    async (action: SheetAction) => {
      if (busy.current) return;
      busy.current = true;
      try {
        const after = await action();
        await sheet.current?.close();
        // Waited for, so that a failure here is reported too.
        await after?.();
      } catch (e) {
        console.warn("Saving failed", e);
        Alert.alert(t("settings.error"), t("kit.save_error"));
      } finally {
        busy.current = false;
      }
    },
    [sheet, t]
  );
}
