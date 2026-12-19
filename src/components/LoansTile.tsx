import React from "react";
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from "react-native";
import { Icon, Text } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../store/useAppStore";
import { useAppTheme } from "../theme/useAppTheme";
import { hexToRgba } from "../utils/color";
import { LoanPill, LOANS_ICON, TO_REVIEW_ICON } from "./loans/LoanUI";
import { openLoanSheet } from "./loans/loanSheetStore";
import { loanCounts } from "./loans/loanCounts";

// Next to "New location": lending, receiving, and what is lent at the moment.
export function LoansTile({ style }: { style: StyleProp<ViewStyle> }) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const loans = useAppStore((s) => s.loans);
  const { lent, borrowed, toReview } = loanCounts(loans);
  const counts = [
    lent > 0 ? t("loan.count_lent", { count: lent }) : "",
    borrowed > 0 ? t("loan.count_borrowed", { count: borrowed }) : "",
  ].filter(Boolean);
  const title = t("loan.settings_title");
  const subtitle = counts.length > 0 ? counts.join(", ") : toReview > 0 ? "" : t("loan.tile_hint");
  const review = toReview > 0 ? t("loan.to_review", { count: toReview }) : "";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle, review].filter(Boolean).join(", ")}
      onPress={() => openLoanSheet({ kind: "loans" })}
      style={[
        style,
        {
          backgroundColor: hexToRgba(palette.kitAction, 0.1),
          borderColor: hexToRgba(palette.kitAction, 0.4),
        },
      ]}
    >
      <View style={[styles.chip, { backgroundColor: palette.kitAction }]}>
        <Icon source={LOANS_ICON} size={28} color={palette.onKitAction} />
      </View>
      <Text variant="bodyLarge" style={[styles.title, { color: palette.onSurface }]}>
        {title}
      </Text>
      {!!subtitle && (
        <Text
          variant="bodyMedium"
          numberOfLines={2}
          style={[styles.subtitle, { color: hexToRgba(palette.onSurface, 0.7) }]}
        >
          {subtitle}
        </Text>
      )}
      {!!review && <LoanPill urgent icon={TO_REVIEW_ICON} label={review} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
  },
  title: { fontWeight: "600" },
  subtitle: { textAlign: "center" },
});
