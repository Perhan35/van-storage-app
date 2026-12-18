import React, { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import type { ScrollViewInstance } from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { Icon } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { useRouter } from "expo-router";
import { ItemWithExpiration, listItemsWithExpiration } from "../../db/repository";
import { useAppStore } from "../../store/useAppStore";
import { useAppTheme } from "../../theme/useAppTheme";
import { addMonths, formatLongIso, parseIsoDate, toIsoDate } from "../../utils/date";
import { ExpirationStatus, getExpirationStatus } from "../../utils/expiration";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import { CalendarCard } from "./base/CalendarCard";
import {
  Card,
  Chip,
  DangerButton,
  Headline,
  LinkRow,
  ListRow,
  Muted,
  SectionTitle,
  StackedRow,
} from "./base/SheetUI";

type Props = {
  open: boolean;
  categories: ExpirationStatus[];
  title: string;
  // `leaving`: it closed to show one of its items, so another screen is about
  // to open.
  onClose: (leaving: boolean) => void;
};

const CATEGORY_ORDER: ExpirationStatus[] = ["expired", "soon", "ok"];
const CATEGORY_LABELS: Record<ExpirationStatus, string> = {
  expired: "expiration.cat_expired",
  soon: "expiration.cat_soon",
  ok: "expiration.cat_ok",
};

// New dates one tap away, counted from today.
const QUICK_DATES = [
  { months: 6, label: "expiration.plus_6_months" },
  { months: 12, label: "expiration.plus_1_year" },
  { months: 24, label: "expiration.plus_2_years" },
];

// Every item with a date, one block per location, the most urgent first.
export function ExpirationSheet({ open, categories, title, onClose }: Props) {
  const { t, i18n } = useTranslation();
  const { palette } = useAppTheme();
  const router = useRouter();
  const sheet = useRef<AppSheetHandle>(null);
  const leaving = useRef(false);
  // Null until loaded.
  const [items, setItems] = useState<ItemWithExpiration[] | null>(null);
  // Locations folded by tapping their header. Not remembered: every opening
  // starts with everything visible, so no expired item stays hidden.
  const [closedLocations, setClosedLocations] = useState<ReadonlySet<string>>(new Set());
  const scrollRef = useRef<ScrollViewInstance>(null);
  const scrollY = useRef(0);
  const bodyY = useRef<Record<string, number>>({});
  const headerHeight = useRef<Record<string, number>>({});
  // The item being given a new date, on a page of its own.
  const [editing, setEditing] = useState<ItemWithExpiration | null>(null);
  // "YYYY-MM-DD", empty until one is picked.
  const [pickedDate, setPickedDate] = useState("");
  const [androidPicker, setAndroidPicker] = useState(false);
  const saving = useRef(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    leaving.current = false;
    setClosedLocations(new Set());
    setItems(null);
    scrollY.current = 0;
    listItemsWithExpiration()
      .then((data) => {
        if (!cancelled) setItems(data);
      })
      .catch((e) => console.warn("Loading the expiration dates failed", e));
    return () => {
      cancelled = true;
    };
  }, [open]);

  const openDatePage = (item: ItemWithExpiration) => {
    setPickedDate("");
    setEditing(item);
  };

  const closeDatePage = () => {
    setEditing(null);
    setAndroidPicker(false);
  };

  // Null removes the date. Resolves to whether it was saved.
  const saveDate = async (date: string | null): Promise<boolean> => {
    if (!editing || saving.current) return false;
    saving.current = true;
    try {
      await useAppStore.getState().setItemExpiration(editing.id, date);
      // Read again rather than patched: the new date changes its place.
      setItems(await listItemsWithExpiration());
      closeDatePage();
      return true;
    } catch (e) {
      console.warn("Saving the expiration date failed", e);
      Alert.alert(t("settings.error"), t("kit.save_error"));
      return false;
    } finally {
      saving.current = false;
    }
  };

  const statusColor: Record<ExpirationStatus, string> = {
    expired: palette.sheetDanger,
    // Not sheetWarning: dark enough to read easily, it looks like the red.
    soon: palette.expiringSoon,
    ok: palette.sheetMuted,
  };

  const toggleLocation = (locationId: string) => {
    const closing = !closedLocations.has(locationId);
    setClosedLocations((prev) => {
      const next = new Set(prev);
      if (!next.delete(locationId)) next.add(locationId);
      return next;
    });
    // Folding a block whose header is stuck to the top removes content above
    // the current position: go back to that header, or the list would jump
    // somewhere into the next location.
    const headerY = (bodyY.current[locationId] ?? 0) - (headerHeight.current[locationId] ?? 0);
    if (closing && scrollY.current > headerY) {
      scrollRef.current?.scrollTo({ y: Math.max(headerY, 0), animated: false });
    }
  };

  const handleOpenItem = async (item: ItemWithExpiration) => {
    leaving.current = true;
    await sheet.current?.close();
    // The zone screen only knows the active location's zones, and this list
    // spans all of them. The overview stays underneath, so back returns there.
    const { activeLocationId, setActiveLocation } = useAppStore.getState();
    if (item.location_id !== activeLocationId) {
      await setActiveLocation(item.location_id, { keepOverviewMode: true });
    }
    router.push(`/zone/${item.zone_id}?highlightItemId=${item.id}`);
  };

  // One block per location, each split by category. The query returns items
  // in the overview's location order, then by expiration_date ascending, so
  // the most urgent item within each category stays first after filtering.
  // Memoized so renders from unrelated parent state don't recompute it. Both
  // call sites pass an inline array literal for `categories`, so the dep is
  // its joined content rather than the array reference — otherwise this would
  // still recompute every render.
  const categoriesKey = categories.join(",");
  const locationBlocks = useMemo(() => {
    const byLocation = new Map<string, ItemWithExpiration[]>();
    for (const item of items ?? []) {
      const list = byLocation.get(item.location_id);
      if (list) list.push(item);
      else byLocation.set(item.location_id, [item]);
    }
    return [...byLocation.values()]
      .map((locationItems) => ({
        id: locationItems[0].location_id,
        name: locationItems[0].location_name,
        icon: locationItems[0].location_icon,
        groups: CATEGORY_ORDER.filter((status) => categories.includes(status))
          .map((status) => ({
            status,
            items: locationItems.filter(
              (item) =>
                getExpirationStatus(item.expiration_date as string, item.reminder_days) === status
            ),
          }))
          .filter((group) => group.items.length > 0),
      }))
      .filter((block) => block.groups.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- categoriesKey stands in for categories
  }, [items, categoriesKey]);

  // Named even when only one block is left, as long as the user has several
  // locations: otherwise nothing would say which one the items are in.
  const showLocationNames = useAppStore((s) => s.locations.length > 1);

  const content = locationBlocks.flatMap((block) => {
    const isOpen = !showLocationNames || !closedLocations.has(block.id);
    const count = block.groups.reduce((n, group) => n + group.items.length, 0);
    const body = (
      <View
        key={`${block.id}-body`}
        style={isOpen && styles.body}
        onLayout={(e) => {
          bodyY.current[block.id] = e.nativeEvent.layout.y;
        }}
      >
        {isOpen &&
          block.groups.map((group) => (
            <React.Fragment key={group.status}>
              <SectionTitle color={statusColor[group.status]}>
                {t(CATEGORY_LABELS[group.status])}
              </SectionTitle>
              <Card>
                {group.items.map((item) => (
                  <ListRow
                    key={item.id}
                    title={item.name}
                    titleColor={group.status === "ok" ? undefined : statusColor[group.status]}
                    subtitle={`${item.zone_name}, ${formatLongIso(
                      item.expiration_date as string,
                      i18n.language
                    )}`}
                    action={{
                      icon: "check-bold",
                      label: t("expiration.new_date"),
                      onPress: () => openDatePage(item),
                    }}
                    onPress={() => handleOpenItem(item)}
                  />
                ))}
              </Card>
            </React.Fragment>
          ))}
      </View>
    );
    if (!showLocationNames) return [body];
    return [
      // A sticky header's own style moves to a wrapper, so the row layout
      // belongs on the Pressable inside.
      <View key={block.id} style={{ backgroundColor: palette.sheetBackground }}>
        <Pressable
          style={styles.locationHeader}
          accessibilityRole="button"
          accessibilityState={{ expanded: isOpen }}
          onPress={() => toggleLocation(block.id)}
          onLayout={(e) => {
            headerHeight.current[block.id] = e.nativeEvent.layout.height;
          }}
        >
          <Icon source={block.icon} size={22} color={palette.onSurface} />
          <Text style={[styles.locationName, { color: palette.onSurface }]}>{block.name}</Text>
          <Text style={[styles.count, { color: palette.sheetMuted }]}>{count}</Text>
          <Icon
            source={isOpen ? "chevron-up" : "chevron-down"}
            size={22}
            color={palette.sheetMuted}
          />
        </Pressable>
      </View>,
      body,
    ];
  });

  const datePage = editing && (
    <>
      <View style={styles.dateHeader}>
        <Headline>{editing.name}</Headline>
        <Muted style={styles.centered}>
          {t("expiration.old_date", {
            date: formatLongIso(editing.expiration_date as string, i18n.language),
          })}
        </Muted>
      </View>
      <Card>
        <StackedRow>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {QUICK_DATES.map(({ months, label }) => {
              const date = toIsoDate(addMonths(new Date(), months));
              return (
                <Chip
                  key={months}
                  label={t(label)}
                  selected={pickedDate === date}
                  onPress={() => setPickedDate(date)}
                />
              );
            })}
          </View>
        </StackedRow>
        {Platform.OS === "android" && (
          <LinkRow
            label={t("expiration.new_date")}
            value={
              pickedDate ? formatLongIso(pickedDate, i18n.language) : t("expiration.pick_date")
            }
            wideLabel
            onPress={() => setAndroidPicker(true)}
          />
        )}
      </Card>
      {Platform.OS !== "android" && (
        <CalendarCard
          value={pickedDate}
          label={t("expiration.new_date")}
          onChange={setPickedDate}
        />
      )}
      <DangerButton label={t("zone.expiration_remove")} onPress={() => saveDate(null)} />
      {Platform.OS === "android" && androidPicker && (
        // A window of the system's own, above the sheet.
        <DateTimePicker
          value={parseIsoDate(pickedDate || toIsoDate(new Date()))}
          mode="date"
          onValueChange={(_event, date) => {
            setAndroidPicker(false);
            setPickedDate(toIsoDate(date));
          }}
          onDismiss={() => setAndroidPicker(false)}
        />
      )}
    </>
  );

  return (
    <AppSheet
      ref={sheet}
      open={open}
      onClose={() => {
        closeDatePage();
        onClose(leaving.current);
      }}
      title={editing ? t("expiration.new_date") : title}
      leave="close"
      page={
        editing ? { key: "date", backLabel: t("expiration.back"), onBack: closeDatePage } : null
      }
      primary={
        editing
          ? { label: t("zone.save"), disabled: !pickedDate, onPress: () => saveDate(pickedDate) }
          : undefined
      }
      guard={{
        dirty: !!editing && pickedDate !== "",
        canSave: true,
        onSave: async () => {
          if (await saveDate(pickedDate)) sheet.current?.close();
        },
      }}
      scrollRef={scrollRef}
      scrollProps={
        editing
          ? undefined
          : {
              // Each block is two direct children, header then body, so the even
              // ones are the headers that stay at the top while scrolling.
              stickyHeaderIndices: showLocationNames
                ? locationBlocks.map((_, index) => index * 2)
                : undefined,
              onScroll: (e) => {
                scrollY.current = e.nativeEvent.contentOffset.y;
              },
              contentContainerStyle: styles.scroll,
            }
      }
    >
      {datePage ? (
        datePage
      ) : content.length > 0 ? (
        content
      ) : items !== null ? (
        // The startup list leaves out the items that are up to date.
        <Muted style={styles.empty}>
          {t(items.length > 0 ? "expiration.all_good" : "expiration.empty")}
        </Muted>
      ) : null}
    </AppSheet>
  );
}

const styles = StyleSheet.create({
  // Spaced inside the blocks instead: a gap would show the list through
  // between a stuck header and what it covers.
  scroll: { gap: 0, paddingTop: 0 },
  body: { gap: 14, paddingBottom: 14 },
  locationHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  locationName: { flex: 1, fontSize: 20, lineHeight: 26, fontWeight: "700" },
  count: { fontSize: 16 },
  dateHeader: { gap: 4, paddingHorizontal: 16 },
  centered: { textAlign: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  empty: { textAlign: "center", paddingVertical: 24 },
});
