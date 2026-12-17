import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, ScrollView, StyleSheet, View } from "react-native";
import { useFocusEffect, useNavigation, useRouter } from "expo-router";
import { Divider, Icon, IconButton, List, Snackbar, Text } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../src/store/useAppStore";
import { getShoppingData, ShoppingData, ShoppingItem } from "../src/db/repository";
import { KitSeason, WantedItem } from "../src/db/database";
import { useAppTheme } from "../src/theme/useAppTheme";
import { shopReason, shopReasonText } from "../src/utils/shopping";
import { BuyItemDialog } from "../src/components/dialogs/BuyItemDialog";
import { FulfillWantedDialog } from "../src/components/dialogs/FulfillWantedDialog";
import { WantedItemDialog } from "../src/components/dialogs/WantedItemDialog";

// Long enough to notice a wrong tap in a shop aisle.
const UNDO_MS = 7000;

const reasonOf = (item: ShoppingItem) =>
  shopReason(
    item,
    { checklist: item.zone_checklist, shop_unchecked: item.zone_shop_unchecked },
    !!item.has_contents
  );

export default function ShoppingScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const insets = useSafeAreaInsets();
  const locations = useAppStore((s) => s.locations);
  const seasonMode = useAppStore((s) => s.seasonMode);
  // Frozen at mount, like the season kit: opened from a location, the list
  // covers that location only; opened from the overview, every location.
  const [scopeLocationId] = useState(() => {
    const { overviewMode, activeLocationId } = useAppStore.getState();
    return overviewMode ? null : activeLocationId;
  });
  const setActiveLocation = useAppStore((s) => s.setActiveLocation);
  const purchaseItem = useAppStore((s) => s.purchaseItem);
  const fulfillWantedItem = useAppStore((s) => s.fulfillWantedItem);
  const addWantedItem = useAppStore((s) => s.addWantedItem);
  const updateWantedItem = useAppStore((s) => s.updateWantedItem);
  const deleteWantedItem = useAppStore((s) => s.deleteWantedItem);

  const [data, setData] = useState<ShoppingData | null>(null);
  const [buying, setBuying] = useState<ShoppingItem | null>(null);
  const [fulfilling, setFulfilling] = useState<WantedItem | null>(null);
  // undefined = closed, null = noting a new thing, else editing that one.
  const [wantedDialogItem, setWantedDialogItem] = useState<WantedItem | null | undefined>(undefined);
  const [done, setDone] = useState<{ text: string; undo: () => Promise<void> } | null>(null);
  const [doneVisible, setDoneVisible] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await getShoppingData(scopeLocationId));
    } catch (e) {
      console.warn("Loading the shopping list failed", e);
    }
  }, [scopeLocationId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  useEffect(() => {
    const name = locations.find((l) => l.id === scopeLocationId)?.name;
    navigation.setOptions({ title: name ? t("shop.title_named", { name }) : t("shop.title") });
  }, [navigation, scopeLocationId, locations, t]);

  // One block per location. The query already sorts by location.
  const blocks = useMemo(() => {
    const byLocation = new Map<string, { name: string; items: ShoppingItem[] }>();
    for (const item of data?.items ?? []) {
      const block = byLocation.get(item.location_id);
      if (block) block.items.push(item);
      else byLocation.set(item.location_id, { name: item.location_name, items: [item] });
    }
    return [...byLocation.entries()].map(([id, block]) => ({ id, ...block }));
  }, [data]);
  const showLocationNames = scopeLocationId === null && locations.length > 1;

  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      console.warn("Shopping list action failed", e);
      Alert.alert(t("settings.error"), t("kit.save_error"));
    }
    await load();
  };

  const announce = (text: string, undo: () => Promise<void>) => {
    setDone({ text, undo });
    setDoneVisible(true);
  };

  const handleBuy = (item: ShoppingItem, bought: number, keepOld: boolean) => {
    setBuying(null);
    run(async () => {
      const undo = await purchaseItem(item.id, bought, keepOld, reasonOf(item) === "unchecked");
      const total = (keepOld ? item.quantity : 0) + bought;
      announce(t("shop.done", { name: item.name, total }), undo);
    });
  };

  const handleFulfill = (
    item: WantedItem,
    zoneId: string,
    outOfVan: boolean,
    quantity: number
  ) => {
    setFulfilling(null);
    run(async () => {
      const undo = await fulfillWantedItem(item, zoneId, outOfVan, quantity);
      announce(t("shop.done", { name: item.name, total: quantity }), undo);
    });
  };

  const handleSaveWanted = (name: string, season: KitSeason, notes: string) => {
    const editing = wantedDialogItem;
    setWantedDialogItem(undefined);
    run(() =>
      editing
        ? updateWantedItem(editing.id, name, season, notes)
        : addWantedItem(name, season, notes)
    );
  };

  const handleDeleteWanted = (item: WantedItem) => {
    Alert.alert(t("zone.delete_alert", { name: item.name }), undefined, [
      { text: t("map.cancel"), style: "cancel" },
      {
        text: t("zone.delete"),
        style: "destructive",
        onPress: () => {
          setWantedDialogItem(undefined);
          run(() => deleteWantedItem(item.id));
        },
      },
    ]);
  };

  const openItem = async (item: ShoppingItem) => {
    // The zone screen only knows the active location's zones. The overview
    // stays underneath, so going back lands where the user came from.
    if (item.location_id !== useAppStore.getState().activeLocationId) {
      await setActiveLocation(item.location_id, { keepOverviewMode: true });
    }
    router.push(`/zone/${item.zone_id}?highlightItemId=${item.id}`);
  };

  const sectionHeader = (title: string) => (
    <Text
      variant="labelLarge"
      style={[styles.sectionTitle, { color: palette.onSurfaceVariant }]}
    >
      {title}
    </Text>
  );

  const row = (
    id: string,
    name: string,
    description: string,
    onBuy: () => void,
    onDetails: () => void
  ) => (
    <View key={id} style={{ backgroundColor: palette.surface }}>
      <List.Item
        title={name}
        titleNumberOfLines={2}
        description={description}
        onPress={onBuy}
        accessibilityLabel={`${t("shop.mark_bought", { name })}. ${description}`}
        left={(props) => (
          <View style={props.style}>
            <Icon source="circle-outline" size={26} color={palette.shopping} />
          </View>
        )}
        right={() => (
          <IconButton
            icon="chevron-right"
            accessibilityLabel={t("shop.show_item", { name })}
            onPress={onDetails}
            style={styles.details}
          />
        )}
        style={styles.row}
      />
      <Divider />
    </View>
  );

  const isEmpty = !!data && data.items.length === 0 && data.wanted.length === 0;

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      {/* Room at the bottom so the "Undo" bar never hides the last row. */}
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}>
        {isEmpty && (
          <View style={styles.empty}>
            <Icon source="cart-check" size={56} color={palette.shopping} />
            <Text variant="bodyLarge" style={{ color: palette.onSurfaceVariant }}>
              {t("shop.empty")}
            </Text>
          </View>
        )}

        {blocks.map((block) => (
          <View key={block.id}>
            {sectionHeader(
              showLocationNames
                ? t("shop.section_rebuy_named", { name: block.name, count: block.items.length })
                : t("shop.section_rebuy", { count: block.items.length })
            )}
            {block.items.map((item) => {
              const reason = reasonOf(item);
              const text = reason && shopReasonText(reason, item.quantity);
              return row(
                item.id,
                item.name,
                text ? `${t(text.key, { count: text.count })} · ${item.zone_name}` : item.zone_name,
                () => setBuying(item),
                () => openItem(item)
              );
            })}
          </View>
        ))}

        {!!data && data.wanted.length > 0 && (
          <>
            {sectionHeader(t("kit.section_missing", { count: data.wanted.length }))}
            {data.wanted.map((item) => {
              const season = t(`season.${item.season}`);
              return row(
                item.id,
                item.name,
                item.notes ? `${season} · ${item.notes}` : season,
                () => setFulfilling(item),
                () => setWantedDialogItem(item)
              );
            })}
          </>
        )}

        {!!data && (
          <View style={[styles.add, { backgroundColor: palette.surface }]}>
            <List.Item
              title={t("kit.add_missing")}
              titleStyle={{ color: palette.kitVan, fontWeight: "500" }}
              onPress={() => setWantedDialogItem(null)}
              left={(props) => <List.Icon {...props} icon="plus" color={palette.kitVan} />}
            />
          </View>
        )}
      </ScrollView>

      <Snackbar
        visible={doneVisible}
        duration={UNDO_MS}
        onDismiss={() => setDoneVisible(false)}
        action={{
          label: t("nav.undo"),
          onPress: () => {
            if (done) run(done.undo);
          },
        }}
      >
        {done?.text ?? ""}
      </Snackbar>

      <BuyItemDialog
        item={buying}
        unchecked={!!buying && reasonOf(buying) === "unchecked"}
        onCancel={() => setBuying(null)}
        onConfirm={handleBuy}
      />
      <FulfillWantedDialog
        item={fulfilling}
        locationId={scopeLocationId}
        onCancel={() => setFulfilling(null)}
        onConfirm={handleFulfill}
      />
      <WantedItemDialog
        visible={wantedDialogItem !== undefined}
        item={wantedDialogItem ?? null}
        defaultSeason={seasonMode}
        onCancel={() => setWantedDialogItem(undefined)}
        onSave={handleSaveWanted}
        onDelete={handleDeleteWanted}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  sectionTitle: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 8 },
  row: { paddingRight: 4 },
  details: { margin: 0, alignSelf: "center" },
  add: { marginTop: 20 },
  empty: { alignItems: "center", gap: 16, paddingHorizontal: 32, paddingTop: 64, paddingBottom: 32 },
});
