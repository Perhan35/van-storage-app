import React from "react";
import { View, StyleSheet } from "react-native";
import { Text } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { useAppTheme } from "../theme/useAppTheme";
import type { Item } from "../db/database";
import { outCountOf } from "../utils/outOfVan";

type Props = {
  item: Pick<Item, "out_of_van" | "out_count" | "quantity">;
  fontSize?: number;
};

// One segment per piece up to this many; past it, one continuous bar.
const MAX_SEGMENTS = 10;

// "▮▮▮▯▯ 2 sortis sur 5": red is what is still in the van, grey what is out,
// the same reading as the ring around a zone's badge on the map.
export function OutPiecesBar({ item, fontSize }: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const total = Math.max(1, item.quantity);
  const out = outCountOf(item);
  const inside = total - out;
  const label = t("out.some_out", { count: out, total });
  const outColor = palette.onSurfaceVariant;

  return (
    <View style={styles.row} accessible accessibilityLabel={label}>
      {total <= MAX_SEGMENTS ? (
        <View style={styles.segments}>
          {Array.from({ length: total }, (_, i) => (
            <View
              key={i}
              style={[
                styles.segment,
                i < inside
                  ? { backgroundColor: palette.danger }
                  : { backgroundColor: outColor, opacity: OUT_OPACITY },
              ]}
            />
          ))}
        </View>
      ) : (
        <View style={styles.track}>
          <View style={[StyleSheet.absoluteFill, { backgroundColor: outColor, opacity: OUT_OPACITY }]} />
          <View
            style={[styles.fill, { width: `${(inside / total) * 100}%`, backgroundColor: palette.danger }]}
          />
        </View>
      )}
      <Text style={{ color: palette.onSurfaceVariant, fontSize }}>{label}</Text>
    </View>
  );
}

// Grey of the out pieces: onSurfaceVariant toned down, so the red ones lead.
const OUT_OPACITY = 0.35;

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8, rowGap: 2, marginTop: 2 },
  segments: { flexDirection: "row", gap: 3 },
  segment: { width: 10, height: 6, borderRadius: 3 },
  track: { width: 90, height: 6, borderRadius: 3, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 3 },
});
