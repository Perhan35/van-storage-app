import React from "react";
import { StyleSheet, View } from "react-native";
import { Icon } from "react-native-paper";
import { Season } from "../db/database";
import { seasonIconName } from "./seasonIcon";
import { useAppTheme } from "../theme/useAppTheme";

// Soft tint behind a dark glyph, so the season reads from the frame as well as
// the icon: summer is a round gold badge, winter a rounded blue square. Sun and
// snowflake alone looked too alike at row size.
const TINTS = {
  light: {
    summer: { bg: "#FDEBC8", fg: "#9A5B00" },
    winter: { bg: "#D9E8F8", fg: "#245C9A" },
  },
  dark: {
    summer: { bg: "#4A3410", fg: "#F5C26B" },
    winter: { bg: "#1F3550", fg: "#8FBCEB" },
  },
} as const;

export function SeasonBadge({ season, size = 22 }: { season: Season; size?: number }) {
  const { isDark } = useAppTheme();
  const icon = seasonIconName(season);
  if (!icon || (season !== "summer" && season !== "winter")) return null;
  const tint = TINTS[isDark ? "dark" : "light"][season];
  return (
    <View
      style={[
        styles.badge,
        {
          width: size,
          height: size,
          borderRadius: season === "summer" ? size / 2 : size * 0.28,
          backgroundColor: tint.bg,
        },
      ]}
    >
      <Icon source={icon} size={Math.round(size * 0.66)} color={tint.fg} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignItems: "center", justifyContent: "center" },
});
