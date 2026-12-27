import React, { useCallback, useEffect } from "react";
import {
  BackHandler,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  ViewStyle,
} from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import { Icon } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../store/useAppStore";
import type { AddMenuLayout } from "../store/useAppStore";
import type { Palette } from "../theme/palette";
import { useAppTheme } from "../theme/useAppTheme";
import { getReadableTextColor, hexToRgba } from "../utils/color";

// The add ("+") button of the map and of the zone screen: a rounded square of
// colored glass, echoing the rectangular zones drawn on the van map, with a
// white rim and a glow of its own color. On the map it grows into the menu of
// what can be added.

const BUTTON_SIZE = 56;
const BUTTON_RADIUS = 18;
const GLYPH_SIZE = 26;
const MENU_RADIUS = 28;
const RIM_WIDTH = 2;
const EDGE_MARGIN = 16;
const MENU_MAX_WIDTH = 420;
const MENU_SPRING = { damping: 21, stiffness: 230, mass: 0.7 };

// iOS 26+ draws real glass and browsers can blur what is behind. Android and
// older iPhones do neither, so there the layers are nearly opaque.
const HAS_GLASS = Platform.OS === "ios" && isGlassEffectAPIAvailable() && isLiquidGlassAvailable();
const HAS_BLUR = HAS_GLASS || Platform.OS === "web";
const WEB_BLUR = { backdropFilter: "blur(16px) saturate(170%)" } as ViewStyle;

// A bolder, stencil-style plus mark in place of the default hairline MDI
// glyph — two crossing rounded bars instead of a thin cross.
function PlusGlyph({ size, color }: { size: number; color: string }) {
  const length = size * 0.64;
  const thickness = Math.max(3, size * 0.16);
  const bar = { position: "absolute", borderRadius: thickness / 2, backgroundColor: color } as const;
  return (
    <View style={[styles.center, { width: size, height: size }]}>
      <View style={[bar, { width: length, height: thickness }]} />
      <View style={[bar, { width: thickness, height: length }]} />
    </View>
  );
}

function Glass() {
  const { mode } = useAppTheme();
  if (HAS_GLASS) return <GlassView style={StyleSheet.absoluteFill} colorScheme={mode} />;
  if (Platform.OS === "web") return <View style={[StyleSheet.absoluteFill, WEB_BLUR]} />;
  return null;
}

function glow(color: string): string {
  return [
    `0px 0px 0px 3px ${hexToRgba(color, 0.3)}`,
    `0px 0px 26px 0px ${hexToRgba(color, 0.5)}`,
    "0px 10px 30px 0px rgba(0, 0, 0, 0.22)",
  ].join(", ");
}

function useCorner(): ViewStyle {
  const insets = useSafeAreaInsets();
  const leftHanded = useAppStore((s) => s.leftHanded);
  return {
    position: "absolute",
    ...(leftHanded ? { left: insets.left + EDGE_MARGIN } : { right: insets.right + EDGE_MARGIN }),
    bottom: insets.bottom + EDGE_MARGIN,
  };
}

/** The "+" of a zone: tinted with the zone's color, it acts right away. */
export function AddButton({
  color,
  label,
  onPress,
}: {
  color: string;
  label: string;
  onPress: () => void;
}) {
  const { palette, isDark } = useAppTheme();
  const corner = useCorner();
  const opacity = HAS_BLUR ? 0.65 : 0.95;
  const glyph = getReadableTextColor(color, opacity, isDark ? palette.surface : "#FFFFFF");
  return (
    <View style={[corner, styles.button, { boxShadow: glow(color) }]}>
      <View style={[styles.clip, styles.buttonRadius, { borderColor: palette.addRim }]}>
        <Glass />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: hexToRgba(color, opacity) }]} />
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={label}
          style={({ pressed }) => [StyleSheet.absoluteFill, styles.center, pressed && styles.pressed]}
        >
          <PlusGlyph size={GLYPH_SIZE} color={glyph} />
        </Pressable>
      </View>
    </View>
  );
}

export type AddMenuEntry = "item" | "zone" | "wanted";

