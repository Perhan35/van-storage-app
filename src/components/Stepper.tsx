import React, { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Icon } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { useAppTheme } from "../theme/useAppTheme";
import { MAX_QUANTITY } from "../utils/shopping";

type Props = {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  // "large" is for a sheet whose whole point is this number.
  size?: "small" | "large";
  accessibilityLabel: string;
  // What − and + do, read out. "One less" / "one more" by default.
  lessLabel?: string;
  moreLabel?: string;
};

// − number +. The number can be typed too: going to 50 one tap at a time is
// no way to count screws.
export function Stepper({
  value,
  onChange,
  min = 0,
  max = MAX_QUANTITY,
  size = "small",
  accessibilityLabel,
  lessLabel,
  moreLabel,
}: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  // What is being typed, null when the field isn't focused: it can be empty
  // for a moment, which is not a value to pass on.
  const [draft, setDraft] = useState<string | null>(null);
  const large = size === "large";

  const step = (delta: number) => {
    setDraft(null);
    onChange(Math.min(max, Math.max(min, value + delta)));
  };

  const handleText = (text: string) => {
    const digits = text.replace(/\D/g, "");
    setDraft(digits);
    if (digits) onChange(Math.min(max, Math.max(min, parseInt(digits, 10))));
  };

  const button = (icon: "minus" | "plus", delta: number, disabled: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        delta < 0 ? lessLabel ?? t("zone.quantity_less") : moreLabel ?? t("zone.quantity_more")
      }
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => step(delta)}
      style={({ pressed }) => [
        styles.button,
        large && [styles.buttonLarge, { backgroundColor: palette.sheetCard }],
        { opacity: disabled ? 0.35 : pressed ? 0.5 : 1 },
      ]}
    >
      <Icon source={icon} size={large ? 32 : 24} color={palette.kitAction} />
    </Pressable>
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
        maxLength={String(max).length}
        selectTextOnFocus
        accessibilityLabel={accessibilityLabel}
        style={[styles.input, large && styles.inputLarge, { color: palette.onSurface }]}
      />
      {button("plus", 1, value >= max)}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  rowLarge: { justifyContent: "center", gap: 12 },
  button: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  buttonLarge: { width: 64, height: 64, borderRadius: 32 },
  input: {
    // Fixed: a browser's own default input width would push the + out.
    width: 48,
    minHeight: 44,
    padding: 0,
    textAlign: "center",
    fontSize: 18,
    fontWeight: "600",
  },
  inputLarge: { width: 120, minHeight: 64, fontSize: 48, fontWeight: "700" },
});
