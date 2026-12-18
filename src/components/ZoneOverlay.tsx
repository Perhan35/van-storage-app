import React, { useEffect, useMemo, useRef } from "react";
import { Rect, G, Text as SvgText, TSpan } from "react-native-svg";
import Animated, {
  useSharedValue,
  useAnimatedProps,
  withRepeat,
  withTiming,
  cancelAnimation,
} from "react-native-reanimated";
import { ItemCountBadge } from "./ItemCountBadge";
import { ZoneWithCount } from "../db/database";
import { ZoneLabelLayout, ZoneRect, zoneLabelLayout } from "./zoneLabelLayout";
import { DEFAULT_FILL_OPACITY } from "../db/repository";
import { DEFAULT_ZONE_COLOR, getReadableTextColor } from "../utils/color";
import { useAppTheme } from "../theme/useAppTheme";
import { lightPalette, darkPalette } from "../theme/palette";

const AnimatedRect = Animated.createAnimatedComponent(Rect);

// Fallback for zones with a missing/empty color; react-native-svg rejects "".

type Props = {
  zone: ZoneWithCount;
  highlighted: boolean;
  dimmed: boolean;
  // Zones drawn over this one (see zonesOnTop); the label steps around them.
  covers: ZoneRect[];
  // Zone editing: draw the dashed "editable" outline (see EditDashOutline).
  editing?: boolean;
};

// The dashed outline zone editing puts on every zone. It used to be a dashed
// RN border on ZoneEditOverlay's body, but iOS draws non-solid borders into a
// bitmap, which the zoomed canvas then magnified into blocky dashes; drawn
// here it's part of the SVG, which the sharp layer redraws at screen
// resolution. Same look as that border: 2 wide, dash = gap = 3x width (RN's
// pattern), inset so it sits inside the edge like a border does.
function EditDashOutline({ geometry, color }: { geometry: ZoneWithCount["geometry"]; color: string }) {
  const { x, y, w, h } = geometry;
  return (
    <Rect
      x={x + 1}
      y={y + 1}
      width={Math.max(w - 2, 0)}
      height={Math.max(h - 2, 0)}
      rx={7}
      ry={7}
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeDasharray="6 6"
    />
  );
}

function ZoneLabel({
  label,
  color,
  count,
  pieces,
  outPieces,
}: {
  label: ZoneLabelLayout;
  color: string;
  count: number;
  pieces: number;
  outPieces: number;
}) {
  const { lines, fontSize, lineHeight, textCx, textCy, firstBaselineY, rotation } = label;
  return (
    <>
      <SvgText
        x={textCx}
        y={firstBaselineY}
        textAnchor="middle"
        fill={color}
        fontSize={fontSize}
        fontWeight="600"
        transform={
          rotation !== 0
            ? `rotate(${rotation} ${textCx} ${textCy})`
            : undefined
        }
      >
        {lines.map((line, i) => (
          <TSpan key={i} x={textCx} dy={i === 0 ? 0 : lineHeight}>
            {line}
          </TSpan>
        ))}
      </SvgText>
      <ItemCountBadge
        cx={label.badgeCx}
        cy={label.badgeCy}
        count={count}
        pieces={pieces}
        outPieces={outPieces}
      />
    </>
  );
}