// How each entry looks, here and in the preview shown in Settings.
export function addEntryLook(palette: Palette, entry: AddMenuEntry) {
  return {
    item: { icon: "package-variant-plus", color: palette.kitAction, onColor: palette.onKitAction },
    zone: { icon: "shape-plus", color: palette.addZone, onColor: palette.onAddZone },
    wanted: { icon: "cart-outline", color: palette.shopping, onColor: palette.onShopping },
  }[entry];
}

type AddMenuProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  layout: AddMenuLayout;
  actions: { entry: AddMenuEntry; onPress: () => void }[];
};

/** The map's "+": a tap grows it into the menu, a tap outside shrinks it back. */
export function AddMenu({ open, onOpenChange, layout, actions }: AddMenuProps) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const { width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const corner = useCorner();
  const leftHanded = useAppStore((s) => s.leftHanded);
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  const maxWidth =
    Math.min(MENU_MAX_WIDTH, windowWidth - insets.left - insets.right - EDGE_MARGIN * 2) -
    RIM_WIDTH * 2;

  const progress = useSharedValue(open ? 1 : 0);
  // The menu's own size, which depends on the language and the text size.
  const menuWidth = useSharedValue(BUTTON_SIZE);
  const menuHeight = useSharedValue(BUTTON_SIZE);

  useEffect(() => {
    progress.value = withSpring(open ? 1 : 0, MENU_SPRING);
  }, [open, progress]);

  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [open, close]);

  const frameStyle = useAnimatedStyle(() => ({
    width: interpolate(progress.value, [0, 1], [BUTTON_SIZE, menuWidth.value]),
    height: interpolate(progress.value, [0, 1], [BUTTON_SIZE, menuHeight.value]),
    borderRadius: interpolate(progress.value, [0, 1], [BUTTON_RADIUS, MENU_RADIUS]),
  }));
  const radiusStyle = useAnimatedStyle(() => ({
    borderRadius: interpolate(progress.value, [0, 1], [BUTTON_RADIUS, MENU_RADIUS]),
  }));
  const openStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.3, 0.9], [0, 1], Extrapolation.CLAMP),
  }));
  const closedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.5], [1, 0], Extrapolation.CLAMP),
  }));

  const rows = actions.map(({ entry, onPress }) => ({
    entry,
    ...addEntryLook(palette, entry),
    label: t(`add.${entry}`),
    shortLabel: t(`add.${entry}_short`),
    onPress: () => {
      close();
      onPress();
    },
  }));
  const pressedColor = hexToRgba(palette.onSurface, 0.08);

  return (
    <>
      {open && (
        <Pressable
          style={[StyleSheet.absoluteFill, styles.outside]}
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel={t("add.close")}
        />
      )}
      <Animated.View
        style={[corner, { boxShadow: glow(palette.addGlow) }, frameStyle]}
        onAccessibilityEscape={close}
      >
        <Animated.View style={[styles.clip, { borderColor: palette.addRim }, radiusStyle]}>
          <Glass />
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: HAS_BLUR ? palette.addFill : palette.addFillPlain },
              closedStyle,
            ]}
          />
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: HAS_BLUR ? palette.addCard : palette.addCardPlain },
              openStyle,
            ]}
          />

          {/* Always there, so its size is known before the first opening. */}
          <Animated.View
            style={[
              styles.menu,
              leftHanded ? styles.menuLeft : styles.menuRight,
              { width: maxWidth },
              openStyle,
            ]}
            pointerEvents={open ? "box-none" : "none"}
            accessibilityElementsHidden={!open}
            importantForAccessibility={open ? "auto" : "no-hide-descendants"}
            aria-hidden={!open}
          >
            <View
              style={layout === "bar" ? styles.bar : styles.list}
              onLayout={(e) => {
                menuWidth.value = e.nativeEvent.layout.width + RIM_WIDTH * 2;
                menuHeight.value = e.nativeEvent.layout.height + RIM_WIDTH * 2;
              }}
            >
              {layout === "list" && (
                <Text
                  accessibilityRole="header"
                  style={[
                    styles.title,
                    {
                      color: palette.onSurface,
                      borderBottomColor: hexToRgba(palette.onSurface, 0.14),
                    },
                  ]}
                >
                  {t("add.title")}
                </Text>
              )}
              {rows.map((row) => (
                <Pressable
                  key={row.entry}
                  onPress={row.onPress}
                  disabled={!open}
                  accessibilityRole="button"
                  accessibilityLabel={row.label}
                  style={({ pressed }) => [
                    layout === "bar" ? styles.tile : styles.row,
                    pressed && { backgroundColor: pressedColor },
                  ]}
                >
                  {layout === "bar" ? (
                    <>
                      <View style={[styles.tileIcon, { backgroundColor: row.color }]}>
                        <Icon source={row.icon} size={35} color={row.onColor} />
                      </View>
                      <Text style={[styles.tileLabel, { color: palette.onSurface }]}>
                        {row.shortLabel}
                      </Text>
                    </>
                  ) : (
                    <>
                      <View style={[styles.chip, { backgroundColor: hexToRgba(row.color, 0.17) }]}>
                        <Icon source={row.icon} size={28} color={row.color} />
                      </View>
                      <Text style={[styles.rowLabel, { color: palette.onSurface }]}>
                        {row.label}
                      </Text>
                    </>
                  )}
                </Pressable>
              ))}
            </View>
          </Animated.View>

          <Animated.View
            style={[styles.plus, leftHanded ? styles.plusLeft : styles.plusRight, closedStyle]}
            pointerEvents={open ? "none" : "auto"}
            accessibilityElementsHidden={open}
            importantForAccessibility={open ? "no-hide-descendants" : "auto"}
            aria-hidden={open}
          >
            <Pressable
              onPress={() => onOpenChange(true)}
              disabled={open}
              accessibilityRole="button"
              accessibilityLabel={t("add.title")}
              style={({ pressed }) => [
                StyleSheet.absoluteFill,
                styles.center,
                pressed && styles.pressed,
              ]}
            >
              <PlusGlyph size={GLYPH_SIZE} color="#FFFFFF" />
            </Pressable>
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  // Not quite transparent: on Android, gesture-handler looks through a view
  // with no background, and the tap would reach the map as well.
  outside: { backgroundColor: "rgba(0, 0, 0, 0.01)" },
  center: { alignItems: "center", justifyContent: "center" },
  button: { width: BUTTON_SIZE, height: BUTTON_SIZE, borderRadius: BUTTON_RADIUS },
  buttonRadius: { borderRadius: BUTTON_RADIUS },
  pressed: { backgroundColor: "rgba(255, 255, 255, 0.2)" },
  // Apart from the view that carries the glow, which clipping would cut off.
  clip: { ...StyleSheet.absoluteFill, borderWidth: RIM_WIDTH, overflow: "hidden" },
  // Both held by the bottom corner that stays put: the right one, or the left
  // one in left-handed mode.
  plus: {
    position: "absolute",
    bottom: 0,
    width: BUTTON_SIZE - RIM_WIDTH * 2,
    height: BUTTON_SIZE - RIM_WIDTH * 2,
  },
  plusRight: { right: 0 },
  plusLeft: { left: 0 },
  menu: { position: "absolute", bottom: 0 },
  menuRight: { right: 0, alignItems: "flex-end" },
  menuLeft: { left: 0, alignItems: "flex-start" },
  list: { minWidth: 280, maxWidth: "100%", paddingVertical: 8 },
  title: {
    marginHorizontal: 20,
    marginBottom: 6,
    paddingVertical: 13,
    borderBottomWidth: 1,
    fontSize: 20,
    fontWeight: "700",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    minHeight: 66,
    paddingLeft: 20,
    paddingRight: 26,
    paddingVertical: 8,
  },
  chip: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  rowLabel: { flexShrink: 1, fontSize: 18, fontWeight: "500" },
  bar: { width: "100%", flexDirection: "row", paddingHorizontal: 6, paddingVertical: 10 },
  tile: {
    flex: 1,
    alignItems: "center",
    gap: 11,
    paddingVertical: 12,
    borderRadius: 20,
  },
  tileIcon: {
    width: 72,
    height: 72,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  tileLabel: { fontSize: 16, fontWeight: "600", textAlign: "center" },
});
