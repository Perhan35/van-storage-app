import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import { Button, Dialog, Portal, Switch, Text } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { ShoppingItem } from "../../db/repository";
import { useAppTheme } from "../../theme/useAppTheme";
import { Stepper } from "../Stepper";

type Props = {
  item: ShoppingItem | null;
  // The item is listed because it isn't checked: the user has none, whatever
  // its quantity says, so what is bought replaces it.
  unchecked: boolean;
  onCancel: () => void;
  onConfirm: (item: ShoppingItem, bought: number, keepOld: boolean) => void;
};

export function BuyItemDialog({ item: openItem, unchecked: openUnchecked, onCancel, onConfirm }: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  // What was last open stays on show while the dialog fades out.
  const last = useRef<{ item: ShoppingItem | null; unchecked: boolean }>({
    item: null,
    unchecked: false,
  });
  if (openItem) last.current = { item: openItem, unchecked: openUnchecked };
  const { item, unchecked } = last.current;
  const [bought, setBought] = useState(1);
  const [oldEmpty, setOldEmpty] = useState(false);

  useEffect(() => {
    if (!openItem) return;
    setBought(1);
    setOldEmpty(false);
  }, [openItem]);

  const asksAboutOld = !unchecked && !!item && item.quantity > 0;
  const left = asksAboutOld && !oldEmpty ? item.quantity : 0;

  return (
    <Portal>
      <Dialog visible={!!openItem} onDismiss={onCancel}>
        <Dialog.Title>{t("shop.bought_title")}</Dialog.Title>
        <Dialog.Content style={styles.content}>
          <Text variant="bodyLarge" style={{ color: palette.onSurfaceVariant }}>
            {item?.name ?? ""}
          </Text>
          <Stepper
            size="large"
            min={1}
            value={bought}
            onChange={setBought}
            accessibilityLabel={t("shop.bought_title")}
          />
          {asksAboutOld && (
            <Pressable
              onPress={() => setOldEmpty((v) => !v)}
              accessibilityRole="switch"
              accessibilityState={{ checked: oldEmpty }}
              style={styles.switchRow}
            >
              <Text variant="bodyLarge" style={styles.switchText}>
                {t("shop.old_empty")}
              </Text>
              <Switch value={oldEmpty} onValueChange={setOldEmpty} />
            </Pressable>
          )}
          <Text
            variant="bodyMedium"
            style={[styles.result, { backgroundColor: palette.surfaceVariant }]}
          >
            {left > 0
              ? t("shop.result_add", { left, total: left + bought })
              : t("shop.result", { total: bought })}
          </Text>
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onCancel}>{t("map.cancel")}</Button>
          <Button mode="contained" onPress={() => openItem && onConfirm(openItem, bought, left > 0)}>
            {t("kit.fulfill_confirm")}
          </Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

const styles = StyleSheet.create({
  content: { gap: 16 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 16, minHeight: 48 },
  switchText: { flex: 1 },
  result: { borderRadius: 12, overflow: "hidden", paddingHorizontal: 14, paddingVertical: 12 },
});