function ZoneOverlayInner({ zone, highlighted, dimmed, covers, editing }: Props) {
  const { isDark } = useAppTheme();
  const { x, y, w, h } = zone.geometry;

  const zoneColor = zone.color || DEFAULT_ZONE_COLOR;
  const restOpacity = zone.fill_opacity ?? DEFAULT_FILL_OPACITY;
  const opacity = useSharedValue(restOpacity);
  const strokeWidth = useSharedValue(1.5);
  const strokeOpacity = useSharedValue(1);

  // The shared values above already start at rest. Without this, mounting a
  // zone at rest ran the "back to rest" branch below anyway: three 300 ms
  // timings from each value to itself. Invisible, but with two dozen zones that
  // was 60 animations pushing SVG prop updates every frame — on app start and,
  // worse, on every van opening, right on top of the opening flight.
  const isFirstRun = useRef(true);

  useEffect(() => {
    if (isFirstRun.current) {
      isFirstRun.current = false;
      if (!highlighted && !dimmed) return;
    }
    if (highlighted) {
      opacity.value = withRepeat(withTiming(1, { duration: 350 }), -1, true);
      strokeWidth.value = withRepeat(
        withTiming(6, { duration: 350 }),
        -1,
        true
      );
      strokeOpacity.value = withTiming(1, { duration: 200 });
    } else if (dimmed) {
      cancelAnimation(opacity);
      cancelAnimation(strokeWidth);
      opacity.value = withTiming(restOpacity * 0.15, { duration: 300 });
      strokeWidth.value = withTiming(1.5, { duration: 300 });
      strokeOpacity.value = withTiming(0.15, { duration: 300 });
    } else {
      cancelAnimation(opacity);
      cancelAnimation(strokeWidth);
      opacity.value = withTiming(restOpacity, { duration: 300 });
      strokeWidth.value = withTiming(1.5, { duration: 300 });
      strokeOpacity.value = withTiming(1, { duration: 300 });
    }
  }, [highlighted, dimmed, restOpacity]);

  const animatedProps = useAnimatedProps(() => ({
    opacity: opacity.value,
  }));

  const animatedStrokeProps = useAnimatedProps(() => ({
    strokeWidth: strokeWidth.value,
    opacity: strokeOpacity.value,
  }));

  // Word-wrapping tries up to 4 font sizes per call — worth memoizing since it
  // otherwise reran every time this component rendered, including renders
  // where the zone's name/size/count haven't actually changed (see the
  // React.memo below).
  const label = useMemo(
    () => zoneLabelLayout(zone, covers),
    // The ring around the badge takes more room: re-place when it comes or goes.
    [zone.name, x, y, w, h, zone.item_count, zone.out_piece_count > 0, covers]
  );
  const textColor = getReadableTextColor(
    zoneColor,
    restOpacity,
    isDark ? darkPalette.background : lightPalette.background
  );

  return (
    <G>
      <AnimatedRect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={8}
        ry={8}
        fill={zoneColor}
        animatedProps={animatedProps}
      />
      <AnimatedRect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={8}
        ry={8}
        fill="none"
        stroke={highlighted ? "#FFFFFF" : zoneColor}
        animatedProps={animatedStrokeProps}
      />
      <ZoneLabel
        label={label}
        color={textColor}
        count={zone.item_count}
        pieces={zone.piece_count}
        outPieces={zone.out_piece_count}
      />
      {editing && <EditDashOutline geometry={zone.geometry} color={zoneColor} />}
    </G>
  );
}

// Memoized: VanLayoutSVG renders one of these per zone, and re-renders for
// reasons that touch only one zone at a time (highlight/dim on select,
// geometry drag) or none of them (layout/gesture-only updates). Without this,
// every zone repeated the text-fit + animated-prop work above on every one of
// those renders.
export const ZoneOverlay = React.memo(ZoneOverlayInner);

// The zone exactly as ZoneOverlay draws it at rest, with no animation at all:
// no shared values, no animated props, no mount-time transitions. For short-
// lived copies of the plan (the edit-mode transition cover), where mounting
// two dozen animated zones — each one then running its three mount
// transitions on every frame — made entering edit mode visibly slow.
function StaticZoneOverlayInner({
  zone,
  covers,
  editing,
}: {
  zone: ZoneWithCount;
  covers: ZoneRect[];
  editing?: boolean;
}) {
  const { isDark } = useAppTheme();
  const { x, y, w, h } = zone.geometry;
  const zoneColor = zone.color || DEFAULT_ZONE_COLOR;
  const restOpacity = zone.fill_opacity ?? DEFAULT_FILL_OPACITY;
  const label = useMemo(
    () => zoneLabelLayout(zone, covers),
    // The ring around the badge takes more room: re-place when it comes or goes.
    [zone.name, x, y, w, h, zone.item_count, zone.out_piece_count > 0, covers]
  );
  const textColor = getReadableTextColor(
    zoneColor,
    restOpacity,
    isDark ? darkPalette.background : lightPalette.background
  );
  return (
    <G>
      <Rect x={x} y={y} width={w} height={h} rx={8} ry={8} fill={zoneColor} opacity={restOpacity} />
      <Rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={8}
        ry={8}
        fill="none"
        stroke={zoneColor}
        strokeWidth={1.5}
      />
      <ZoneLabel
        label={label}
        color={textColor}
        count={zone.item_count}
        pieces={zone.piece_count}
        outPieces={zone.out_piece_count}
      />
      {editing && <EditDashOutline geometry={zone.geometry} color={zoneColor} />}
    </G>
  );
}

export const StaticZoneOverlay = React.memo(StaticZoneOverlayInner);
