import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, StyleSheet, Alert, ScrollView, Platform, ActionSheetIOS } from "react-native";
import type { ScrollViewInstance, ViewInstance } from "react-native";
import { Text, Button, Divider, Icon, SegmentedButtons, Switch } from "react-native-paper";
import { useFocusEffect, useIsFocused, useRouter } from "expo-router";
import Constants from "expo-constants";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import {
  importAllData,
  isValidGeometry,
  isValidOutline,
  ItemWithExpiration,
  listItemsWithExpiration,
  listSeasonalItems,
  SeasonalItem,
} from "../src/db/repository";
import { getTemplate } from "../src/db/templates";
import {
  PINNABLE_HEADER_ICONS,
  PinnableHeaderIcon,
  useAppStore,
  AddMenuLayout,
  ThemeMode,
  SeasonMode,
} from "../src/store/useAppStore";
import { useTranslation } from "react-i18next";
import { APP_LANGUAGES, LANGUAGE_LABELS, LanguagePreference } from "../src/i18n";
import { useAppTheme } from "../src/theme/useAppTheme";
import { AddMenuPreview, HandPreview, HeaderIconsPreview, MenuHeaderPreview, ZoneColorPreview } from "../src/components/AppearancePreviews";
import { LOANS_SUPPORTED } from "../src/loan/transport";
import { LoanSheets } from "../src/components/loans/LoanSheets";
import { BORROWED_ICON, LENT_ICON, LOANS_ICON, TO_REVIEW_ICON } from "../src/components/loans/LoanUI";
import { loanCounts } from "../src/components/loans/loanCounts";
import { openLoanSheet } from "../src/components/loans/loanSheetStore";
import { useAndroidKeyboardOverlap } from "../src/hooks/useAndroidKeyboardOverlap";
import { FirstNameCard } from "../src/components/FirstNameCard";
import { SeasonBadge } from "../src/components/SeasonBadge";
import { SettingsShortcutCard } from "../src/components/SettingsShortcutCard";
import { expirationIconColor, expirationIconName } from "../src/components/expirationIcon";
import { ContextMenu } from "../src/components/ContextMenu";
import { SeasonSheet } from "../src/components/sheets/SeasonSheet";
import { ExpirationSheet } from "../src/components/sheets/ExpirationSheet";
import { askConfirm } from "../src/components/sheets/base/overlayStore";
import { GameUnlockOverlay } from "../src/components/game/GameUnlockOverlay";
import { BackupPasswordSheet } from "../src/components/sheets/BackupPasswordSheet";
import { UnlockBackupSheet, UnlockedBackup } from "../src/components/sheets/UnlockBackupSheet";
import { runBackupExport } from "../src/utils/backup";
import {
  isProtectedBackup,
  openBackup,
  ProtectedBackup,
  readProtectedBackup,
} from "../src/utils/backupCrypto";
import {
  BACKUP_PROTECTION_SUPPORTED,
  BackupProtection,
  getBackupProtection,
  turnOffBackupProtection,
  turnOnBackupProtection,
} from "../src/utils/backupProtection";
import { ExpirationStatus, getExpirationStatus } from "../src/utils/expiration";
import { splitSeasonChangeover } from "../src/utils/season";
import { triggerLightHaptic } from "../src/utils/haptics";
import {
  deleteImportSnapshot,
  getLatestImportSnapshotInfo,
  ImportSnapshotInfo,
  readImportSnapshot,
  saveImportSnapshot,
} from "../src/utils/importSnapshots";

function pickFileWeb(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      resolve(await file.text());
    };
    input.click();
  });
}

const DOUBLE_TAP_WINDOW_MS = 500;

// "System" first, then each language named in itself — see LANGUAGE_LABELS.
const LANGUAGE_OPTIONS: LanguagePreference[] = ["system", ...APP_LANGUAGES];

