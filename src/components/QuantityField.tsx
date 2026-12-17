import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Switch, Text } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { useAppTheme } from "../theme/useAppTheme";
import { Stepper } from "./Stepper";

type Props = {
  quantity: number;
  minQuantity: number | null;
  onChangeQuantity: (quantity: number) => void;
  onChangeMinQuantity: (minQuantity: number | null) => void;
};

// How many there are, and (off by default, so the form stays short) how few
// is few enough to put the item on the shopping list.
export function QuantityField({
  quantity,
  minQuantity,
  onChangeQuantity,
  onChangeMinQuantity,
}: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const tracked = minQuantity !== null;
  const toggle = () => onChangeMinQuantity(tracked ? null : 1);

  return (
    <View style={[styles.container, { borderColor: palette.divider }]}>
      <View style={styles.row}>
        <Text variant="bodyLarge" style={styles.label}>
          {t("zone.quantity")}
        </Text>
        <Stepper
          value={quantity}
          onChange={onChangeQuantity}
          accessibilityLabel={t("zone.quantity")}
        />
      </View>
      <Pressable
        onPress={toggle}
        accessibilityRole="switch"
        accessibilityState={{ checked: tracked }}
        style={[styles.row, styles.switchRow]}
      >
        <Text variant="bodyMedium" style={styles.label}>
          {t("zone.low_switch")}
        </Text>
        <Switch value={tracked} onValueChange={toggle} />
      </Pressable>
      {minQuantity !== null && (
        <View style={styles.row}>
          <Text variant="bodyMedium" style={styles.label}>
            {t("zone.low_at")}
          </Text>
          <Stepper
            value={minQuantity}
            onChange={onChangeMinQuantity}
            accessibilityLabel={t("zone.low_at")}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { borderWidth: 1, borderRadius: 12, paddingLeft: 12, paddingVertical: 4, marginBottom: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48 },
  switchRow: { paddingRight: 12 },
  label: { flex: 1 },
});
