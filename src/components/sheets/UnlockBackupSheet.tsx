import React, { useRef, useState } from "react";
import { StyleSheet, Text } from "react-native";
import { useTranslation } from "react-i18next";
import { useAppTheme } from "../../theme/useAppTheme";
import {
  BackupKey,
  keyFromPassword,
  openBackup,
  ProtectedBackup,
} from "../../utils/backupCrypto";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import { Card, FieldRow, Muted, SwitchRow } from "./base/SheetUI";

const LABEL_WIDTH = 116;

export type UnlockedBackup = {
  text: string;
  // To protect this phone's own backups with, when the user wants that.
  keyToKeep: BackupKey | null;
};

type Props = {
  // The backup to open, or null when the sheet is closed.
  backup: ProtectedBackup | null;
  // This phone doesn't protect its backups yet, and could.
  canKeep: boolean;
  // The sheet has left the screen. null when the user gave up.
  onDone: (result: UnlockedBackup | null) => void;
};

// Asks for the password of a backup being imported.
export function UnlockBackupSheet({ backup, canKeep, onDone }: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const sheet = useRef<AppSheetHandle>(null);
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const result = useRef<UnlockedBackup | null>(null);
  // Counts the openings: work started in an earlier one is dropped.
  const opening = useRef(0);

  const unlock = async () => {
    if (!backup || !password || busy) return;
    const started = opening.current;
    const isCancelled = () => opening.current !== started;
    setBusy(true);
    setFailed(false);
    try {
      const key = await keyFromPassword(backup, password, isCancelled);
      if (isCancelled()) return;
      const text = openBackup(backup, key);
      if (text === null) {
        setFailed(true);
        return;
      }
      result.current = { text, keyToKeep: canKeep && keep ? key : null };
      await sheet.current?.close();
    } catch (e) {
      if (isCancelled()) return;
      console.warn("Opening the backup failed", e);
      setFailed(true);
    } finally {
      if (!isCancelled()) setBusy(false);
    }
  };

  const handleClose = () => {
    opening.current++;
    const opened = result.current;
    result.current = null;
    setPassword("");
    setShown(false);
    setKeep(true);
    setBusy(false);
    setFailed(false);
    onDone(opened);
  };

  return (
    <AppSheet
      ref={sheet}
      open={!!backup}
      onClose={handleClose}
      title={t("protect.unlock_title")}
      primary={{
        label: busy ? t("protect.working") : t("protect.unlock_btn"),
        onPress: unlock,
        disabled: !password || busy,
      }}
    >
      <Muted>{t("protect.unlock_text")}</Muted>
      <Card>
        <FieldRow
          key="password"
          label={t("protect.password")}
          value={password}
          onChangeText={(text) => {
            setPassword(text);
            setFailed(false);
          }}
          secureTextEntry={!shown}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          spellCheck={false}
          editable={!busy}
          returnKeyType="done"
          onSubmitEditing={unlock}
          labelWidth={LABEL_WIDTH}
        />
        <SwitchRow key="show" label={t("protect.show")} value={shown} onChange={setShown} />
      </Card>
      {failed && (
        <Text accessibilityLiveRegion="polite" style={[styles.problem, { color: palette.sheetDanger }]}>
          {t("protect.unlock_failed")}
        </Text>
      )}
      {!!backup?.hint && (
        <Text style={[styles.hint, { color: palette.onSurface }]}>
          {t("protect.unlock_hint", { hint: backup.hint })}
        </Text>
      )}
      {canKeep && (
        <Card>
          <SwitchRow
            label={t("protect.keep")}
            hint={t("protect.keep_hint")}
            value={keep}
            onChange={setKeep}
          />
        </Card>
      )}
    </AppSheet>
  );
}

const styles = StyleSheet.create({
  problem: { fontSize: 15, lineHeight: 20 },
  hint: { fontSize: 16, lineHeight: 22 },
});
