import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  AppState,
  BackHandler,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import type { ViewInstance } from "react-native";
import { useRouter } from "expo-router";
import { Badge, Icon, Portal } from "react-native-paper";
import { useTranslation } from "react-i18next";
import Animated, {
  Easing,
  SharedValue,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { borrowedLoanOf, PinnableHeaderIcon, useAppStore } from "../store/useAppStore";
import { useAppTheme } from "../theme/useAppTheme";
import { HeaderBubble } from "./HeaderBubble";
import { HeaderIcon } from "./HeaderIcon";
import { headerIconSize, headerIconWidth } from "./layoutConstants";

// iOS 26+ draws the header's buttons inside a glass bubble of its own, sized to
// what's in it: the icons unroll inside the header there, and the bubble
// stretches with them. Android's header has no bubble and lays itself out less
// willingly, so there the app draws its own (HeaderBubble), over the header.
const DRAWN_OVER_HEADER = Platform.OS === "android";

const OPEN_MS = 340;
const CLOSE_MS = 260;
// Left alone this long, the open icons fold back and give the name its place.
const AUTO_CLOSE_MS = 5000;

/**
 * The map header's icons outside of edit mode.
 *
 * When the title is too long to sit beside them (`headerIconsFolded`,
 * worked out by the map screen), they fold behind a ⋮ button, except those
 * pinned in the settings. Pressing it unrolls all of them, over the name.
 */
export function MapHeaderIcons() {
  const router = useRouter();
  const { t } = useTranslation();
  const overviewMode = useAppStore((s) => s.overviewMode);
  const toggleEditMode = useAppStore((s) => s.toggleEditMode);
  const seasonMode = useAppStore((s) => s.seasonMode);
  const shoppingCount = useAppStore((s) => s.shoppingCount);
  const borrowed = useAppStore((s) => !!borrowedLoanOf(s.loans, s.activeLocationId));
  const folded = useAppStore((s) => s.headerIconsFolded);
  const pinned = useAppStore((s) => s.pinnedHeaderIcons);
  const open = useAppStore((s) => s.headerIconsOpen);
  const setOpen = useAppStore((s) => s.setHeaderIconsOpen);
  // Set when an icon was chosen: the others then go at once, rather than fold
  // back over the screen that icon opens.
  const chosen = useRef(false);

  // Never left open behind the user's back: a title that fits, edit
  // mode (which unmounts this), or coming back to the app all start folded.
  useEffect(() => {
    if (!folded) setOpen(false);
  }, [folded, setOpen]);
  useEffect(() => () => setOpen(false), [overviewMode, setOpen]);

  const hasCart = shoppingCount > 0;
  const size = headerIconSize(useWindowDimensions().width);

  const keys: PinnableHeaderIcon[] = [
    "kit",
    "out",
    "search",
    ...(hasCart ? (["cart"] as const) : []),
    // Editing zones is meaningless in the all-locations overview (#4), and
    // settings are reachable from there only. The plan of a borrowed location
    // is its owner's: app/index.tsx counts one icon less there too.
    ...(overviewMode ? (["settings"] as const) : borrowed ? [] : (["move"] as const)),
  ];
  const isPinned = (key: PinnableHeaderIcon) => pinned.includes(key);

  const renderIcon = (key: PinnableHeaderIcon) => {
    // Folds the icons on the way out, so it isn't waiting open on return.
    const press = (action: () => void) => () => {
      chosen.current = true;
      setOpen(false);
      action();
    };
    switch (key) {
      case "kit":
        return (
          <HeaderIcon
            size={size}
            icon={seasonMode === "winter" ? "snowflake" : "weather-sunny"}
            tone="season"
            accessibilityLabel={
              seasonMode === "winter" ? t("kit.open_winter") : t("kit.open_summer")
            }
            onPress={press(() => router.push("/kit"))}
          />
        );
      case "out":
        return (
          <HeaderIcon
            size={size}
            icon="export"
            tone="outOfVan"
            accessibilityLabel={t("nav.out_of_van")}
            onPress={press(() => router.push("/out-of-van"))}
          />
        );
      case "search":
        return (
          <HeaderIcon
            size={size}
            icon="magnify"
            tone="search"
            accessibilityLabel={t("nav.search")}
            onPress={press(() => router.push("/search"))}
          />
        );
      case "cart":
        return (
          <View>
            <HeaderIcon
              size={size}
              icon="cart-outline"
              tone="shopping"
              accessibilityLabel={t("shop.open", { count: shoppingCount })}
              onPress={press(() => router.push("/shopping"))}
            />
            <CountBadge count={shoppingCount} />
          </View>
        );
      case "move":
        return (
          <HeaderIcon
            size={size}
            icon="cursor-move"
            tone="accent"
            accessibilityLabel={t("nav.edit_zones")}
            onPress={press(toggleEditMode)}
          />
        );
      case "settings":
        return (
          <HeaderIcon
            size={size}
            icon="cog"
            tone="utility"
            accessibilityLabel={t("nav.settings")}
            onPress={press(() => router.push("/settings"))}
          />
        );
    }
  };

  if (!folded) {
    return (
      <View style={styles.row}>
        {keys.map((key) => (
          <React.Fragment key={key}>{renderIcon(key)}</React.Fragment>
        ))}
      </View>
    );
  }

  const Folded = DRAWN_OVER_HEADER ? FoldedOverHeader : FoldedInHeader;
  return (
    <Folded
      open={open}
      onOpen={() => {
        chosen.current = false;
        setOpen(true);
      }}
      onClose={() => setOpen(false)}
      chosenRef={chosen}
      // With the cart folded away, ⋮ carries its count so it isn't forgotten.
      countOnMore={hasCart && !isPinned("cart") ? shoppingCount : 0}
      icons={keys.map((key) => ({ key, pinned: isPinned(key), node: renderIcon(key) }))}
    />
  );
}

function CountBadge({ count }: { count: number }) {
  const { palette } = useAppTheme();
  return (
    <View pointerEvents="none" style={styles.badge}>
      <Badge size={18} style={{ backgroundColor: palette.shopping, color: palette.onShopping }}>
        {count > 99 ? "99+" : count}
      </Badge>
    </View>
  );
}

type FoldedProps = {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  chosenRef: React.RefObject<boolean>;
  countOnMore: number;
  icons: { key: PinnableHeaderIcon; pinned: boolean; node: React.ReactNode }[];
};

/**
 * Everything both ways of unrolling share: the animation's progress (0 folded,
 * 1 unrolled), whether anything is out of its fold (`unrolled` lasts until the
 * closing animation is over), and all the ways it closes by itself.
 */
function useUnroll({ open, onClose, chosenRef }: FoldedProps, ready = true) {
  const [unrolled, setUnrolled] = useState(false);
  const progress = useSharedValue(0);

  useEffect(() => {
    if (open) {
      setUnrolled(true);
      return;
    }
    if (chosenRef.current) {
      progress.value = 0;
      setUnrolled(false);
      return;
    }
    progress.value = withTiming(0, { duration: CLOSE_MS, easing: Easing.inOut(Easing.cubic) });
    const timer = setTimeout(() => setUnrolled(false), CLOSE_MS + 40);
    return () => clearTimeout(timer);
  }, [open, progress, chosenRef]);

  useEffect(() => {
    if (!open || !unrolled || !ready) return;
    progress.value = withTiming(1, { duration: OPEN_MS, easing: Easing.out(Easing.cubic) });
  }, [open, unrolled, ready, progress]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const screenReader = useRef(false);
  const stopTimer = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const restartTimer = useCallback(() => {
    stopTimer();
    // Swiping through the icons takes longer than that: with a screen reader
    // on, only the user closes them.
    if (!screenReader.current) {
      timer.current = setTimeout(() => onCloseRef.current(), AUTO_CLOSE_MS);
    }
  }, [stopTimer]);

  useEffect(() => {
    if (!open) return;
    restartTimer();
    AccessibilityInfo.isScreenReaderEnabled()
      .then((enabled) => {
        // A browser can't tell, and react-native-web always answers yes.
        screenReader.current = enabled && Platform.OS !== "web";
        if (screenReader.current) stopTimer();
      })
      .catch(() => {});
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      onCloseRef.current();
      return true;
    });
    const app = AppState.addEventListener("change", (state) => {
      if (state === "background") onCloseRef.current();
    });
    return () => {
      stopTimer();
      back.remove();
      app.remove();
    };
  }, [open, restartTimer, stopTimer]);

  // Watches touches without taking them, so holding a finger on an icon doesn't
  // let it fold away underneath.
  const watchTouch = useCallback(() => {
    if (open) restartTimer();
    return false;
  }, [open, restartTimer]);

  return { unrolled, progress, watchTouch };
}

