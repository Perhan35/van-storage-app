import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Icon } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { useAppTheme } from "../theme/useAppTheme";
import { HeaderBubble } from "./HeaderBubble";
import { addEntryLook, AddMenuEntry } from "./AddFab";
import type { AddMenuLayout, PinnableHeaderIcon } from "../store/useAppStore";
import { getReadableTextColor, hexToRgba } from "../utils/color";

// Miniatures shown under the Appearance switches in Settings: both settings
// act on other screens, so without these nothing visibly changes when they are
// toggled. They are pictures, not controls — hidden from screen readers (the
// hint text above each one says the same thing), and with font scaling off so
// they keep their proportions.

const SAMPLE_ZONE_COLOR = "#26A69A";

function PreviewFrame({ children, short }: { children: React.ReactNode; short?: boolean }) {
  const { palette } = useAppTheme();
  return (
    <View
      style={[styles.frame, short && styles.frameShort, { backgroundColor: palette.surfaceVariant }]}
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
    >
      {children}
    </View>
  );
}

// Mirrors the popup mode of ContextMenu.
export function MenuHeaderPreview({ showHeader }: { showHeader: boolean }) {
  const { palette } = useAppTheme();
  const { t } = useTranslation();
  const rows = [
    { icon: "pencil-outline", label: t("zone.edit"), chip: palette.primary, text: palette.onSurface },
    { icon: "delete-outline", label: t("zone.delete"), chip: palette.danger, text: palette.danger },
  ];
  return (
    <PreviewFrame>
      <View
        style={[
          styles.card,
          styles.menu,
          { backgroundColor: palette.surface, borderColor: hexToRgba(palette.onSurface, 0.08) },
        ]}
      >
        {showHeader && (
          <View style={[styles.menuHeader, { borderBottomColor: palette.divider }]}>
            <View style={[styles.chip, { backgroundColor: hexToRgba(palette.primary, 0.16) }]}>
              <Icon source="package-variant" size={14} color={palette.primary} />
            </View>
            <View style={styles.shrink}>
              <Text
                allowFontScaling={false}
                numberOfLines={1}
                style={[styles.title, { color: palette.onSurface }]}
              >
                {t("settings.preview_item_1")}
              </Text>
              <Text
                allowFontScaling={false}
                numberOfLines={1}
                style={[styles.subtitle, { color: palette.onSurfaceVariant }]}
              >
                {t("zone.item_kind_label")}
              </Text>
            </View>
          </View>
        )}
        {rows.map((row) => (
          <View key={row.icon} style={styles.menuRow}>
            <View style={[styles.chip, { backgroundColor: hexToRgba(row.chip, 0.12) }]}>
              <Icon source={row.icon} size={14} color={row.chip} />
            </View>
            <Text
              allowFontScaling={false}
              numberOfLines={1}
              style={[styles.label, styles.shrink, { color: row.text }]}
            >
              {row.label}
            </Text>
          </View>
        ))}
      </View>
    </PreviewFrame>
  );
}

// Mirrors the zone screen: the top bar always has the zone's color, only the
// background behind the list depends on the setting.
export function ZoneColorPreview({ fullScreen }: { fullScreen: boolean }) {
  const { palette } = useAppTheme();
  const { t } = useTranslation();
  return (
    <PreviewFrame>
      <View
        style={[
          styles.card,
          { backgroundColor: palette.background, borderColor: hexToRgba(palette.onSurface, 0.08) },
        ]}
      >
        <View style={[styles.zoneBar, { backgroundColor: SAMPLE_ZONE_COLOR }]}>
          <Text
            allowFontScaling={false}
            numberOfLines={1}
            style={[styles.title, { color: getReadableTextColor(SAMPLE_ZONE_COLOR) }]}
          >
            {t("settings.preview_zone")}
          </Text>
        </View>
        <View
          style={[
            styles.zoneBody,
            // Same tint as the zone screen's own background.
            { backgroundColor: fullScreen ? SAMPLE_ZONE_COLOR + "26" : palette.surface },
          ]}
        >
          {[t("settings.preview_item_1"), t("settings.preview_item_2")].map((name) => (
            <View key={name} style={styles.zoneRow}>
              <Text
                allowFontScaling={false}
                numberOfLines={1}
                style={[styles.label, styles.shrink, { color: palette.onSurface }]}
              >
                {name}
              </Text>
              <Icon source="dots-vertical" size={16} color={palette.onSurfaceVariant} />
            </View>
          ))}
        </View>
      </View>
    </PreviewFrame>
  );
}

// The bottom of a phone, with the "+" on the side of the thumb.
export function HandPreview({ leftHanded }: { leftHanded: boolean }) {
  const { palette } = useAppTheme();
  return (
    <PreviewFrame>
      <View
        style={[
          styles.phone,
          { backgroundColor: palette.background, borderColor: hexToRgba(palette.onSurface, 0.3) },
        ]}
      >
        <View style={[styles.phoneBar, { backgroundColor: palette.headerBackground }]} />
        <View
          style={[
            styles.phoneAdd,
            leftHanded ? { left: 10 } : { right: 10 },
            { backgroundColor: palette.addFillPlain, borderColor: palette.addRim },
          ]}
        >
          <Icon source="plus" size={20} color="#FFFFFF" />
        </View>
      </View>
    </PreviewFrame>
  );
}

