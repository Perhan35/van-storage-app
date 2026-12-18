import React, { useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import type { TextInputInstance, TextStyle } from "react-native";
import { Icon, Text } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { useTextSelectionFix } from "../hooks/useTextSelectionFix";
import { useAppTheme } from "../theme/useAppTheme";
import { hexToRgba } from "../utils/color";

type Props = { value: string; onChange: (name: string) => void };

// The name other people see when lending, as a card like the other ones in
// Settings: the initial in its chip, the name in large. Pressing anywhere on it
// starts typing.
export function FirstNameCard({ value, onChange }: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const input = useRef<TextInputInstance>(null);
  const selection = useTextSelectionFix();
  const [focused, setFocused] = useState(false);
  const accent = palette.kitAction;
  // By character, not by code unit, or an emoji would be cut in half.
  const initial = [...value.trim()][0]?.toLocaleUpperCase();

  return (
    <Pressable
      accessible={false}
      onPress={() => input.current?.focus()}
      style={[
        styles.card,
        {
          backgroundColor: hexToRgba(accent, 0.1),
          borderColor: focused ? accent : hexToRgba(accent, 0.4),
        },
      ]}
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.chip, { backgroundColor: accent }]}
      >
        {initial ? (
          <Text maxFontSizeMultiplier={1.2} style={[styles.initial, { color: palette.onKitAction }]}>
            {initial}
          </Text>
        ) : (
          <Icon source="account" size={26} color={palette.onKitAction} />
        )}
      </View>
      <View style={styles.texts}>
        <Text variant="bodySmall" style={{ color: hexToRgba(palette.onSurface, 0.7) }}>
          {t("loan.first_name")}
        </Text>
        <TextInput
          ref={input}
          accessibilityLabel={t("loan.first_name")}
          accessibilityHint={t("loan.first_name_hint")}
          value={value}
          onChangeText={onChange}
          selection={selection.selection}
          onSelectionChange={selection.onSelectionChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={t("loan.first_name_example")}
          placeholderTextColor={hexToRgba(palette.onSurface, 0.6)}
          selectionColor={accent}
          autoCapitalize="words"
          autoCorrect={false}
          maxLength={30}
          returnKeyType="done"
          style={[
            styles.input,
            { color: palette.onSurface, fontWeight: value ? "600" : "400" },
            // The card's own border shows the focus.
            Platform.OS === "web" && ({ outlineStyle: "none" } as unknown as TextStyle),
          ]}
        />
      </View>
      {!focused && <Icon source="pencil" size={20} color={accent} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 16,
  },
  chip: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  initial: { fontSize: 20, lineHeight: 26, fontWeight: "700" },
  texts: { flex: 1 },
  input: { minHeight: 30, padding: 0, fontSize: 19 },
});