// The icons unroll inside the header itself. Tapping elsewhere to close is
// handled by the map screen, which is what lies around the header.
function FoldedInHeader(props: FoldedProps) {
  const { open, onOpen, onClose, countOnMore, icons } = props;
  const { unrolled, progress, watchTouch } = useUnroll(props);
  return (
    <View style={styles.row} onStartShouldSetResponderCapture={watchTouch}>
      {icons
        .filter(({ pinned }) => pinned || unrolled)
        .map(({ key, pinned, node }) => (
          <Slot key={key} pinned={pinned} progress={progress}>
            {node}
          </Slot>
        ))}
      {icons.some(({ pinned }) => !pinned) && (
        <Toggle
          open={open}
          progress={progress}
          count={countOnMore}
          onPress={open ? onClose : onOpen}
        />
      )}
    </View>
  );
}

// The folded icons stay put in the header, and a capsule holding all of them
// unrolls on top, through Paper's portal.
function FoldedOverHeader(props: FoldedProps) {
  const { open, onOpen, onClose, countOnMore, icons } = props;
  const iconWidth = headerIconWidth(useWindowDimensions().width);
  const barRef = useRef<ViewInstance>(null);
  const rootRef = useRef<ViewInstance>(null);
  // Null until measured.
  const [place, setPlace] = useState<{ right: number; top: number } | null>(null);
  const { unrolled, progress, watchTouch } = useUnroll(props, place !== null);
  const folded = useSharedValue(0);

  useEffect(() => {
    if (!unrolled) setPlace(null);
  }, [unrolled]);

  // Both rects are read in the same coordinates and only their difference is
  // used, so it doesn't matter whether the window starts above or below the
  // status bar.
  const measure = useCallback(() => {
    rootRef.current?.measureInWindow((rootX, rootY, rootW) => {
      barRef.current?.measureInWindow((x, y, w, h) => {
        setPlace({
          right: Math.max(0, rootX + rootW - (x + w)),
          top: y - rootY + (h - iconWidth) / 2,
        });
      });
    });
  }, [iconWidth]);

  const capsuleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.12], [0, 1], "clamp"),
  }));

  return (
    <>
      <View ref={barRef} collapsable={false} style={styles.row}>
        {icons
          .filter(({ pinned }) => pinned)
          .map(({ key, node }) => (
            <React.Fragment key={key}>{node}</React.Fragment>
          ))}
        {icons.some(({ pinned }) => !pinned) && (
          <Toggle
            open={false}
            progress={folded}
            // The capsule carries its own, and this one would stick out of its
            // rounded end.
            count={place ? 0 : countOnMore}
            onPress={onOpen}
          />
        )}
      </View>
      {unrolled && (
        <Portal>
          <View
            ref={rootRef}
            collapsable={false}
            style={StyleSheet.absoluteFill}
            onLayout={measure}
            pointerEvents={open ? "auto" : "none"}
            accessibilityViewIsModal
          >
            {/* A tap anywhere else folds the icons back. */}
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={onClose}
              accessible={false}
              importantForAccessibility="no"
            />
            {place && (
              <Animated.View
                style={[styles.row, styles.capsule, { height: iconWidth }, place, capsuleStyle]}
                onStartShouldSetResponderCapture={watchTouch}
              >
                <HeaderBubble />
                {icons.map(({ key, pinned, node }) => (
                  <Slot key={key} pinned={pinned} progress={progress}>
                    {node}
                  </Slot>
                ))}
                <Toggle open progress={progress} count={countOnMore} onPress={onClose} />
              </Animated.View>
            )}
          </View>
        </Portal>
      )}
    </>
  );
}

