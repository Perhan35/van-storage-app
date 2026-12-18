import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Icon } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { useRouter } from "expo-router";
import { listSeasonalItems, SeasonalItem } from "../../db/repository";
import { SeasonMode, useAppStore } from "../../store/useAppStore";
import { useAppTheme } from "../../theme/useAppTheme";
import { splitSeasonChangeover } from "../../utils/season";
import { seasonIconName } from "../seasonIcon";
import { SeasonBadge } from "../SeasonBadge";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import { Card, ListRow, Muted, SectionTitle } from "./base/SheetUI";

type Props = {
  open: boolean;
  season: SeasonMode;
  onClose: () => void;
};

// What to take out and put back when the season changes. Each tap is done at
// once and the row leaves; the bar at the top counts them.
export function SeasonSheet({ open, season, onClose }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const { palette } = useAppTheme();
  const sheet = useRef<AppSheetHandle>(null);
  const setItemOutOfVan = useAppStore((s) => s.setItemOutOfVan);
  // Null until loaded.
  const [items, setItems] = useState<SeasonalItem[] | null>(null);
  // How many there were when the sheet opened.
  const [total, setTotal] = useState(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setItems(null);
    listSeasonalItems()
      .then((data) => {
        if (cancelled) return;
        const { toRemove, toAdd } = splitSeasonChangeover(data, season);
        setItems(data);
        setTotal(toRemove.length + toAdd.length);
      })
      .catch((e) => console.warn("Loading the season changeover failed", e));
    return () => {
      cancelled = true;
    };
  }, [open, season]);

  const { toRemove, toAdd } = useMemo(
    () => splitSeasonChangeover(items ?? [], season),
    [items, season]
  );
  const left = toRemove.length + toAdd.length;
  const done = Math.max(0, total - left);

  const apply = useCallback(
    async (item: SeasonalItem, outOfVan: boolean) => {
      try {
        await setItemOutOfVan(item.id, outOfVan);
        // Read again rather than patched: what is inside the item follows it.
        setItems(await listSeasonalItems());
      } catch (e) {
        console.warn("Season changeover action failed", e);
      }
    },
    [setItemOutOfVan]
  );

  const openItem = async (item: SeasonalItem) => {
    await sheet.current?.close();
    // The zone screen only knows the active location's zones. Any overview
    // stays underneath, so back returns there.
    const { activeLocationId, zonesByLocation, setActiveLocation } = useAppStore.getState();
    const locationId = Object.keys(zonesByLocation).find((id) =>
      zonesByLocation[id].some((z) => z.id === item.zone_id)
    );
    if (locationId && locationId !== activeLocationId) {
      await setActiveLocation(locationId, { keepOverviewMode: true });
    }
    router.push(`/zone/${item.zone_id}?highlightItemId=${item.id}`);
  };

  const section = (title: string, list: SeasonalItem[], takeOut: boolean) =>
    list.length > 0 && (
      <>
        <SectionTitle>{title}</SectionTitle>
        <Card>
          {list.map((item) => {
            const icon = seasonIconName(item.season);
            return (
              <ListRow
                key={item.id}
                title={item.name}
                subtitle={`${item.location_name}, ${item.zone_name}`}
                left={icon && <SeasonBadge season={item.season} size={24} />}
                action={{
                  icon: takeOut ? "export" : item.location_icon,
                  label: t(takeOut ? "zone.take_out" : "zone.put_back"),
                  onPress: () => apply(item, takeOut),
                }}
                onPress={() => openItem(item)}
              />
            );
          })}
        </Card>
      </>
    );

  return (
    <AppSheet
      ref={sheet}
      open={open}
      onClose={onClose}
      title={t(`changeover.title_${season}`)}
      leave="close"
    >
      {total > 0 && (
        <View
          style={styles.progress}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={t("changeover.progress", { done, count: total })}
        >
          <View style={[styles.track, { backgroundColor: palette.sheetLine }]}>
            <View
              style={[
                styles.bar,
                { backgroundColor: palette.kitAction, width: `${(done / total) * 100}%` },
              ]}
            />
          </View>
          <Text style={[styles.progressText, { color: palette.onSurface }]}>
            {t("changeover.progress", { done, count: total })}
          </Text>
        </View>
      )}
      {section(t("changeover.to_remove"), toRemove, true)}
      {section(t("changeover.to_add"), toAdd, false)}
      {items !== null && left === 0 && (
        <Muted style={styles.empty}>{t("changeover.nothing")}</Muted>
      )}
    </AppSheet>
  );
}

const styles = StyleSheet.create({
  progress: { flexDirection: "row", alignItems: "center", gap: 12 },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: "hidden" },
  bar: { height: 8, borderRadius: 4 },
  progressText: { fontSize: 16, fontWeight: "600" },
  empty: { textAlign: "center", paddingVertical: 24 },
});
