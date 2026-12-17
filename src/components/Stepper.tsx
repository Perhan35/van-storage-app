import React, { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { IconButton } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { useAppTheme } from "../theme/useAppTheme";
import { MAX_QUANTITY } from "../utils/shopping";

type Props = {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  // "large" is for a dialog whose whole point is this number.
  size?: "small" | "large";
  accessibilityLabel: string;
};

// − number +. The number can be typed too: going to 50 one tap at a time is
// no way to count screws.
export function Stepper({ value, onChange, min = 0, size = "small", accessibilityLabel }: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  // What is being typed, null when the field isn't focused: it can be empty
  // for a moment, which is not a value to pass on.
  const [draft, setDraft] = useState<string | null>(null);
  const large = size === "large";

  const step = (delta: number) => {
    setDraft(null);
    onChange(Math.min(MAX_QUANTITY, Math.max(min, value + delta)));
  };

  const handleText = (text: string) => {
    const digits = text.replace(/\D/g, "");
    setDraft(digits);
    if (digits) onChange(Math.min(MAX_QUANTITY, Math.max(min, parseInt(digits, 10))));
  };

  const button = (icon: "minus" | "plus", delta: number, disabled: boolean) => (
    <IconButton
      icon={icon}
      mode={large ? "contained-tonal" : undefined}
      size={large ? 32 : 24}
      disabled={disabled}
      containerColor={large ? palette.surfaceVariant : undefined}
      iconColor={large ? palette.onSurface : palette.kitAction}
      accessibilityLabel={t(delta < 0 ? "zone.quantity_less" : "zone.quantity_more")}
      onPress={() => step(delta)}
      style={styles.button}
    />
  );

  return (
    <View style={[styles.row, large && styles.rowLarge]}>
      {button("minus", -1, value <= min)}
      <TextInput
        value={draft ?? String(value)}
        onChangeText={handleText}
        onFocus={() => setDraft(String(value))}
        onBlur={() => setDraft(null)}
        keyboardType="number-pad"
        maxLength={4}
        selectTextOnFocus
        accessibilityLabel={accessibilityLabel}
        style={[
          styles.input,
          large && styles.inputLarge,
          { color: palette.onSurface, borderBottomColor: palette.divider },
        ]}
      />
      {button("plus", 1, value >= MAX_QUANTITY)}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  rowLarge: { justifyContent: "center", gap: 12 },
  button: { margin: 0 },
  input: {
    // Fixed: a browser's own default input width would push the + out.
    width: 48,
    paddingVertical: 4,
    paddingHorizontal: 2,
    textAlign: "center",
    fontSize: 18,
    fontWeight: "700",
    borderBottomWidth: 1,
  },
  inputLarge: { width: 120, fontSize: 44 },
});
