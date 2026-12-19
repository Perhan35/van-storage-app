import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import qrcode from "qrcode-generator";
import { useKeepAwake } from "expo-keep-awake";
import { useTranslation } from "react-i18next";

const SIZE = 264;
// The empty edge a camera needs around the code, in squares.
const QUIET = 4;

// Black on white in the dark theme too: many cameras can't read it the other
// way round.
export function QrCode({ text }: { text: string }) {
  const { t } = useTranslation();
  useKeepAwake();
  const { count, path } = useMemo(() => draw(text), [text]);
  const full = count + 2 * QUIET;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={t("loan.qr_label")} style={styles.card}>
      <Svg width={SIZE} height={SIZE} viewBox={`${-QUIET} ${-QUIET} ${full} ${full}`}>
        <Path d={path} fill="#000000" />
      </Svg>
    </View>
  );
}

function draw(text: string): { count: number; path: string } {
  // 0: as small as the text allows.
  const code = qrcode(0, "M");
  code.addData(text, "Alphanumeric");
  code.make();
  const count = code.getModuleCount();
  let path = "";
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (!code.isDark(row, col)) continue;
      // One shape per run of squares: side by side, they would show a seam.
      const from = col;
      while (col + 1 < count && code.isDark(row, col + 1)) col++;
      path += `M${from} ${row}h${col - from + 1}v1h-${col - from + 1}z`;
    }
  }
  return { count, path };
}

const styles = StyleSheet.create({
  card: { alignSelf: "center", backgroundColor: "#FFFFFF", borderRadius: 24, overflow: "hidden" },
});
