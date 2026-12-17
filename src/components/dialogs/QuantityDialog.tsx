import React, { useRef } from "react";
import { StyleSheet } from "react-native";
import { Button, Dialog, Portal, Text } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { Item } from "../../db/database";
import { useAppTheme } from "../../theme/useAppTheme";
import { Stepper } from "../Stepper";

type Props = {
  item: Item | null;
  onChangeQuantity: (item: Item, quantity: number) => void;
  onToggleToBuy: (item: Item) => void;
  onDismiss: () => void;
};

// Opened from an item's "×4". Every tap is saved right away: there is nothing
// to confirm, only to close.
export function QuantityDialog({ item: openItem, onChangeQuantity, onToggleToBuy, onDismiss }: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  // The last item stays on show while the dialog fades out, instead of the
  // dialog emptying first.
  const lastItem = useRef<Item | null>(null);
  if (openItem) lastItem.current = openItem;
  const item = openItem ?? lastItem.current;
  const min = item?.min_quantity ?? null;
  const isLow = !!item && min !== null && item.quantity <= min;

  return (
    <Portal>
      <Dialog visible={!!openItem} onDismiss={onDismiss}>
        <Dialog.Title>{item?.name ?? ""}</Dialog.Title>
        <Dialog.Content style={styles.content}>
          {!!item && (
            <>
              <Stepper
                size="large"
                value={item.quantity}
                onChange={(quantity) => onChangeQuantity(item, quantity)}
                accessibilityLabel={t("zone.quantity")}
              />
              {min !== null && (
                <Text
                  variant="bodyMedium"
                  style={[
                    styles.hint,
                    { color: isLow ? palette.shopping : palette.onSurfaceVariant },
                  ]}
                >
                  {isLow ? t("zone.low_now") : t("zone.low_hint", { count: min })}
                </Text>
              )}
              <Button
                mode={item.to_buy ? "contained" : "outlined"}
                icon="cart-outline"
                buttonColor={item.to_buy ? palette.shopping : undefined}
                textColor={item.to_buy ? palette.onShopping : palette.shopping}
                accessibilityState={{ selected: !!item.to_buy }}
                onPress={() => onToggleToBuy(item)}
              >
                {item.to_buy ? t("shop.reason_manual") : t("zone.to_buy")}
              </Button>
            </>
          )}
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onDismiss}>{t("expiration.close")}</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

const styles = StyleSheet.create({
  content: { gap: 20 },
  hint: { textAlign: "center" },
});
