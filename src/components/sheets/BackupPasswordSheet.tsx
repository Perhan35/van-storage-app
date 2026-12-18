import React, { useRef, useState } from "react";
import { Alert, StyleSheet, Text } from "react-native";
import { useTranslation } from "react-i18next";
import { getRandomBytes } from "expo-crypto";
import { useDraft } from "../../hooks/useDraft";
import { useAppTheme } from "../../theme/useAppTheme";
import {
  createBackupKey,
  hintGivesPassword,
  MAX_HINT_LENGTH,
  MIN_PASSWORD_LENGTH,
  passwordLength,
} from "../../utils/backupCrypto";
import { turnOnBackupProtection } from "../../utils/backupProtection";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import { Card, FieldRow, Muted, SwitchRow } from "./base/SheetUI";

const LABEL_WIDTH = 116;

type Props = {
  open: boolean;
  // Replaces a password already in use.
  changing: boolean;
  onClose: () => void;
  onSaved: () => void;
};

// Chooses the password that protects the backups made from now on.
export function BackupPasswordSheet({ open, changing, onClose, onSaved }: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const sheet = useRef<AppSheetHandle>(null);
  const { draft, patch, dirty } = useDraft(open, () => ({ password: "", again: "", hint: "" }));
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  // Counts the openings: work started in an earlier one is dropped.
  const opening = useRef(0);

  const { password, again } = draft;
  const hint = draft.hint.trim();
  const longEnough = passwordLength(password) >= MIN_PASSWORD_LENGTH;
  const tellsAll = longEnough && hintGivesPassword(hint, password);
  const problem =
    password && !longEnough
      ? t("protect.too_short", { min: MIN_PASSWORD_LENGTH })
      : again && password !== again
        ? t("protect.mismatch")
        : tellsAll
          ? t("protect.hint_tells")
          : null;
  const canSave = longEnough && password === again && !tellsAll && !busy;

  const save = async () => {
    if (!canSave) return;
    const started = opening.current;
    const isCancelled = () => opening.current !== started;
    setBusy(true);
    try {
      const key = await createBackupKey(password, hint, getRandomBytes, isCancelled);
      if (isCancelled()) return;
      await turnOnBackupProtection(key);
      onSaved();
      await sheet.current?.close();
    } catch (e) {
      if (isCancelled()) return;
      console.warn("Saving the backup password failed", e);
      Alert.alert(t("settings.error"), t("kit.save_error"));
    } finally {
      if (!isCancelled()) setBusy(false);
    }
  };

  const handleClose = () => {
    opening.current++;
    setBusy(false);
    setShown(false);
    // Or the password would stay in memory until the sheet opens again.
    patch({ password: "", again: "", hint: "" });
    onClose();
  };

  const secret = {
    secureTextEntry: !shown,
    autoCapitalize: "none",
    autoCorrect: false,
    autoComplete: "off",
    spellCheck: false,
    editable: !busy,
    labelWidth: LABEL_WIDTH,
  } as const;

  return (
    <AppSheet
      ref={sheet}
      open={open}
      onClose={handleClose}
      title={changing ? t("protect.change_title") : t("protect.setup_title")}
      primary={{
        label: busy ? t("protect.working") : t("zone.save"),
        onPress: save,
        disabled: !canSave,
      }}
      guard={{ dirty, canSave, onSave: save }}
    >
      <Card>
        <FieldRow
          key="password"
          label={t("protect.password")}
          value={password}
          onChangeText={(text) => patch({ password: text })}
          placeholder={t("protect.min_length", { min: MIN_PASSWORD_LENGTH })}
          {...secret}
        />
        <FieldRow
          key="again"
          label={t("protect.again")}
          value={again}
          onChangeText={(text) => patch({ again: text })}
          {...secret}
        />
        <SwitchRow key="show" label={t("protect.show")} value={shown} onChange={setShown} />
      </Card>
      {!!problem && (
        <Text accessibilityLiveRegion="polite" style={[styles.problem, { color: palette.sheetDanger }]}>
          {problem}
        </Text>
      )}
      <Muted>{t("protect.advice")}</Muted>
      <Card>
        <FieldRow
          key="hint"
          label={t("protect.hint")}
          value={draft.hint}
          onChangeText={(text) => patch({ hint: text })}
          placeholder={t("protect.hint_example")}
          maxLength={MAX_HINT_LENGTH}
          editable={!busy}
          labelWidth={LABEL_WIDTH}
        />
      </Card>
      <Muted>{t("protect.hint_note")}</Muted>
      <Text style={[styles.warning, { color: palette.onSurface }]}>{t("protect.warning")}</Text>
      <Muted>{changing ? t("protect.older_keep_password") : t("protect.older_not_protected")}</Muted>
    </AppSheet>
  );
}

const styles = StyleSheet.create({
  problem: { fontSize: 15, lineHeight: 20 },
  warning: { fontSize: 16, lineHeight: 22, fontWeight: "600" },
});
