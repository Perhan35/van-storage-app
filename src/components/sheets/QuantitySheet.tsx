import React, { useRef } from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import { Icon } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { Item } from "../../db/database";
import { useAppTheme } from "../../theme/useAppTheme";
import { Stepper } from "../Stepper";
import { AppSheet } from "./base/AppSheet";

type Props = {
  // Null when the sheet is closed.
  item: Item | null;
  onChangeQuantity: (item: Item, quantity: number) => void;
  onToggleToBuy: (item: Item) => void;
  onClose: () => void;
};

// Opened from an item's "×4". Every tap is saved right away: there is nothing
// to confirm, only to close.
export function QuantitySheet({ item: openItem, onChangeQuantity, onToggleToBuy, onClose }: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  // Stays on show while the sheet slides out, even if the item is gone.
  const lastItem = useRef<Item | null>(null);
  if (openItem) lastItem.current = openItem;
  const item = openItem ?? lastItem.current;
  const min = item?.min_quantity ?? null;
  const isLow = !!item && min !== null && item.quantity <= min;

  return (
    <AppSheet open={!!openItem} onClose={onClose} title={item?.name ?? ""} leave="close">
      {!!item && (
        <Stepper
          size="large"
          value={item.quantity}
          onChange={(quantity) => onChangeQuantity(item, quantity)}
          accessibilityLabel={t("zone.quantity")}
        />
      )}
      {min !== null && (
        <Text style={[styles.hint, { color: isLow ? palette.shopping : palette.sheetMuted }]}>
          {isLow ? t("zone.low_now") : t("zone.low_hint", { count: min })}
        </Text>
      )}
      {!!item && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: !!item.to_buy }}
          onPress={() => onToggleToBuy(item)}
          style={({ pressed }) => [
            styles.button,
            {
              backgroundColor: item.to_buy ? palette.shopping : palette.sheetCard,
              opacity: pressed ? 0.75 : 1,
            },
          ]}
        >
          <Icon
            source="cart-outline"
            size={22}
            color={item.to_buy ? palette.onShopping : palette.shopping}
          />
          <Text
            style={[styles.buttonText, { color: item.to_buy ? palette.onShopping : palette.shopping }]}
          >
            {item.to_buy ? t("shop.reason_manual") : t("zone.to_buy")}
          </Text>
        </Pressable>
      )}
    </AppSheet>
  );
}

const styles = StyleSheet.create({
  hint: { textAlign: "center", fontSize: 16, lineHeight: 22 },
  button: {
    minHeight: 52,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  buttonText: { fontSize: 17, fontWeight: "600" },
});
