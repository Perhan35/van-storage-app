import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Icon, Text } from "react-native-paper";
import { useAppTheme } from "../theme/useAppTheme";
import { hexToRgba } from "../utils/color";

export type ShortcutTile = {
  key: string;
  icon: string;
  color: string;
  // null while the count is still loading.
  count: number | null;
  label: string;
};

type Props = {
  icon: string;
  // Tints the card, fills the icon's chip and colors the chevron.
  accent: string;
  title: string;
  subtitle: string;
  // Left out when there is nothing to count; the subtitle says so instead.
  tiles?: ShortcutTile[];
  onPress: () => void;
};

// A Settings button that opens a list, showing what's in it before it's opened.
// The tiles are part of the one button, not buttons themselves.
export function SettingsShortcutCard({ icon, accent, title, subtitle, tiles, onPress }: Props) {
  const { palette } = useAppTheme();
  const counts = (tiles ?? [])
    .filter((tile) => tile.count !== null)
    .map((tile) => `${tile.count} ${tile.label}`);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle, ...counts].join(". ")}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: hexToRgba(accent, pressed ? 0.22 : 0.1),
          borderColor: hexToRgba(accent, 0.4),
        },
      ]}
    >
      <View style={styles.header}>
        <View style={[styles.chip, { backgroundColor: accent }]}>
          <Icon source={icon} size={26} color={palette.surface} />
        </View>
        <View style={styles.texts}>
          <Text variant="titleMedium" style={styles.title}>
            {title}
          </Text>
          <Text variant="bodySmall" style={{ color: hexToRgba(palette.onSurface, 0.7) }}>
            {subtitle}
          </Text>
        </View>
        <Icon source="chevron-right" size={24} color={accent} />
      </View>
      {tiles && (
        <View style={styles.tiles}>
          {tiles.map((tile) => (
            <View key={tile.key} style={[styles.tile, { backgroundColor: palette.surface }]}>
              <View style={styles.tileTop}>
                <Icon
                  source={tile.icon}
                  size={20}
                  // A red "0 expired" would look like a problem.
                  color={tile.count ? tile.color : palette.onSurfaceVariant}
                />
                <Text variant="titleLarge" style={styles.tileCount}>
                  {tile.count ?? "–"}
                </Text>
              </View>
              <Text variant="bodySmall">{tile.label}</Text>
            </View>
          ))}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 12, gap: 12 },
  header: { flexDirection: "row", alignItems: "center", gap: 12 },
  chip: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  texts: { flex: 1 },
  title: { fontWeight: "600" },
  tiles: { flexDirection: "row", gap: 8 },
  tile: { flex: 1, borderRadius: 12, padding: 10, gap: 2 },
  tileTop: { flexDirection: "row", alignItems: "center", gap: 6 },
  tileCount: { fontWeight: "700" },
});
