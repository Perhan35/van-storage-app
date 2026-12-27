import React, { useCallback, useEffect } from "react";
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  AnimatedRef,
  FrameInfo,
  measure,
  runOnJS,
  scrollTo,
  SharedValue,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { Icon } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { Tag } from "../db/database";
import { useAppStore } from "../store/useAppStore";
import { useAppTheme } from "../theme/useAppTheme";
import { triggerLightHaptic } from "../utils/haptics";
import { TagDisc } from "./TagDisc";

const ROW_HEIGHT = 56;
const MOVE_MS = 180;
// Holding a row this close to the top or bottom of the screen scrolls the list.
const EDGE = 70;
const SCROLL_PER_MS = 0.5;

// Tag id → its place. Each row sits where its place says, so a dropped row is
// already where the saved order will put it.
type Places = Record<string, number>;

type Drag = {
  id: string;
  // Top of the row, in the list, when it was grabbed.
  startTop: number;
  startScroll: number;
  moved: number;
  fingerY: number;
};

type Props = {
  tags: Tag[];
  countOf: (tag: Tag) => number;
  onPressTag: (tag: Tag) => void;
  // Resolves to false when the new order couldn't be saved.
  onReorder: (ids: string[]) => Promise<boolean>;
  // The scroll view the list is in, and how far it is scrolled.
  scrollRef: AnimatedRef<Animated.ScrollView>;
  scrollY: SharedValue<number>;
};

const placesOf = (tags: Tag[]): Places =>
  Object.fromEntries(tags.map((tag, index) => [tag.id, index]));

// The tags in the user's order, moved around by their handle.
export function TagOrderList({ tags, countOf, onPressTag, onReorder, scrollRef, scrollY }: Props) {
  const { fontScale } = useWindowDimensions();
  const rowHeight = Math.round(ROW_HEIGHT * Math.max(1, fontScale));
  const count = tags.length;
  const places = useSharedValue<Places>(placesOf(tags));
  const drag = useSharedValue<Drag | null>(null);
  const dragTop = useSharedValue(0);

  useEffect(() => {
    places.value = placesOf(tags);
  }, [tags, places]);

  // Puts the dragged row under the finger, and the others out of its way.
  const follow = useCallback(() => {
    "worklet";
    const d = drag.value;
    if (!d) return;
    const top = d.startTop + d.moved + scrollY.value - d.startScroll;
    dragTop.value = Math.min(Math.max(top, 0), (count - 1) * rowHeight);
    const from = places.value[d.id];
    const to = Math.round(dragTop.value / rowHeight);
    if (from === undefined || to === from) return;
    const next: Places = {};
    for (const id in places.value) {
      const place = places.value[id];
      if (id === d.id) next[id] = to;
      else if (from < place && place <= to) next[id] = place - 1;
      else if (to <= place && place < from) next[id] = place + 1;
      else next[id] = place;
    }
    places.value = next;
  }, [count, rowHeight, drag, dragTop, places, scrollY]);

  const autoScroll = useFrameCallback((frame: FrameInfo) => {
    "worklet";
    const d = drag.value;
    if (!d) return;
    const view = measure(scrollRef);
    if (!view) return;
    const step = SCROLL_PER_MS * (frame.timeSincePreviousFrame ?? 16);
    // Never past the list itself: what comes after it can't take a tag.
    if (d.fingerY < view.pageY + EDGE && dragTop.value > 0) {
      scrollTo(scrollRef, 0, Math.max(0, scrollY.value - step), false);
    } else if (
      d.fingerY > view.pageY + view.height - EDGE &&
      dragTop.value < (count - 1) * rowHeight
    ) {
      scrollTo(scrollRef, 0, scrollY.value + step, false);
    }
    follow();
  }, false);

  const save = useCallback(
    async (next: Places) => {
      const ids = [...tags].sort((a, b) => next[a.id] - next[b.id]).map((tag) => tag.id);
      if (ids.every((id, index) => id === tags[index].id)) return;
      if (!(await onReorder(ids))) places.value = placesOf(tags);
    },
    [tags, onReorder, places]
  );

  // One step at a time, for screen readers.
  const step = (index: number, delta: number) => {
    const other = tags[index + delta];
    if (!other) return;
    const next = { ...placesOf(tags), [tags[index].id]: index + delta, [other.id]: index };
    places.value = next;
    save(next);
  };

  return (
    <View style={[styles.list, { height: count * rowHeight }]}>
      {tags.map((tag, index) => (
        <TagRow
          key={tag.id}
          tag={tag}
          index={index}
          itemCount={countOf(tag)}
          height={rowHeight}
          places={places}
          drag={drag}
          dragTop={dragTop}
          scrollY={scrollY}
          follow={follow}
          setDragging={autoScroll.setActive}
          onPress={() => onPressTag(tag)}
          onDrop={save}
          onStep={(delta) => step(index, delta)}
        />
      ))}
    </View>
  );
}

