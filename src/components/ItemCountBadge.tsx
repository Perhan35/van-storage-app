import React from "react";
import { Circle, Text as SvgText, G } from "react-native-svg";
import { BADGE_RING_EXTRA, RING_GAP, RING_WIDTH, badgeRadius, hasOutRing } from "./badgeGeometry";

type Props = {
  cx: number;
  cy: number;
  count: number;
  // Pieces in the zone and how many of them are out of the van. While some
  // are out, a ring around the badge shows the share still inside: full when
  // everything is in, empty (grey only) when everything is out.
  pieces?: number;
  outPieces?: number;
};

const BADGE_RED = "#D32F2F";
const RING_TRACK = "#BDBDBD";

export function ItemCountBadge({ cx, cy, count, pieces, outPieces }: Props) {
  if (count === 0) return null;
  const radius = badgeRadius(count);
  const fontSize = count >= 100 ? 9 : 10;
  const ringed = hasOutRing(pieces, outPieces);
  const ringRadius = radius + RING_GAP;
  const circumference = 2 * Math.PI * ringRadius;
  const inShare = ringed ? Math.max(0, (pieces! - outPieces!) / pieces!) : 0;
  return (
    <G>
      {ringed && (
        <>
          <Circle cx={cx} cy={cy} r={radius + BADGE_RING_EXTRA} fill="#FFFFFF" opacity={0.9} />
          <Circle
            cx={cx}
            cy={cy}
            r={ringRadius}
            fill="none"
            stroke={RING_TRACK}
            strokeWidth={RING_WIDTH}
          />
          {inShare > 0 && (
            <Circle
              cx={cx}
              cy={cy}
              r={ringRadius}
              fill="none"
              stroke={BADGE_RED}
              strokeWidth={RING_WIDTH}
              strokeDasharray={`${circumference * inShare} ${circumference}`}
              // Starts at the top and runs clockwise, like a clock hand.
              transform={`rotate(-90 ${cx} ${cy})`}
            />
          )}
        </>
      )}
      <Circle cx={cx} cy={cy} r={radius + 1} fill="#FFFFFF" opacity={0.9} />
      <Circle cx={cx} cy={cy} r={radius} fill={BADGE_RED} />
      <SvgText
        x={cx}
        y={cy + fontSize / 3}
        textAnchor="middle"
        fill="white"
        fontSize={fontSize}
        fontWeight="bold"
      >
        {count}
      </SvgText>
    </G>
  );
}
