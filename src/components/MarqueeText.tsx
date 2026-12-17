import React, { useEffect } from "react";
import { StyleProp, Text, TextStyle, View } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";

const SPEED = 35; // px per second — slow enough to read along
const PAUSE_MS = 1500; // at each end
// Sliding for a few pixels is only fidgeting: below this the text is simply let
// out of its room, so callers should keep that much to spare around it.
const SPILL = 8;

type Props = {
  text: string;
  // The text's own width on one line, measured by the caller.
  textWidth: number;
  // The room it has.
  width: number;
  style?: StyleProp<TextStyle>;
  // Stands still, back at the start (e.g. while something covers it).
  paused?: boolean;
};

/**
 * One line of text that slides back and forth, without end, when it's wider
 * than its room. Ends in "…" instead when the system asks for less motion.
 */
export function MarqueeText({ text, textWidth, width, style, paused = false }: Props) {
  const reducedMotion = useReducedMotion();
  const excess = Math.ceil(textWidth - width);
  const overflow = excess > SPILL ? excess : 0;
  const slides = overflow > 0 && !reducedMotion;
  const x = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(x);
    x.value = 0;
    if (!slides || paused) return;
    const config = { duration: (overflow / SPEED) * 1000, easing: Easing.inOut(Easing.quad) };
    x.value = withRepeat(
      withSequence(
        withDelay(PAUSE_MS, withTiming(-overflow, config)),
        withDelay(PAUSE_MS, withTiming(0, config))
      ),
      -1
    );
    return () => cancelAnimation(x);
  }, [text, overflow, slides, paused, x]);

  const slideStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  if (!slides) {
    return (
      <Text style={[style, { maxWidth: overflow > 0 ? width : width + SPILL }]} numberOfLines={1}>
        {text}
      </Text>
    );
  }
  return (
    <View style={{ width, overflow: "hidden" }}>
      {/* A little wider than measured, so rounding can't cut the last letter. */}
      <Animated.View style={[{ width: Math.ceil(textWidth) + 2 }, slideStyle]}>
        <Text style={style} numberOfLines={1}>
          {text}
        </Text>
      </Animated.View>
    </View>
  );
}
