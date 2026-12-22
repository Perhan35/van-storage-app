import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../store/useAppStore";
import { parentPath, SearchResultItem } from "../../db/repository";
import { useAppTheme } from "../../theme/useAppTheme";
import { formatExpiration } from "../../utils/date";
import { getExpirationStatus } from "../../utils/expiration";
import { isPartlyOut, outCountOf } from "../../utils/outOfVan";
import { expirationIconColor } from "../expirationIcon";
import { Card, StackedRow } from "../sheets/base/SheetUI";

// Where an item is: "Van • Cuisine › Bac". The location only when there are
// several.
export function placeOfItem(item: SearchResultItem, withLocation: boolean): string {
  const place = [item.zone_name, ...parentPath(item)].join(" › ");
  return withLocation ? `${item.location_name} • ${place}` : place;
}

type Props = {
  item: SearchResultItem;
  onOpen: () => void;
  onAddOne: () => void;
  onMove: () => void;
};

// An item found by its barcode: where it is, and what can be done with it.
export function ScannedItemCard({ item, onOpen, onAddOne, onMove }: Props) {
  const { t, i18n } = useTranslation();
  const { palette } = useAppTheme();
  const several = useAppStore((s) => s.locations.length > 1);
  const actions = [
    { key: "open", icon: "map-marker", label: t("scan.open"), onPress: onOpen },
    { key: "add", icon: "plus", label: t("scan.add_one"), onPress: onAddOne },
    item.out_of_van
      ? { key: "move", icon: item.location_icon, label: t("zone.put_back"), onPress: onMove }
      : { key: "move", icon: "export", label: t("zone.take_out"), onPress: onMove },
  ];
  return (
    <Card>
      <StackedRow key="item">
        <View style={styles.text}>
          <Text style={[styles.name, { color: palette.onSurface }]}>{item.name}</Text>
          <Text style={[styles.line, { color: palette.onSurface }]}>
            📍 {placeOfItem(item, several)}
          </Text>
          <Text style={[styles.line, { color: palette.sheetMuted }]}>
            {t("zone.quantity")} : {item.quantity}
          </Text>
          {!!item.out_of_van && (
            <Text style={[styles.line, { color: palette.sheetDanger }]}>
              {isPartlyOut(item)
                ? t("out.some_out", { count: outCountOf(item), total: item.quantity })
                : t("search.out_of_van")}
            </Text>
          )}
          {!!item.expiration_date && (
            <Text
              style={[
                styles.line,
                {
                  color: expirationIconColor(
                    getExpirationStatus(item.expiration_date, item.reminder_days),
                    palette
                  ),
                },
              ]}
            >
              {t("zone.expires_on", { date: formatExpiration(item.expiration_date, i18n.language) })}
            </Text>
          )}
        </View>
        <View style={styles.actions}>
          {actions.map((action) => (
            <Pressable
              key={action.key}
              accessibilityRole="button"
              accessibilityLabel={`${action.label}, ${item.name}`}
              onPress={action.onPress}
              style={({ pressed }) => [
                styles.action,
                { backgroundColor: palette.sheetSoft, opacity: pressed ? 0.5 : 1 },
              ]}
            >
              <Icon source={action.icon} size={26} color={palette.kitAction} />
              <Text style={[styles.actionText, { color: palette.kitAction }]}>{action.label}</Text>
            </Pressable>
          ))}
        </View>
      </StackedRow>
    </Card>
  );
}

const styles = StyleSheet.create({
  text: { gap: 4 },
  name: { fontSize: 21, lineHeight: 27, fontWeight: "700" },
  line: { fontSize: 16, lineHeight: 22 },
  actions: { flexDirection: "row", gap: 8, marginTop: 4 },
  action: {
    flex: 1,
    minHeight: 72,
    borderRadius: 14,
    paddingHorizontal: 6,
    paddingVertical: 10,
    gap: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  actionText: { fontSize: 14, lineHeight: 18, fontWeight: "600", textAlign: "center" },
});