// ⋮, turning into ✕ as the icons unroll.
function Toggle({
  open,
  progress,
  count,
  onPress,
}: {
  open: boolean;
  progress: SharedValue<number>;
  count: number;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const { width: windowWidth } = useWindowDimensions();
  const iconWidth = headerIconWidth(windowWidth);
  const { palette } = useAppTheme();
  const dotsStyle = useAnimatedStyle(() => ({
    opacity: 1 - progress.value,
    transform: [{ rotate: `${progress.value * 90}deg` }, { scale: 1 - progress.value * 0.5 }],
  }));
  const crossStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      { rotate: `${(progress.value - 1) * 90}deg` },
      { scale: 0.5 + progress.value * 0.5 },
    ],
  }));
  const countStyle = useAnimatedStyle(() => ({ opacity: 1 - progress.value }));
  return (
    <Pressable
      style={{ width: iconWidth, height: iconWidth }}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={open ? t("nav.hide_icons") : t("nav.show_icons")}
      accessibilityState={{ expanded: open }}
    >
      <Animated.View style={[styles.toggleIcon, dotsStyle]}>
        <Icon source="dots-vertical" size={headerIconSize(windowWidth)} color={palette.headerMore} />
      </Animated.View>
      <Animated.View style={[styles.toggleIcon, crossStyle]}>
        <Icon source="close" size={headerIconSize(windowWidth)} color={palette.headerMore} />
      </Animated.View>
      {count > 0 && (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, countStyle]}>
          <CountBadge count={count} />
        </Animated.View>
      )}
    </Pressable>
  );
}

// One icon's place among the unrolling ones: pinned ones are there from the
// start, the others open from nothing, which is what stretches the row (and the
// bubble around it) to the left.
function Slot({
  pinned,
  progress,
  children,
}: {
  pinned: boolean;
  progress: SharedValue<number>;
  children: React.ReactNode;
}) {
  const iconWidth = headerIconWidth(useWindowDimensions().width);
  const style = useAnimatedStyle(() =>
    pinned
      ? { width: iconWidth, opacity: 1 }
      : {
          width: progress.value * iconWidth,
          opacity: interpolate(progress.value, [0.35, 1], [0, 1], "clamp"),
        }
  );
  return <Animated.View style={[styles.slot, { height: iconWidth }, style]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  badge: { position: "absolute", top: 0, right: 0 },
  capsule: {
    position: "absolute",
  },
  slot: { overflow: "hidden" },
  toggleIcon: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
});
