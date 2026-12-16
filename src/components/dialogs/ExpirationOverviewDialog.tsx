import React, { useEffect, useMemo, useState } from "react";
import { View, StyleSheet, ScrollView } from "react-native";
import { Dialog, Portal, List, Text, Button, Icon, IconButton } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { useRouter } from "expo-router";
import { listItemsWithExpiration, clearItemExpiration, ItemWithExpiration } from "../../db/repository";
import { ExpirationStatus, getExpirationStatus } from "../../utils/expiration";
import { formatExpiration } from "../../utils/date";
import { expirationIconName, expirationIconColor } from "../expirationIcon";
import { useAppTheme } from "../../theme/useAppTheme";
import { useAppStore } from "../../store/useAppStore";

type Props = {
  visible: boolean;
  categories: ExpirationStatus[];
  title: string;
  onDismiss: () => void;
};

const CATEGORY_ORDER: ExpirationStatus[] = ["expired", "soon", "ok"];

export function ExpirationOverviewDialog({ visible, categories, title, onDismiss }: Props) {
  const { t, i18n } = useTranslation();
  const { palette } = useAppTheme();
  const router = useRouter();
  const [items, setItems] = useState<ItemWithExpiration[]>([]);

  useEffect(() => {
    if (visible) {
      listItemsWithExpiration().then(setItems);
    }
  }, [visible]);

  const handleAcknowledge = async (item: ItemWithExpiration) => {
    await clearItemExpiration(item.id);
    setItems((prev) => prev.filter((i) => i.id !== item.id));
  };

  const categoryLabel = (status: ExpirationStatus) => {
    if (status === "expired") return t("expiration.cat_expired");
    if (status === "soon") return t("expiration.cat_soon");
    return t("expiration.cat_ok");
  };

  const handleOpenItem = async (item: ItemWithExpiration) => {
    onDismiss();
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
    for (const item of items) {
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

  return (
    <Portal>
      <Dialog visible={visible} onDismiss={onDismiss} style={styles.dialog}>
        <Dialog.Title>{title}</Dialog.Title>
        <Dialog.ScrollArea style={styles.scrollArea}>
          <ScrollView>
            {locationBlocks.length === 0 ? (
              <Text style={[styles.empty, { color: palette.onSurfaceVariant }]}>
                {t("expiration.empty")}
              </Text>
            ) : (
              locationBlocks.map((block) => (
                <View key={block.id}>
                  {showLocationNames && (
                    <View style={[styles.locationHeader, { backgroundColor: palette.surfaceVariant }]}>
                      <Icon source={block.icon} size={22} color={palette.onSurface} />
                      <Text
                        variant="titleMedium"
                        style={[styles.locationName, { color: palette.onSurface }]}
                      >
                        {block.name}
                      </Text>
                    </View>
                  )}
                  {block.groups.map((group) => (
                    <View key={group.status}>
                      <Text
                        variant="labelLarge"
                        style={[
                          styles.categoryHeader,
                          { color: expirationIconColor(group.status, palette) },
                        ]}
                      >
                        {categoryLabel(group.status)}
                      </Text>
                      {group.items.map((item) => (
                        <List.Item
                          key={item.id}
                          style={styles.item}
                          title={item.name}
                          // 0 = no limit: a long name wraps instead of being cut.
                          titleNumberOfLines={0}
                          description={`${item.zone_name} • ${formatExpiration(
                            item.expiration_date as string,
                            i18n.language
                          )}`}
                          descriptionNumberOfLines={0}
                          left={(props) => (
                            <List.Icon
                              {...props}
                              icon={expirationIconName(group.status)}
                              color={expirationIconColor(group.status, palette)}
                            />
                          )}
                          right={(props) => (
                            <IconButton
                              {...props}
                              icon="check"
                              accessibilityLabel={t("expiration.acknowledge")}
                              onPress={() => handleAcknowledge(item)}
                            />
                          )}
                          onPress={() => handleOpenItem(item)}
                        />
                      ))}
                    </View>
                  ))}
                </View>
              ))
            )}
          </ScrollView>
        </Dialog.ScrollArea>
        <Dialog.Actions>
          <Button onPress={onDismiss}>{t("expiration.close")}</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

const styles = StyleSheet.create({
  // Wider than Paper's default (26 margin + 24 inner padding on each side),
  // which left too little room for the item names.
  dialog: { marginHorizontal: 12 },
  scrollArea: { maxHeight: 480, paddingHorizontal: 0 },
  locationHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  locationName: { flexShrink: 1, fontWeight: "700" },
  item: { paddingRight: 4 },
  categoryHeader: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, fontWeight: "700" },
  empty: { padding: 24, textAlign: "center" },
});
