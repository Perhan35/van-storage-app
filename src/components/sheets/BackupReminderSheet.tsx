import React, { useEffect, useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../store/useAppStore";
import { useAppTheme } from "../../theme/useAppTheme";
import { runBackupExport } from "../../utils/backup";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import { BigButton, Muted } from "./base/SheetUI";

// Offered at launch when data has gone a week without being exported (see
// checkBackupReminder). Three ways out: postpone a day, export right now, or
// turn the reminder off for good. Swiping it away means "tomorrow".
export function BackupReminderSheet() {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const visible = useAppStore((s) => s.backupReminderVisible);
  const lastBackupAt = useAppStore((s) => s.lastBackupAt);
  const snooze = useAppStore((s) => s.snoozeBackupReminder);
  const dismiss = useAppStore((s) => s.dismissBackupReminder);
  const recordBackupDone = useAppStore((s) => s.recordBackupDone);
  const setBackupRemindersEnabled = useAppStore((s) => s.setBackupRemindersEnabled);
  const sheet = useRef<AppSheetHandle>(null);
  const [exporting, setExporting] = useState(false);
  // Exported, or turned off. Any other way of closing puts it off a day.
  const answered = useRef(false);

  useEffect(() => {
    if (visible) answered.current = false;
  }, [visible]);

  const handleClose = () => {
    if (answered.current) dismiss();
    else snooze().catch((e) => console.warn("Postponing the backup reminder failed", e));
  };

  const handleBackupNow = async () => {
    const result = await runBackupExport(() => setExporting(true));
    setExporting(false);
    if (!result.ok) {
      if (!result.cancelled) {
        Alert.alert(t("settings.error"), t("settings.export_error") + " " + result.error);
      }
      return;
    }
    answered.current = true;
    await sheet.current?.close();
    await recordBackupDone();
    if (!result.shared) {
      Alert.alert(t("settings.export_success_title"), t("settings.export_success"));
    }
  };

  const handleNeverRemind = async () => {
    answered.current = true;
    await sheet.current?.close();
    await setBackupRemindersEnabled(false);
    Alert.alert(t("backup.reminder_off_title"), t("backup.reminder_off_text"));
  };

  const daysSince = lastBackupAt
    ? Math.floor((Date.now() - Date.parse(lastBackupAt)) / (24 * 60 * 60 * 1000))
    : null;

  return (
    <AppSheet
      ref={sheet}
      open={visible}
      onClose={handleClose}
      title={t("backup.reminder_title")}
      leave="none"
    >
      <View style={[styles.icon, { backgroundColor: palette.sheetSoft }]}>
        <Icon source="cloud-upload-outline" size={38} color={palette.kitAction} />
      </View>
      <Text style={[styles.body, { color: palette.onSurface }]}>
        {daysSince === null
          ? t("backup.reminder_body_never")
          : t("backup.reminder_body", { count: daysSince })}
      </Text>
      <Muted style={styles.hint}>{t("backup.reminder_hint")}</Muted>
      <BigButton label={t("backup.reminder_now")} disabled={exporting} onPress={handleBackupNow} />
      <BigButton
        tone="plain"
        label={t("backup.reminder_tomorrow")}
        disabled={exporting}
        onPress={() => sheet.current?.close()}
      />
      <Pressable
        accessibilityRole="button"
        disabled={exporting}
        onPress={handleNeverRemind}
        style={({ pressed }) => [styles.never, { opacity: pressed ? 0.5 : 1 }]}
      >
        <Text style={[styles.neverText, { color: palette.sheetMuted }]}>
          {t("backup.reminder_never")}
        </Text>
      </Pressable>
    </AppSheet>
  );
}

const styles = StyleSheet.create({
  icon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
  },
  body: { fontSize: 17, lineHeight: 23, textAlign: "center" },
  hint: { fontSize: 15, lineHeight: 20, textAlign: "center" },
  never: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  neverText: { fontSize: 16 },
});