function TagRow({
  tag,
  index,
  itemCount,
  height,
  places,
  drag,
  dragTop,
  scrollY,
  follow,
  setDragging,
  onPress,
  onDrop,
  onStep,
}: {
  tag: Tag;
  index: number;
  itemCount: number;
  height: number;
  places: SharedValue<Places>;
  drag: SharedValue<Drag | null>;
  dragTop: SharedValue<number>;
  scrollY: SharedValue<number>;
  follow: () => void;
  setDragging: (dragging: boolean) => void;
  onPress: () => void;
  onDrop: (places: Places) => void;
  onStep: (delta: number) => void;
}) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const leftHanded = useAppStore((s) => s.leftHanded);
  const reducedMotion = useReducedMotion();
  const { id } = tag;

  const pan = Gesture.Pan()
    // Before the scroll view starts moving itself.
    .minDistance(1)
    .shouldCancelWhenOutside(false)
    .onStart((e) => {
      // Two fingers on two handles: the first one wins.
      if (drag.value) return;
      const startTop = (places.value[id] ?? index) * height;
      dragTop.value = startTop;
      drag.value = {
        id,
        startTop,
        startScroll: scrollY.value,
        moved: e.translationY,
        fingerY: e.absoluteY,
      };
      runOnJS(setDragging)(true);
      runOnJS(triggerLightHaptic)();
    })
    .onUpdate((e) => {
      if (drag.value?.id !== id) return;
      drag.value = { ...drag.value, moved: e.translationY, fingerY: e.absoluteY };
      follow();
    })
    .onFinalize(() => {
      if (drag.value?.id !== id) return;
      drag.value = null;
      runOnJS(setDragging)(false);
      runOnJS(onDrop)(places.value);
    });

  const style = useAnimatedStyle(() => {
    const dragged = drag.value?.id === id;
    const top = (places.value[id] ?? index) * height;
    return {
      top: dragged ? dragTop.value : reducedMotion ? top : withTiming(top, { duration: MOVE_MS }),
      zIndex: dragged ? 2 : 1,
      backgroundColor: dragged ? palette.sheetSoft : palette.sheetCard,
    };
  });

  return (
    <Animated.View
      style={[
        styles.row,
        leftHanded && styles.rowLeft,
        { height, borderTopColor: palette.sheetLine },
        style,
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${tag.name}, ${t("nav.item_count", { count: itemCount })}`}
        accessibilityHint={t("zone.edit")}
        onPress={onPress}
        style={[styles.main, leftHanded && styles.mainLeft]}
      >
        <TagDisc tag={tag} size={32} />
        <Text numberOfLines={1} style={[styles.name, { color: palette.onSurface }]}>
          {tag.name}
        </Text>
        <Text style={[styles.count, { color: palette.sheetMuted }]}>{itemCount}</Text>
      </Pressable>
      <GestureDetector gesture={pan}>
        <View
          accessible
          accessibilityRole="button"
          accessibilityLabel={t("tags.reorder", { name: tag.name })}
          accessibilityActions={[
            { name: "up", label: t("tags.move_up", { name: tag.name }) },
            { name: "down", label: t("tags.move_down", { name: tag.name }) },
          ]}
          onAccessibilityAction={(e) => onStep(e.nativeEvent.actionName === "up" ? -1 : 1)}
          // A browser stops telling the handle about a mouse that left it;
          // a finger on a phone stays with it anyway.
          onPointerDown={Platform.OS === "web" ? capturePointer : undefined}
          style={styles.handle}
        >
          <Icon source="drag" size={26} color={palette.sheetMuted} />
        </View>
      </GestureDetector>
    </Animated.View>
  );
}

function capturePointer(e: { nativeEvent: { pointerId: number }; currentTarget: unknown }) {
  (e.currentTarget as { setPointerCapture?: (id: number) => void }).setPointerCapture?.(
    e.nativeEvent.pointerId
  );
}

const styles = StyleSheet.create({
  // Hides the line above the first row under the card's edge.
  list: { marginTop: -1 },
  row: {
    position: "absolute",
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
  },
  // Left-handed mode: the handle comes first.
  rowLeft: { flexDirection: "row-reverse" },
  mainLeft: { paddingLeft: 0, paddingRight: 16 },
  main: {
    flex: 1,
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingLeft: 16,
    paddingRight: 8,
  },
  name: { flex: 1, fontSize: 17 },
  count: { fontSize: 16 },
  handle: { width: 52, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
});
