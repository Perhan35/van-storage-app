import React from "react";
import { StyleSheet, View } from "react-native";
import { useAppTheme } from "../theme/useAppTheme";

/**
 * The bubble behind the map header's buttons on Android, after the glass one
 * iOS 26+ draws by itself. Fills its parent, behind what comes after it, and
 * draws nothing on the other platforms.
 */
export function HeaderBubble() {
  const { palette } = useAppTheme();
  if (palette.headerIconsBackground === "transparent") return null;
  return (
    <View
      pointerEvents="none"
      style={[
        styles.bubble,
        {
          backgroundColor: palette.headerIconsBackground,
          borderColor: palette.headerIconsRim,
        },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  bubble: {
    ...StyleSheet.absoluteFill,
    // Half of the tallest button (30px icon + Paper's padding): fully round
    // ends at every size.
    borderRadius: 23,
    borderWidth: 1.5,
  },
});
