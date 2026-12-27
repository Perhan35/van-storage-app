import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, ScrollView, StyleSheet, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { Divider, Icon, IconButton, List, Text } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { borrowedLoanOf, useAppStore } from "../src/store/useAppStore";
import { getShoppingData, ShoppingData, ShoppingItem } from "../src/db/repository";
import { WantedItem } from "../src/db/database";
import { useAppTheme } from "../src/theme/useAppTheme";
import { shopReason, shopReasonText } from "../src/utils/shopping";
import { BuyItemSheet } from "../src/components/sheets/BuyItemSheet";
import { FulfillWantedSheet } from "../src/components/sheets/FulfillWantedSheet";
import { WantedFormValues, WantedItemSheet } from "../src/components/sheets/WantedItemSheet";
import { BigButton } from "../src/components/sheets/base/SheetUI";
import { showToast } from "../src/components/sheets/base/overlayStore";
import { showDeleted } from "../src/utils/itemDeletion";
import { groupByFirstTag } from "../src/utils/tags";
import { TagDisc } from "../src/components/TagDisc";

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
  const loans = useAppStore((s) => s.loans);
  const leftHanded = useAppStore((s) => s.leftHanded);
  const seasonMode = useAppStore((s) => s.seasonMode);
  const itemTags = useAppStore((s) => s.itemTags);
  // Frozen at mount, like the season kit: opened from a location, the list
  // covers that location only; opened from the overview or from the shortcut on
  // the app's icon (`all`), every location.
  const { all } = useLocalSearchParams<{ all?: string }>();
  const [scopeLocationId] = useState(() => {
    const { overviewMode, activeLocationId } = useAppStore.getState();
    return overviewMode || all ? null : activeLocationId;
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
  const [wantedSheetItem, setWantedSheetItem] = useState<WantedItem | null | undefined>(undefined);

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
    return [...byLocation.entries()].map(([id, block]) => ({
      id,
      ...block,
      // By type, the way a shop is laid out.
      groups: groupByFirstTag(block.items, itemTags),
    }));
  }, [data, itemTags]);
  const showLocationNames = scopeLocationId === null && locations.length > 1;

  // "Van, prêté par Perhan": the lender's van isn't one of the user's own.
  const blockName = (block: { id: string; name: string }) => {
    const loan = borrowedLoanOf(loans, block.id);
    return loan ? t("loan.place_lent_by", { place: block.name, name: loan.person }) : block.name;
  };

  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      console.warn("Shopping list action failed", e);
      Alert.alert(t("settings.error"), t("kit.save_error"));
    }
    await load();
  };

  // What was bought, with "Annuler": long enough to notice a wrong tap in a
  // shop aisle.
  const announce = (name: string, total: number, undo: () => Promise<void>) =>
    showToast(t("shop.done", { name, total }), () => run(undo));

  const handleBuy = async (item: ShoppingItem, bought: number, keepOld: boolean) => {
    const undo = await purchaseItem(item.id, bought, keepOld, reasonOf(item) === "unchecked");
    await load();
    return () => announce(item.name, (keepOld ? item.quantity : 0) + bought, undo);
  };

  const handleFulfill = async (
    item: WantedItem,
    zoneId: string,
    outOfVan: boolean,
    quantity: number
  ) => {
    const undo = await fulfillWantedItem(item, zoneId, outOfVan, quantity);
    await load();
    return () => announce(item.name, quantity, undo);
  };

  const handleSaveWanted = async (
    editing: WantedItem | null,
    { name, season, notes }: WantedFormValues
  ) => {
    if (editing) await updateWantedItem(editing.id, name, season, notes);
    else await addWantedItem(name, season, notes);
    await load();
  };

  const handleDeleteWanted = (item: WantedItem) =>
    run(async () => {
      const undo = await deleteWantedItem(item.id);
      showDeleted(item.name, undo, load);
    });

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
  ) => {
    const details = (
      <IconButton
        icon="chevron-right"
        accessibilityLabel={t("shop.show_item", { name })}
        onPress={onDetails}
        style={styles.details}
      />
    );
    return (
      <View key={id} style={{ backgroundColor: palette.surface }}>
        <List.Item
          title={name}
          titleNumberOfLines={2}
          description={description}
          onPress={onBuy}
          accessibilityLabel={`${t("shop.mark_bought", { name })}. ${description}`}
          left={(props) => (
            <>
              {leftHanded && details}
              <View style={[props.style, leftHanded && styles.afterButton]}>
                <Icon source="circle-outline" size={26} color={palette.shopping} />
              </View>
            </>
          )}
          right={leftHanded ? undefined : () => details}
          style={leftHanded ? undefined : styles.row}
        />
        <Divider />
      </View>
    );
  };

  const isEmpty = !!data && data.items.length === 0 && data.wanted.length === 0;

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      {/* Room at the bottom so the "Undo" bar never hides the last row. */}
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}>
        {!!data && (
          <View style={styles.putAway}>
            <BigButton
              label={t("groceries.title")}
              onPress={() =>
                router.push(`/scan?groceries=1${scopeLocationId ? `&location=${scopeLocationId}` : ""}`)
              }
            />
          </View>
        )}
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
                ? t("shop.section_rebuy_named", { name: blockName(block), count: block.items.length })
                : t("shop.section_rebuy", { count: block.items.length })
            )}
            {block.groups.map(({ tag, items }) => (
              <View key={tag?.id ?? "none"}>
                {/* Nothing tagged: one plain list, as before tags. */}
                {(tag || block.groups.length > 1) && (
                  <View style={styles.tagTitle}>
                    {tag && <TagDisc tag={tag} size={24} />}
                    <Text variant="labelLarge" style={{ color: palette.onSurfaceVariant }}>
                      {`${tag ? tag.name : t("tags.none")} (${items.length})`}
                    </Text>
                  </View>
                )}
                {items.map((item) => {
                  const reason = reasonOf(item);
                  const text = reason && shopReasonText(reason, item.quantity);
                  return row(
                    item.id,
                    item.name,
                    text
                      ? `${t(text.key, { count: text.count })} · ${item.zone_name}`
                      : item.zone_name,
                    () => setBuying(item),
                    () => openItem(item)
                  );
                })}
              </View>
            ))}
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
                () => setWantedSheetItem(item)
              );
            })}
          </>
        )}

        {!!data && (
          <View style={[styles.add, { backgroundColor: palette.surface }]}>
            <List.Item
              title={t("kit.add_missing")}
              titleStyle={{ color: palette.kitVan, fontWeight: "500" }}
              onPress={() => setWantedSheetItem(null)}
              left={(props) => <List.Icon {...props} icon="plus" color={palette.kitVan} />}
            />
          </View>
        )}
      </ScrollView>

      <BuyItemSheet
        item={buying}
        unchecked={!!buying && reasonOf(buying) === "unchecked"}
        onClose={() => setBuying(null)}
        onConfirm={handleBuy}
      />
      <FulfillWantedSheet
        item={fulfilling}
        locationId={scopeLocationId}
        onClose={() => setFulfilling(null)}
        onConfirm={handleFulfill}
      />
      <WantedItemSheet
        open={wantedSheetItem !== undefined}
        item={wantedSheetItem ?? null}
        defaultSeason={seasonMode}
        onClose={() => setWantedSheetItem(undefined)}
        onSave={handleSaveWanted}
        onDelete={handleDeleteWanted}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  sectionTitle: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 8 },
  tagTitle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
  },
  row: { paddingRight: 4 },
  details: { margin: 0, alignSelf: "center" },
  // The button in front of it already keeps it off the edge.
  afterButton: { marginLeft: 4 },
  add: { marginTop: 20 },
  putAway: { padding: 16, paddingBottom: 0 },
  empty: { alignItems: "center", gap: 16, paddingHorizontal: 32, paddingTop: 64, paddingBottom: 32 },
});