// Mirrors the menu the map's "+" grows into.
export function AddMenuPreview({ layout }: { layout: AddMenuLayout }) {
  const { palette } = useAppTheme();
  const { t } = useTranslation();
  const entries: AddMenuEntry[] = ["item", "zone", "wanted"];
  const card = { backgroundColor: palette.addCardPlain, borderColor: palette.addGlow };
  if (layout === "bar") {
    return (
      <PreviewFrame>
        <View style={[styles.card, styles.addBar, card]}>
          {entries.map((entry) => {
            const { icon, color, onColor } = addEntryLook(palette, entry);
            return (
              <View key={entry} style={styles.addTile}>
                <View style={[styles.addTileIcon, { backgroundColor: color }]}>
                  <Icon source={icon} size={20} color={onColor} />
                </View>
                <Text
                  allowFontScaling={false}
                  numberOfLines={1}
                  style={[styles.addTileLabel, { color: palette.onSurface }]}
                >
                  {t(`add.${entry}_short`)}
                </Text>
              </View>
            );
          })}
        </View>
      </PreviewFrame>
    );
  }
  return (
    <PreviewFrame>
      <View style={[styles.card, styles.menu, card]}>
        <Text
          allowFontScaling={false}
          style={[
            styles.title,
            styles.addTitle,
            { color: palette.onSurface, borderBottomColor: hexToRgba(palette.onSurface, 0.14) },
          ]}
        >
          {t("add.title")}
        </Text>
        {entries.map((entry) => {
          const { icon, color } = addEntryLook(palette, entry);
          return (
            <View key={entry} style={styles.menuRow}>
              <View style={[styles.chip, { backgroundColor: hexToRgba(color, 0.17) }]}>
                <Icon source={icon} size={14} color={color} />
              </View>
              <Text
                allowFontScaling={false}
                numberOfLines={1}
                style={[styles.label, styles.shrink, { color: palette.onSurface }]}
              >
                {t(`add.${entry}`)}
              </Text>
            </View>
          );
        })}
      </View>
    </PreviewFrame>
  );
}

// Mirrors the map header with a name too long to leave room for every icon.
export function HeaderIconsPreview({
  icons,
  pinned,
}: {
  icons: { key: PinnableHeaderIcon; icon: string }[];
  pinned: PinnableHeaderIcon[];
}) {
  const { palette } = useAppTheme();
  const colors: Record<PinnableHeaderIcon, string> = {
    kit: palette.headerSeason,
    out: palette.headerOutOfVan,
    search: palette.headerSearch,
    cart: palette.headerShopping,
    move: palette.headerAccent,
    settings: palette.headerUtility,
  };
  const { t } = useTranslation();
  return (
    <PreviewFrame short>
      <View style={[styles.mapBar, { backgroundColor: palette.headerBackground }]}>
        <Icon source="chevron-left" size={22} color={palette.headerTint} />
        <Text
          allowFontScaling={false}
          numberOfLines={1}
          ellipsizeMode="clip"
          style={[styles.mapTitle, { color: palette.headerTint }]}
        >
          {t("settings.preview_location")}
        </Text>
        <View style={styles.mapIcons}>
          <HeaderBubble />
          {icons
            .filter(({ key }) => pinned.includes(key))
            .map(({ key, icon }) => (
              <Icon key={key} source={icon} size={18} color={colors[key]} />
            ))}
          {icons.some(({ key }) => !pinned.includes(key)) && (
            <Icon source="dots-vertical" size={18} color={palette.headerMore} />
          )}
        </View>
      </View>
    </PreviewFrame>
  );
}

const styles = StyleSheet.create({
  // Fixed height so the rest of the page stays put when the menu header
  // appears or disappears.
  frame: {
    height: 160,
    marginTop: 12,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  frameShort: { height: 84 },
  phone: {
    alignSelf: "center",
    width: 150,
    height: 146,
    marginTop: 14,
    borderWidth: 2,
    borderBottomWidth: 0,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: "hidden",
  },
  phoneBar: { height: 26 },
  phoneAdd: {
    position: "absolute",
    bottom: 12,
    width: 36,
    height: 36,
    borderWidth: 1.5,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  mapBar: {
    width: 240,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  mapTitle: { flex: 1, fontSize: 15, fontWeight: "700", marginRight: 8 },
  mapIcons: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderRadius: 13,
  },
  card: { width: 190, borderWidth: 1, borderRadius: 14, overflow: "hidden" },
  menu: { paddingVertical: 4 },
  menuHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingTop: 4,
    paddingBottom: 8,
    marginBottom: 4,
    borderBottomWidth: 1,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  chip: {
    width: 24,
    height: 24,
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
  },
  addTitle: { marginHorizontal: 10, marginBottom: 2, paddingTop: 2, paddingBottom: 6, borderBottomWidth: 1 },
  addBar: { width: 240, flexDirection: "row", padding: 8 },
  addTile: { flex: 1, alignItems: "center", gap: 5, paddingVertical: 4 },
  addTileIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  addTileLabel: { fontSize: 11, fontWeight: "600" },
  shrink: { flexShrink: 1 },
  title: { fontSize: 13, fontWeight: "700" },
  subtitle: { fontSize: 10 },
  label: { fontSize: 13, fontWeight: "500" },
  zoneBar: { paddingHorizontal: 12, paddingVertical: 10 },
  zoneBody: { paddingVertical: 6 },
  zoneRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: 12,
    paddingRight: 8,
    paddingVertical: 8,
  },
});