// Compares dotted version strings numerically (so "1.10.0" > "1.9.0"),
// unlike a plain string comparison. Missing/non-numeric segments count as 0.
function compareVersions(a: string, b: string): number {
  const partsA = a.split(".").map((n) => parseInt(n, 10) || 0);
  const partsB = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(partsA.length, partsB.length); i++) {
    const diff = (partsA[i] ?? 0) - (partsB[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export default function SettingsScreen() {
  const { t, i18n } = useTranslation();
  const { palette, mode } = useAppTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // The first name is the only field here, far enough down for the keyboard to
  // cover it. iOS scrolls by itself; on Android it is brought up by hand.
  const screenRef = useRef<ViewInstance>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const scrollY = useRef(0);
  const firstNameRef = useRef<ViewInstance>(null);
  const keyboardOverlap = useAndroidKeyboardOverlap(screenRef);
  useEffect(() => {
    if (keyboardOverlap === 0) return;
    // Once the room added under the list is there to scroll into.
    const frame = requestAnimationFrame(() =>
      screenRef.current?.measureInWindow((_x, top, _w, height) =>
        firstNameRef.current?.measureInWindow((_cx, y, _cw, h) => {
          const hidden = y + h + 24 - (top + height - keyboardOverlap);
          if (hidden > 0) scrollRef.current?.scrollTo({ y: scrollY.current + hidden });
        })
      )
    );
    return () => cancelAnimationFrame(frame);
  }, [keyboardOverlap]);
  const lastVersionTapRef = useRef(0);
  const [gameUnlocking, setGameUnlocking] = useState(false);
  const reducedMotion = useReducedMotion();
  // First tap on the version gives a tiny hint (bump + wiggle) that something
  // is hiding there; the second tap launches the unlock animation.
  const versionScale = useSharedValue(1);
  const versionRotate = useSharedValue(0);
  const versionHintStyle = useAnimatedStyle(() => ({
    transform: [{ scale: versionScale.value }, { rotate: `${versionRotate.value}deg` }],
  }));
  const loadZones = useAppStore((s) => s.loadZones);
  const reloadLoans = useAppStore((s) => s.reloadLoans);
  const firstName = useAppStore((s) => s.firstName);
  const setFirstName = useAppStore((s) => s.setFirstName);
  const isFocused = useIsFocused();
  const loans = useAppStore((s) => s.loans);
  const { lent, borrowed, toReview } = loanCounts(loans);
  const loanReminders = useAppStore((s) => s.loanReminders);
  const setLoanReminders = useAppStore((s) => s.setLoanReminders);
  const reloadLoanSettings = useAppStore((s) => s.reloadLoanSettings);
  const reloadLocations = useAppStore((s) => s.reloadLocations);
  const tagCount = useAppStore((s) => s.tags.length);
  const reloadTags = useAppStore((s) => s.reloadTags);
  const setActiveLocation = useAppStore((s) => s.setActiveLocation);
  const showTutorial = useAppStore((s) => s.showTutorial);
  const themeMode = useAppStore((s) => s.themeMode);
  const setThemeMode = useAppStore((s) => s.setThemeMode);
  const reloadThemeMode = useAppStore((s) => s.reloadThemeMode);
  const showMenuHeader = useAppStore((s) => s.showMenuHeader);
  const setShowMenuHeader = useAppStore((s) => s.setShowMenuHeader);
  const reloadShowMenuHeader = useAppStore((s) => s.reloadShowMenuHeader);
  const zoneColorFullScreen = useAppStore((s) => s.zoneColorFullScreen);
  const setZoneColorFullScreen = useAppStore((s) => s.setZoneColorFullScreen);
  const reloadZoneColorFullScreen = useAppStore((s) => s.reloadZoneColorFullScreen);
  const addMenuLayout = useAppStore((s) => s.addMenuLayout);
  const setAddMenuLayout = useAppStore((s) => s.setAddMenuLayout);
  const reloadAddMenuLayout = useAppStore((s) => s.reloadAddMenuLayout);
  const leftHanded = useAppStore((s) => s.leftHanded);
  const setLeftHanded = useAppStore((s) => s.setLeftHanded);
  const reloadLeftHanded = useAppStore((s) => s.reloadLeftHanded);
  const pinnedHeaderIcons = useAppStore((s) => s.pinnedHeaderIcons);
  const setPinnedHeaderIcons = useAppStore((s) => s.setPinnedHeaderIcons);
  const reloadPinnedHeaderIcons = useAppStore((s) => s.reloadPinnedHeaderIcons);
  const languagePreference = useAppStore((s) => s.languagePreference);
  const setLanguagePreference = useAppStore((s) => s.setLanguagePreference);
  const reloadLanguagePreference = useAppStore((s) => s.reloadLanguagePreference);
  const seasonMode = useAppStore((s) => s.seasonMode);
  const setSeasonMode = useAppStore((s) => s.setSeasonMode);
  const reloadSeasonMode = useAppStore((s) => s.reloadSeasonMode);
  const remindersEnabled = useAppStore((s) => s.remindersEnabled);
  const setRemindersEnabled = useAppStore((s) => s.setRemindersEnabled);
  const reloadRemindersEnabled = useAppStore((s) => s.reloadRemindersEnabled);
  const reconcileRemindersPermission = useAppStore((s) => s.reconcileRemindersPermission);
  const syncRemindersIfEnabled = useAppStore((s) => s.syncRemindersIfEnabled);
  const backupRemindersEnabled = useAppStore((s) => s.backupRemindersEnabled);
  const productLookup = useAppStore((s) => s.productLookup);
  const setProductLookup = useAppStore((s) => s.setProductLookup);
  const setBackupRemindersEnabled = useAppStore((s) => s.setBackupRemindersEnabled);
  const reloadBackupSettings = useAppStore((s) => s.reloadBackupSettings);
  const lastBackupAt = useAppStore((s) => s.lastBackupAt);
  const recordBackupDone = useAppStore((s) => s.recordBackupDone);
  const reloadRecentSearches = useAppStore((s) => s.reloadRecentSearches);
  // In the header's own order.
  const headerIconChoices: { key: PinnableHeaderIcon; icon: string; label: string }[] = [
    {
      key: "kit",
      icon: seasonMode === "winter" ? "snowflake" : "weather-sunny",
      label: t("kit.title"),
    },
    { key: "out", icon: "export", label: t("nav.out_of_van") },
    { key: "search", icon: "magnify", label: t("settings.header_icons_search") },
    { key: "cart", icon: "cart-outline", label: t("shop.title") },
    { key: "move", icon: "cursor-move", label: t("nav.edit_zones") },
    // The home screen's own button, where "move" isn't shown.
    { key: "settings", icon: "cog", label: `${t("nav.settings")} (${t("nav.app_title")})` },
  ];
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [snapshotInfo, setSnapshotInfo] = useState<ImportSnapshotInfo | null>(null);
  const [protection, setProtection] = useState<BackupProtection["state"]>("off");
  const [passwordSheetOpen, setPasswordSheetOpen] = useState(false);
  // The protected backup being imported, while its password is asked for.
  const [locked, setLocked] = useState<{
    backup: ProtectedBackup;
    canKeep: boolean;
    done: (result: UnlockedBackup | null) => void;
  } | null>(null);
  const [changeoverVisible, setChangeoverVisible] = useState(false);
  const [overviewVisible, setOverviewVisible] = useState(false);
  // What the season and expiration cards count. null until first loaded.
  const [seasonalItems, setSeasonalItems] = useState<SeasonalItem[] | null>(null);
  const [expiringItems, setExpiringItems] = useState<ItemWithExpiration[] | null>(null);

  const loadCardItems = useCallback(async () => {
    try {
      const [seasonal, expiring] = await Promise.all([
        listSeasonalItems(),
        listItemsWithExpiration(),
      ]);
      setSeasonalItems(seasonal);
      setExpiringItems(expiring);
    } catch (e) {
      console.warn("Loading the settings cards failed", e);
    }
  }, []);

  // On every return to the screen: both lists can lead to an item's zone,
  // where it may be edited before coming back.
  useFocusEffect(
    useCallback(() => {
      loadCardItems();
    }, [loadCardItems])
  );

  const changeover = useMemo(
    () => (seasonalItems ? splitSeasonChangeover(seasonalItems, seasonMode) : null),
    [seasonalItems, seasonMode]
  );
  const nothingToChange =
    !!changeover && changeover.toRemove.length === 0 && changeover.toAdd.length === 0;

  const expirationCounts = useMemo(() => {
    if (!expiringItems) return null;
    const counts: Record<ExpirationStatus, number> = { expired: 0, soon: 0, ok: 0 };
    for (const item of expiringItems) {
      counts[getExpirationStatus(item.expiration_date as string, item.reminder_days)]++;
    }
    return counts;
  }, [expiringItems]);
  // Android only: the measured rect of the language button, so the dropdown
  // can open flush beneath it. iOS and web use their own native pickers.
  const [languageAnchor, setLanguageAnchor] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const languageButtonRef = useRef<ViewInstance>(null);

  const languageLabel = (preference: LanguagePreference) =>
    preference === "system" ? t("settings.language_system") : LANGUAGE_LABELS[preference];

  const openLanguagePicker = () => {
    if (Platform.OS === "ios") {
      const labels = LANGUAGE_OPTIONS.map(languageLabel);
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: t("settings.title_language"),
          options: [...labels, t("map.cancel")],
          cancelButtonIndex: labels.length,
          userInterfaceStyle: mode,
        },
        (index) => {
          const picked = LANGUAGE_OPTIONS[index];
          if (picked) setLanguagePreference(picked);
        }
      );
      return;
    }
    // Measures the trigger so the dropdown matches its width (react-native-web's
    // measureInWindow needs a plain View ref — Paper's Button ref isn't
    // guaranteed to support it).
    languageButtonRef.current?.measureInWindow((x, y, width, height) => {
      setLanguageAnchor({ x, y, width, height });
    });
  };

  const handleToggleReminders = async (value: boolean) => {
    const granted = await setRemindersEnabled(value);
    if (value && !granted) {
      Alert.alert(t("settings.error"), t("settings.reminders_permission"));
    }
  };

  const handleVersionTap = () => {
    if (gameUnlocking) return;
    const now = Date.now();
    if (now - lastVersionTapRef.current < DOUBLE_TAP_WINDOW_MS) {
      lastVersionTapRef.current = 0;
      setGameUnlocking(true);
    } else {
      lastVersionTapRef.current = now;
      triggerLightHaptic();
      if (!reducedMotion) {
        versionScale.value = withSequence(
          withTiming(1.25, { duration: 90 }),
          withSpring(1, { damping: 5, stiffness: 260 })
        );
        versionRotate.value = withSequence(
          withTiming(-6, { duration: 50 }),
          withTiming(6, { duration: 80 }),
          withTiming(-3, { duration: 70 }),
          withTiming(0, { duration: 60 })
        );
      }
    }
  };

  const handleGameUnlockFinish = () => {
    setGameUnlocking(false);
    router.push("/game");
  };

  const handleSeasonModeChange = (mode: SeasonMode) => {
    setSeasonMode(mode);
    setChangeoverVisible(true);
  };

  const handleExport = async () => {
    const result = await runBackupExport(() => setExporting(true));
    setExporting(false);
    if (!result.ok) {
      if (!result.cancelled) {
        Alert.alert(t("settings.error"), t("settings.export_error") + " " + result.error);
      }
      return;
    }
    // Stops the reminder from asking again until the data moves on.
    await recordBackupDone();
    if (!result.shared) {
      Alert.alert(t("settings.export_success_title"), t("settings.export_success"));
    }
  };

  const refreshSnapshotInfo = async () => {
    setSnapshotInfo(await getLatestImportSnapshotInfo());
  };

  const refreshProtection = async () => {
    try {
      setProtection((await getBackupProtection()).state);
    } catch (e) {
      console.warn("Reading the backup protection failed", e);
    }
  };

  const handleProtectionChange = async (on: boolean) => {
    if (on) {
      setPasswordSheetOpen(true);
      return;
    }
    const confirmed = await askConfirm({
      title: t("protect.off_title"),
      message: t("protect.off_text"),
      confirmLabel: t("protect.off_btn"),
      cancelLabel: t("map.cancel"),
      danger: true,
    });
    if (!confirmed) return;
    try {
      await turnOffBackupProtection();
    } catch (e) {
      Alert.alert(t("settings.error"), (e as Error).message);
    }
    await refreshProtection();
  };

  // What a protected backup holds. Opens by itself when this phone made it,
  // asks for its password otherwise. null when there is nothing to import.
  const unlockBackup = async (raw: unknown): Promise<UnlockedBackup | null> => {
    const backup = readProtectedBackup(raw);
    if (typeof backup === "string") {
      Alert.alert(
        t("settings.error"),
        t(backup === "newer" ? "protect.newer_version" : "protect.damaged")
      );
      return null;
    }
    const current = await getBackupProtection();
    if (current.state === "on") {
      const text = openBackup(backup, current.key);
      if (text !== null) return { text, keyToKeep: null };
    }
    return new Promise((resolve) => {
      setLocked({
        backup,
        canKeep: BACKUP_PROTECTION_SUPPORTED && current.state !== "on",
        done: resolve,
      });
    });
  };

  useEffect(() => {
    refreshSnapshotInfo();
    refreshProtection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Writes the data, then brings every screen's state in line with it.
  // Returns false only when the data itself couldn't be written — that runs in
  // a transaction, so nothing changed. Once it's committed the import *has*
  // happened: each refresh step below is best-effort and can't turn that
  // into an "import failed" message or stop the steps after it.
  const applyImport = async (
    rawLocations: Record<string, unknown>[],
    rawZones: Record<string, unknown>[],
    rawItems: Record<string, unknown>[],
    rawPreferences: Record<string, unknown>[],
    rawWantedItems: Record<string, unknown>[],
    rawTags: Record<string, unknown>[],
    rawItemTags: Record<string, unknown>[],
    done: { title: string; message: string; recordAsBackedUp: boolean }
  ): Promise<boolean> => {
    try {
      await importAllData(
        rawLocations,
        rawZones,
        rawItems,
        rawPreferences,
        rawWantedItems,
        rawTags,
        rawItemTags
      );
    } catch (e) {
      Alert.alert(t("settings.error"), t("settings.import_error") + " " + (e as Error).message);
      return false;
    }

    const step = async (fn: () => Promise<unknown>) => {
      try {
        await fn();
      } catch (e) {
        console.warn("Post-import refresh step failed", e);
      }
    };

    await step(reloadLocations);
    await step(useAppStore.getState().reloadZonesByLocation);
    await step(reloadTags);
    // The previously active location may not exist in the imported data
    // (it was replaced wholesale) — fall back to the first location so
    // the map isn't left pointed at a location_id that no longer exists.
    await step(async () => {
      const currentActiveId = useAppStore.getState().activeLocationId;
      const stillExists = useAppStore
        .getState()
        .locations.some((l) => l.id === currentActiveId);
      if (stillExists) {
        await loadZones();
      } else {
        const first = useAppStore.getState().locations[0];
        if (first) await setActiveLocation(first.id);
      }
    });
    // The backup carries every preference row, the language among them, so
    // importing one made on a device set to Italian switches the app to
    // Italian here rather than on the next launch.
    await step(reloadLanguagePreference);
    await step(reloadThemeMode);
    await step(reloadShowMenuHeader);
    await step(reloadZoneColorFullScreen);
    await step(reloadAddMenuLayout);
    await step(reloadLeftHanded);
    await step(reloadPinnedHeaderIcons);
    await step(reloadSeasonMode);
    await step(reloadRemindersEnabled);
    // The reminders setting may come from another device: if this one doesn't
    // allow notifications, it's switched off here and the user is told why.
    let remindersDisabled = false;
    await step(async () => {
      remindersDisabled = await reconcileRemindersPermission();
    });
    await step(reloadLoanSettings);
    await step(reloadLoans);
    await step(syncRemindersIfEnabled);
    await step(reloadBackupSettings);
    await step(reloadRecentSearches);
    // What's on the device now is exactly what's in the file the user just
    // imported, so there's nothing new to back up — record it as backed up
    // rather than let the reminder fire on the next launch.
    if (done.recordAsBackedUp) await step(recordBackupDone);

    // One alert, not two: back-to-back alerts on iOS can drop the second.
    const message = remindersDisabled
      ? done.message + "\n\n" + t("settings.import_reminders_disabled")
      : done.message;
    Alert.alert(done.title, message, [
      {
        text: t("settings.ok"),
        onPress: () => {
          // Data was replaced wholesale, so land back on the all-locations
          // overview rather than leaving the app pointed at whatever
          // single-location map happened to be showing before import.
          useAppStore.getState().setOverviewMode(true);
          router.replace("/");
        },
      },
    ]);
    return true;
  };

  const handleUndoImport = async () => {
    const info = snapshotInfo;
    if (!info) return;
    const date = new Date(info.savedAt).toLocaleString(i18n.language);
    const restore = async () => {
      setImporting(true);
      try {
        const data = await readImportSnapshot(info.id);
        const ok = await applyImport(
          data.locations as Record<string, unknown>[],
          data.zones as Record<string, unknown>[],
          data.items as Record<string, unknown>[],
          data.preferences as Record<string, unknown>[],
          // Snapshots taken before the season kit existed have no wanted list.
          Array.isArray(data.wantedItems) ? (data.wantedItems as Record<string, unknown>[]) : [],
          // Nor those taken before tags have any.
          Array.isArray(data.tags) ? (data.tags as Record<string, unknown>[]) : [],
          Array.isArray(data.itemTags) ? (data.itemTags as Record<string, unknown>[]) : [],
          {
            title: t("settings.undo_import_success_title"),
            message: t("settings.undo_import_success"),
            // The restored data is whatever the device held before the
            // import, which isn't known to be in any backup file.
            recordAsBackedUp: false,
          }
        );
        if (ok) await deleteImportSnapshot(info.id);
      } catch (e) {
        Alert.alert(t("settings.error"), t("settings.import_error") + " " + (e as Error).message);
      }
      await refreshSnapshotInfo();
      setImporting(false);
    };
    const confirmed = await askConfirm({
      title: t("settings.undo_import_confirm_title"),
      message: t("settings.undo_import_confirm_text", { date }),
      confirmLabel: t("settings.undo_import_confirm_btn"),
      cancelLabel: t("map.cancel"),
      danger: true,
    });
    if (confirmed) await restore();
  };

  const importData = async (content: string) => {
    let data: {
      appVersion?: unknown;
      exportedAt?: unknown;
      locations?: unknown[];
      zones?: unknown[];
      items?: unknown[];
      wantedItems?: unknown[];
      tags?: unknown[];
      itemTags?: unknown[];
      preferences?: unknown[];
    };
    let unlocked: UnlockedBackup | null = null;
    try {
      data = JSON.parse(content);
      if (isProtectedBackup(data)) {
        unlocked = await unlockBackup(data);
        if (!unlocked) return;
        data = JSON.parse(unlocked.text);
      }
    } catch {
      Alert.alert(t("settings.error"), t("settings.import_invalid_json"));
      return;
    }

    if (
      !data.zones ||
      !Array.isArray(data.zones) ||
      !data.items ||
      !Array.isArray(data.items)
    ) {
      Alert.alert(
        t("settings.error"),
        t("settings.import_invalid_format")
      );
      return;
    }

    const rawZones = data.zones as Record<string, unknown>[];
    const rawItems = data.items as Record<string, unknown>[];

    const isValidZone = (z: Record<string, unknown>) => {
      if (
        typeof z.id !== "string" ||
        typeof z.name !== "string" ||
        typeof z.color !== "string" ||
        typeof z.geometry !== "string"
      ) {
        return false;
      }
      try {
        return isValidGeometry(JSON.parse(z.geometry));
      } catch {
        return false;
      }
    };

    const isValidItem = (i: Record<string, unknown>) =>
      typeof i.id === "string" &&
      typeof i.name === "string" &&
      typeof i.zone_id === "string";

    const rawPreferences = Array.isArray(data.preferences)
      ? (data.preferences as Record<string, unknown>[])
      : [];
    const isValidPreference = (p: Record<string, unknown>) =>
      typeof p.key === "string" && typeof p.value === "string";

    // Backups made before the season kit existed have no wanted list.
    const rawWantedItems = Array.isArray(data.wantedItems)
      ? (data.wantedItems as Record<string, unknown>[])
      : [];
    const isValidWantedItem = (w: Record<string, unknown>) =>
      typeof w.id === "string" && typeof w.name === "string";

    // Nor those made before tags have any.
    const rawTags = Array.isArray(data.tags) ? (data.tags as Record<string, unknown>[]) : [];
    const isValidTag = (tag: Record<string, unknown>) =>
      typeof tag.id === "string" && typeof tag.name === "string";
    const rawItemTags = Array.isArray(data.itemTags)
      ? (data.itemTags as Record<string, unknown>[])
      : [];
    const isValidItemTag = (link: Record<string, unknown>) =>
      typeof link.item_id === "string" && typeof link.tag_id === "string";

    const isValidLocation = (l: Record<string, unknown>) => {
      if (typeof l.id !== "string" || typeof l.name !== "string" || typeof l.outline !== "string") {
        return false;
      }
      try {
        return isValidOutline(JSON.parse(l.outline));
      } catch {
        return false;
      }
    };

    if (
      !rawZones.every(isValidZone) ||
      !rawItems.every(isValidItem) ||
      !rawWantedItems.every(isValidWantedItem) ||
      !rawTags.every(isValidTag) ||
      !rawItemTags.every(isValidItemTag) ||
      !rawPreferences.every(isValidPreference)
    ) {
      Alert.alert(t("settings.error"), t("settings.import_invalid_format"));
      return;
    }

    // Backups predating multi-location support have no `locations` array and
    // no per-zone location_id: fall back to a single generated "Van" location
    // owning every zone in the file, so an old backup still imports cleanly.
    let rawLocations: Record<string, unknown>[];
    if (Array.isArray(data.locations)) {
      rawLocations = data.locations as Record<string, unknown>[];
      if (!rawLocations.every(isValidLocation)) {
        Alert.alert(t("settings.error"), t("settings.import_invalid_format"));
        return;
      }
    } else {
      const template = getTemplate("van");
      const fallbackLocationId = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      rawLocations = [
        { id: fallbackLocationId, name: t(template.nameKey), outline: JSON.stringify(template.outline), sort_order: 0 },
      ];
      for (const zone of rawZones) {
        if (!zone.location_id) zone.location_id = fallbackLocationId;
      }
    }

    const locationIds = new Set(rawLocations.map((l) => l.id as string));
    if (rawZones.some((z) => !locationIds.has(z.location_id as string))) {
      Alert.alert(t("settings.error"), t("settings.import_invalid_format"));
      return;
    }

    const zoneIds = new Set(rawZones.map((z) => z.id as string));
    if (rawItems.some((i) => !zoneIds.has(i.zone_id as string))) {
      Alert.alert(t("settings.error"), t("settings.import_orphan_items"));
      return;
    }

    // Informational only: the backup's own format hasn't changed between
    // versions so far, so a newer-version backup just gets a heads-up in the
    // confirm question rather than being blocked or migrated.
    const backupVersion = typeof data.appVersion === "string" ? data.appVersion : "";
    const backupExportedAt = typeof data.exportedAt === "string" ? data.exportedAt : "";
    const currentVersion = Constants.expoConfig?.version ?? "";
    const backupIsNewer =
      backupVersion !== "" &&
      currentVersion !== "" &&
      compareVersions(backupVersion, currentVersion) > 0;

    // Backups made before `exportedAt` existed only carry a version, so this
    // degrades gracefully: full "date — version" line, version-only, or
    // nothing at all for very old backups with neither field.
    const exportedDate = backupExportedAt ? new Date(backupExportedAt) : null;
    const hasValidDate = !!exportedDate && !isNaN(exportedDate.getTime());
    let backupInfoLine = "";
    if (backupVersion && hasValidDate) {
      backupInfoLine = t("settings.import_backup_info", {
        date: exportedDate!.toLocaleDateString(i18n.language),
        version: backupVersion,
      });
    } else if (backupVersion) {
      backupInfoLine = t("settings.import_backup_info_version_only", { version: backupVersion });
    }

    const doImport = async () => {
      setImporting(true);
      // An import replaces everything on the device, so keep a copy of what's
      // there first — and refuse to go on without one.
      let snapshotId: string;
      try {
        snapshotId = await saveImportSnapshot();
      } catch (e) {
        setImporting(false);
        Alert.alert(t("settings.error"), t("settings.import_snapshot_error") + " " + (e as Error).message);
        return;
      }
      const ok = await applyImport(rawLocations, rawZones, rawItems, rawPreferences, rawWantedItems, rawTags, rawItemTags, {
        title: t("settings.import_success_title"),
        message: t("settings.import_success"),
        recordAsBackedUp: true,
      });
      // Nothing was replaced, so there's nothing to undo.
      if (!ok) await deleteImportSnapshot(snapshotId).catch(() => {});
      if (ok && unlocked?.keyToKeep) {
        try {
          await turnOnBackupProtection(unlocked.keyToKeep);
        } catch (e) {
          Alert.alert(t("settings.error"), t("protect.keep_error") + " " + (e as Error).message);
        }
        await refreshProtection();
      }
      await refreshSnapshotInfo();
      setImporting(false);
    };

    const message = [
      backupInfoLine,
      t("settings.import_confirm_text"),
      backupIsNewer
        ? t("settings.import_newer_version_warning", { version: backupVersion })
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    const confirmed = await askConfirm({
      title: t("settings.import_confirm_title", {
        locations: t("backup.count_locations", { count: rawLocations.length }),
        zones: t("backup.count_zones", { count: rawZones.length }),
        items: t("backup.count_items", { count: rawItems.length }),
      }),
      message,
      confirmLabel: t("settings.import_confirm_btn"),
      cancelLabel: t("map.cancel"),
      danger: true,
    });
    if (confirmed) await doImport();
  };

  const handleImport = async () => {
    try {
      if (Platform.OS === "web") {
        const content = await pickFileWeb();
        if (content) await importData(content);
      } else {
        const DocumentPicker = await import("expo-document-picker");
        const { File } = await import("expo-file-system");
        const result = await DocumentPicker.getDocumentAsync({
          type: "application/json",
          copyToCacheDirectory: true,
        });
        if (result.canceled) return;
        const asset = result.assets?.[0];
        if (!asset?.uri) return;
        const file = new File(asset.uri);
        const content = await file.text();
        await importData(content);
      }
    } catch (e) {
      Alert.alert(t("settings.error"), t("settings.import_error") + " " + (e as Error).message);
    }
  };

  return (
    <View ref={screenRef} style={styles.container}>
      <ScrollView
        ref={scrollRef}
        style={[styles.container, { backgroundColor: palette.surface }]}
        contentContainerStyle={{ paddingBottom: insets.bottom + 20 + keyboardOverlap }}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={(e) => {
          scrollY.current = e.nativeEvent.contentOffset.y;
        }}
      >
        <View style={styles.section}>
          <Text variant="titleMedium" style={styles.sectionTitle}>
            {t("settings.title_data")}
          </Text>
          <Text variant="bodySmall" style={[styles.description, { color: palette.onSurfaceVariant }]}>
            {t("settings.desc_data")}
          </Text>
          <Button
            mode="contained"
            icon="export"
            onPress={handleExport}
            loading={exporting}
            style={styles.button}
          >
            {t("settings.btn_export")}
          </Button>
          <Button
            mode="outlined"
            icon="import"
            onPress={handleImport}
            loading={importing}
            style={styles.button}
          >
            {t("settings.btn_import")}
          </Button>
          {snapshotInfo && (
            <>
              <Button
                mode="text"
                icon="undo"
                onPress={handleUndoImport}
                disabled={importing}
                style={styles.button}
              >
                {t("settings.btn_undo_import")}
              </Button>
              <Text variant="bodySmall" style={{ color: palette.onSurfaceVariant }}>
                {t("settings.undo_import_hint", {
                  date: new Date(snapshotInfo.savedAt).toLocaleString(i18n.language),
                })}
              </Text>
            </>
          )}
          {BACKUP_PROTECTION_SUPPORTED && (
            <>
              <View style={[styles.switchRow, styles.switchRowSpaced]}>
                <Text variant="bodyMedium" style={styles.switchLabel}>
                  {t("protect.label")}
                </Text>
                <Switch value={protection !== "off"} onValueChange={handleProtectionChange} />
              </View>
              <Text
                variant="bodySmall"
                style={{ color: protection === "lost" ? palette.sheetDanger : palette.onSurfaceVariant }}
              >
                {protection === "lost" ? t("protect.key_lost") : t("protect.label_hint")}
              </Text>
              {protection !== "off" && (
                <Button
                  mode="text"
                  icon="lock-reset"
                  onPress={() => setPasswordSheetOpen(true)}
                  style={styles.changePassword}
                >
                  {t("protect.change_btn")}
                </Button>
              )}
            </>
          )}
          <View style={[styles.switchRow, styles.switchRowSpaced]}>
            <Text variant="bodyMedium" style={styles.switchLabel}>
              {t("settings.backup_reminders_enabled")}
            </Text>
            <Switch value={backupRemindersEnabled} onValueChange={setBackupRemindersEnabled} />
          </View>
          <Text variant="bodySmall" style={{ color: palette.onSurfaceVariant }}>
            {t("settings.backup_reminders_hint")}
          </Text>
          <Text variant="bodySmall" style={[styles.lastBackup, { color: palette.onSurfaceVariant }]}>
            {lastBackupAt
              ? t("settings.last_backup", {
                  date: new Date(lastBackupAt).toLocaleDateString(i18n.language),
                })
              : t("settings.last_backup_never")}
          </Text>
        </View>
        <Divider />
        <View style={styles.section}>
          <Text variant="titleMedium" style={styles.sectionTitle}>
            {t("settings.title_appearance")}
          </Text>
          <Text variant="bodySmall" style={[styles.description, { color: palette.onSurfaceVariant }]}>
            {t("settings.desc_appearance")}
          </Text>
          <SegmentedButtons
            value={themeMode}
            onValueChange={(v) => setThemeMode(v as ThemeMode)}
            buttons={[
              { value: "auto", label: t("settings.theme_auto"), icon: "theme-light-dark" },
              { value: "light", label: t("settings.theme_light"), icon: "weather-sunny" },
              { value: "dark", label: t("settings.theme_dark"), icon: "weather-night" },
            ]}
          />
          <View style={[styles.switchRow, styles.switchRowSpaced]}>
            <Text variant="bodyMedium" style={styles.switchLabel}>
              {t("settings.left_handed_label")}
            </Text>
            <Switch
              value={leftHanded}
              onValueChange={setLeftHanded}
              accessibilityLabel={t("settings.left_handed_label")}
            />
          </View>
          <Text variant="bodySmall" style={{ color: palette.onSurfaceVariant }}>
            {t("settings.left_handed_hint")}
          </Text>
          <HandPreview leftHanded={leftHanded} />
          <View style={[styles.switchRow, styles.switchRowSpaced]}>
            <Text variant="bodyMedium" style={styles.switchLabel}>
              {t("settings.menu_header_label")}
            </Text>
            <Switch value={showMenuHeader} onValueChange={setShowMenuHeader} />
          </View>
          <Text variant="bodySmall" style={{ color: palette.onSurfaceVariant }}>
            {t("settings.menu_header_hint")}
          </Text>
          <MenuHeaderPreview showHeader={showMenuHeader} />
          <View style={[styles.switchRow, styles.switchRowSpaced]}>
            <Text variant="bodyMedium" style={styles.switchLabel}>
              {t("settings.zone_color_full_screen_label")}
            </Text>
            <Switch value={zoneColorFullScreen} onValueChange={setZoneColorFullScreen} />
          </View>
          <Text variant="bodySmall" style={{ color: palette.onSurfaceVariant }}>
            {t("settings.zone_color_full_screen_hint")}
          </Text>
          <ZoneColorPreview fullScreen={zoneColorFullScreen} />
          <Text variant="bodyMedium" style={styles.addMenuLabel}>
            {t("settings.add_menu_label")}
          </Text>
          <SegmentedButtons
            value={addMenuLayout}
            onValueChange={(v) => setAddMenuLayout(v as AddMenuLayout)}
            buttons={[
              { value: "list", label: t("settings.add_menu_list"), icon: "format-list-bulleted" },
              { value: "bar", label: t("settings.add_menu_bar"), icon: "dots-horizontal" },
            ]}
          />
          <AddMenuPreview layout={addMenuLayout} />
          <Text variant="bodyMedium" style={styles.headerIconsLabel}>
            {t("settings.header_icons_label")}
          </Text>
          <Text variant="bodySmall" style={[styles.description, { color: palette.onSurfaceVariant }]}>
            {t("settings.header_icons_hint")}
          </Text>
          {headerIconChoices.map(({ key, icon, label }) => (
            <View key={key} style={styles.headerIconRow}>
              <Icon source={icon} size={22} color={palette.onSurfaceVariant} />
              <Text variant="bodyMedium" style={styles.headerIconName}>
                {label}
              </Text>
              <Switch
                value={pinnedHeaderIcons.includes(key)}
                onValueChange={(on) =>
                  setPinnedHeaderIcons(
                    PINNABLE_HEADER_ICONS.filter((other) =>
                      other === key ? on : pinnedHeaderIcons.includes(other)
                    )
                  )
                }
                accessibilityLabel={label}
              />
            </View>
          ))}
          <HeaderIconsPreview
            // The preview shows a location, which has no settings button.
            icons={headerIconChoices.filter(({ key }) => key !== "settings")}
            pinned={pinnedHeaderIcons}
          />
        </View>
        <Divider />
        <View style={styles.section}>
          <Text variant="titleMedium" style={styles.sectionTitle}>
            {t("tags.title")}
          </Text>
          <Text variant="bodySmall" style={[styles.description, { color: palette.onSurfaceVariant }]}>
            {t("tags.settings_desc")}
          </Text>
          <SettingsShortcutCard
            icon="tag-multiple-outline"
            accent={palette.kitAction}
            title={t("tags.yours")}
            subtitle={t(tagCount > 0 ? "tags.count" : "tags.start", { count: tagCount })}
            onPress={() => router.push("/tags")}
          />
        </View>
        <Divider />
        <View style={styles.section}>
          <Text variant="titleMedium" style={styles.sectionTitle}>
            {t("scan.settings_title")}
          </Text>
          <View style={styles.switchRow}>
            <Text variant="bodyMedium" style={styles.switchLabel}>
              {t("scan.lookup")}
            </Text>
            <Switch value={!!productLookup} onValueChange={setProductLookup} />
          </View>
          <Text variant="bodySmall" style={{ color: palette.onSurfaceVariant }}>
            {t("scan.lookup_hint")}
          </Text>
        </View>
        <Divider />
        <View style={styles.section}>
          <Text variant="titleMedium" style={styles.sectionTitle}>
            {t("settings.title_season")}
          </Text>
          <Text variant="bodySmall" style={[styles.description, { color: palette.onSurfaceVariant }]}>
            {t("settings.desc_season")}
          </Text>
          <SegmentedButtons
            value={seasonMode}
            onValueChange={(v) => handleSeasonModeChange(v as SeasonMode)}
            buttons={[
              {
                value: "summer",
                label: t("settings.season_summer"),
                icon: () => <SeasonBadge season="summer" size={22} />,
              },
              {
                value: "winter",
                label: t("settings.season_winter"),
                icon: () => <SeasonBadge season="winter" size={22} />,
              },
            ]}
          />
          <View style={styles.seasonCard}>
            <SettingsShortcutCard
              icon={seasonMode === "winter" ? "snowflake" : "weather-sunny"}
              accent={palette.kitAction}
              title={t("settings.season_card")}
              subtitle={
                nothingToChange
                  ? t("changeover.nothing")
                  : t(`changeover.title_${seasonMode}`)
              }
              tiles={
                nothingToChange
                  ? undefined
                  : [
                      {
                        key: "remove",
                        icon: "export",
                        color: palette.kitHome,
                        count: changeover?.toRemove.length ?? null,
                        label: t("changeover.to_remove"),
                      },
                      {
                        key: "add",
                        icon: "tray-arrow-down",
                        color: palette.kitVan,
                        count: changeover?.toAdd.length ?? null,
                        label: t("changeover.to_add"),
                      },
                    ]
              }
              onPress={() => setChangeoverVisible(true)}
            />
          </View>
        </View>
        <Divider />
        <View style={styles.section}>
          <Text variant="titleMedium" style={styles.sectionTitle}>
            {t("settings.title_reminders")}
          </Text>
          <Text variant="bodySmall" style={[styles.description, { color: palette.onSurfaceVariant }]}>
            {t("settings.desc_reminders")}
          </Text>
          <View style={styles.switchRow}>
            <Text variant="bodyMedium">{t("settings.reminders_enabled")}</Text>
            <Switch value={remindersEnabled} onValueChange={handleToggleReminders} />
          </View>
          <SettingsShortcutCard
            icon="calendar-clock"
            accent={palette.warningOn}
            title={t("expiration.overview_title")}
            subtitle={
              !expiringItems
                ? "…"
                : expiringItems.length === 0
                  ? t("expiration.empty")
                  : t("settings.expiration_card_count", { count: expiringItems.length })
            }
            tiles={
              expiringItems?.length === 0
                ? undefined
                : (["expired", "soon", "ok"] as const).map((status) => ({
                    key: status,
                    icon: expirationIconName(status),
                    color: status === "ok" ? palette.success : expirationIconColor(status, palette),
                    count: expirationCounts?.[status] ?? null,
                    label: t(`settings.expiration_card_${status}`, {
                      count: expirationCounts?.[status] ?? 0,
                    }),
                  }))
            }
            onPress={() => setOverviewVisible(true)}
          />
        </View>
        {LOANS_SUPPORTED && (
          <>
            <Divider />
            <View style={styles.section}>
              <Text variant="titleMedium" style={styles.sectionTitle}>
                {t("loan.settings_title")}
              </Text>
              <Text
                variant="bodySmall"
                style={[styles.description, { color: palette.onSurfaceVariant }]}
              >
                {t("loan.settings_desc")}
              </Text>
              <Button
                mode="contained"
                icon={LENT_ICON}
                onPress={() => openLoanSheet({ kind: "loans", pick: true })}
                style={styles.button}
              >
                {t("loan.lend_one")}
              </Button>
              <Button
                mode="outlined"
                icon={BORROWED_ICON}
                onPress={() => openLoanSheet({ kind: "receive" })}
                style={styles.button}
              >
                {t("loan.receive")}
              </Button>
              {loans.length > 0 && (
                <View style={styles.loansCard}>
                  <SettingsShortcutCard
                    icon={LOANS_ICON}
                    accent={palette.kitAction}
                    title={t("loan.see_all")}
                    subtitle={t("loan.current_count", { count: loans.length })}
                    tiles={[
                      {
                        key: "lent",
                        icon: LENT_ICON,
                        color: palette.kitAction,
                        count: lent,
                        label: t("loan.tile_lent", { count: lent }),
                      },
                      {
                        key: "borrowed",
                        icon: BORROWED_ICON,
                        color: palette.kitAction,
                        count: borrowed,
                        label: t("loan.tile_borrowed", { count: borrowed }),
                      },
                      {
                        key: "review",
                        icon: TO_REVIEW_ICON,
                        color: palette.sheetWarning,
                        count: toReview,
                        label: t("loan.tile_review"),
                      },
                    ]}
                    onPress={() => openLoanSheet({ kind: "loans" })}
                  />
                </View>
              )}
              <View ref={firstNameRef} collapsable={false}>
                <FirstNameCard value={firstName} onChange={setFirstName} />
              </View>
              <Text
                variant="bodySmall"
                style={[styles.firstNameHint, { color: palette.onSurfaceVariant }]}
              >
                {t("loan.first_name_hint")}
              </Text>
              <View style={[styles.switchRow, styles.switchRowSpaced]}>
                <Text variant="bodyMedium" style={styles.switchLabel}>
                  {t("loan.reminders")}
                </Text>
                <Switch value={loanReminders} onValueChange={setLoanReminders} />
              </View>
              <Text variant="bodySmall" style={{ color: palette.onSurfaceVariant }}>
                {t("loan.reminders_hint")}
              </Text>
            </View>
          </>
        )}
        <Divider />
        <View style={styles.section}>
          <Text variant="titleMedium" style={styles.sectionTitle}>
            {t("settings.title_help")}
          </Text>
          <Text variant="bodySmall" style={[styles.description, { color: palette.onSurfaceVariant }]}>
            {t("settings.desc_help")}
          </Text>
          <Button
            mode="outlined"
            icon="school-outline"
            onPress={() => {
              router.push("/");
              showTutorial();
            }}
            style={styles.button}
          >
            {t("settings.btn_tutorial")}
          </Button>
        </View>
        <Divider />
        <View style={styles.section}>
          <Text variant="titleMedium" style={styles.sectionTitle}>
            {t("settings.title_language")}
          </Text>
          <Text variant="bodySmall" style={[styles.description, { color: palette.onSurfaceVariant }]}>
            {t("settings.desc_language")}
          </Text>
          {/* The trigger looks the same everywhere; what it opens is the
              platform's own picker — an action sheet on iOS, the browser's
              select on web, the app's Material dropdown on Android. */}
          <View ref={languageButtonRef} style={styles.languageTrigger}>
            <Button
              mode="outlined"
              icon="translate"
              onPress={Platform.OS === "web" ? undefined : openLanguagePicker}
            >
              {languageLabel(languagePreference)}
            </Button>
            {Platform.OS === "web" &&
              // Invisible native <select> stacked over the Paper Button so the
              // browser's own dropdown opens on click, while the visible control
              // still matches the rest of the screen. Mirrors the date input in
              // ItemSheet.
              React.createElement(
                "select",
                {
                  value: languagePreference,
                  onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                    setLanguagePreference(e.target.value as LanguagePreference),
                  style: {
                    position: "absolute",
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    width: "100%",
                    height: "100%",
                    opacity: 0,
                    cursor: "pointer",
                    border: "none",
                  },
                },
                LANGUAGE_OPTIONS.map((option) =>
                  React.createElement("option", { key: option, value: option }, languageLabel(option))
                )
              )}
          </View>
        </View>
        <Divider />
        <View style={styles.section}>
          <Text variant="titleMedium" style={styles.sectionTitle}>
            {t("settings.title_about")}
          </Text>
          <Text variant="bodySmall" style={[styles.description, { color: palette.onSurfaceVariant }]}>
            {t("settings.desc_about")}
          </Text>
          <Animated.View style={[styles.versionWrap, versionHintStyle]}>
            <Text
              variant="bodySmall"
              onPress={handleVersionTap}
              style={{ color: palette.onSurfaceVariant }}
            >
              {t("settings.version_label", { version: Constants.expoConfig?.version ?? "" })}
            </Text>
          </Animated.View>
        </View>
        <LoanSheets active={isFocused} />
        <SeasonSheet
          open={changeoverVisible}
          season={seasonMode}
          onClose={() => {
            setChangeoverVisible(false);
            loadCardItems();
          }}
        />
        <ExpirationSheet
          open={overviewVisible}
          categories={["expired", "soon", "ok"]}
          title={t("expiration.overview_title")}
          onClose={() => {
            setOverviewVisible(false);
            loadCardItems();
          }}
        />
        <BackupPasswordSheet
          open={passwordSheetOpen}
          changing={protection !== "off"}
          onClose={() => setPasswordSheetOpen(false)}
          onSaved={refreshProtection}
        />
        <UnlockBackupSheet
          backup={locked?.backup ?? null}
          canKeep={!!locked?.canKeep}
          onDone={(result) => {
            setLocked(null);
            locked?.done(result);
          }}
        />
        {/* Android's language picker: the app's own Material dropdown, since
            React Native exposes no native spinner. Never opened on iOS or web,
            which have their own pickers above. */}
        <ContextMenu
          visible={!!languageAnchor}
          onDismiss={() => setLanguageAnchor(null)}
          anchor={languageAnchor ?? { x: 0, y: 0 }}
          dropdown
          items={[
            ...LANGUAGE_OPTIONS.map((option, index) => ({
              icon: option === "system" ? "cellphone-cog" : "translate",
              label: languageLabel(option),
              selected: languagePreference === option,
              onPress: () => setLanguagePreference(option),
              // Separates "System" from the language list below it.
              dividerBefore: index === 1,
            })),
            {
              icon: "close",
              label: t("map.cancel"),
              onPress: () => {},
              dividerBefore: true,
            },
          ]}
        />
      </ScrollView>
      {gameUnlocking && <GameUnlockOverlay onFinish={handleGameUnlockFinish} />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  versionWrap: { alignSelf: "flex-start" },
  section: { padding: 20 },
  sectionTitle: { marginBottom: 8 },
  description: { marginBottom: 16 },
  button: { marginBottom: 12 },
  switchRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  changePassword: { alignSelf: "flex-start", marginTop: 4 },
  headerIconsLabel: { marginTop: 16, marginBottom: 4 },
  headerIconRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 8 },
  headerIconName: { flex: 1 },
  seasonCard: { marginTop: 16 },
  firstNameHint: { marginTop: 6 },
  loansCard: { marginTop: 4, marginBottom: 12 },
  switchRowSpaced: {
    marginTop: 16,
  },
  addMenuLabel: { marginTop: 20, marginBottom: 12 },
  // Relative so the web <select> overlay can cover the button exactly.
  languageTrigger: { position: "relative" },
  // Keeps a long label from pushing the switch off the row.
  switchLabel: { flex: 1, paddingRight: 12 },
  lastBackup: { marginTop: 8, fontStyle: "italic" },
});
