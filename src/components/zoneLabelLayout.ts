import type { Zone, ZoneWithCount } from "../db/database";
import { BADGE_RING_EXTRA, badgeRadius, hasOutRing } from "./badgeGeometry";

// Where a zone's name and item-count badge go. Pure (no React), so the
// animated zone and the still one lay out identically.

export type ZoneRect = Pick<Zone["geometry"], "x" | "y" | "w" | "h">;

const FONT_SIZES = [11, 10, 9, 8] as const;
const CHAR_WIDTH_RATIO = 0.58;
const LINE_HEIGHT_RATIO = 1.18;

type FitResult = {
  lines: string[];
  fontSize: number;
  lineHeight: number;
};

function tryWrapNoBreak(text: string, maxChars: number): string[] | null {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (word.length > maxChars) return null;
    const test = current ? `${current} ${word}` : word;
    if (test.length <= maxChars) {
      current = test;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function wrapWithTruncate(
  text: string,
  maxChars: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  const flush = () => {
    if (current) {
      lines.push(current);
      current = "";
    }
  };
  for (const word of words) {
    if (word.length > maxChars) {
      flush();
      let rest = word;
      while (rest.length > maxChars) {
        lines.push(rest.slice(0, maxChars));
        rest = rest.slice(maxChars);
      }
      current = rest;
      continue;
    }
    const test = current ? `${current} ${word}` : word;
    if (test.length <= maxChars) {
      current = test;
    } else {
      flush();
      current = word;
    }
  }
  flush();
  if (lines.length > maxLines) {
    const truncated = lines.slice(0, maxLines);
    const last = truncated[maxLines - 1];
    truncated[maxLines - 1] =
      last.length > maxChars - 1
        ? last.slice(0, Math.max(maxChars - 1, 1)) + "…"
        : last + "…";
    return truncated;
  }
  return lines;
}

function fitText(
  text: string,
  maxWidth: number,
  maxHeight: number
): FitResult {
  for (const fontSize of FONT_SIZES) {
    const charWidth = fontSize * CHAR_WIDTH_RATIO;
    const lineHeight = fontSize * LINE_HEIGHT_RATIO;
    const maxChars = Math.floor(maxWidth / charWidth);
    const maxLines = Math.max(Math.floor(maxHeight / lineHeight), 1);
    if (maxChars < 2) continue;
    const lines = tryWrapNoBreak(text, maxChars);
    if (lines && lines.length <= maxLines) {
      return { lines, fontSize, lineHeight };
    }
  }
  const fontSize = FONT_SIZES[FONT_SIZES.length - 1];
  const charWidth = fontSize * CHAR_WIDTH_RATIO;
  const lineHeight = fontSize * LINE_HEIGHT_RATIO;
  const maxChars = Math.max(Math.floor(maxWidth / charWidth), 2);
  const maxLines = Math.max(Math.floor(maxHeight / lineHeight), 1);
  return {
    lines: wrapWithTruncate(text, maxChars, maxLines),
    fontSize,
    lineHeight,
  };
}

export type ZoneLabelLayout = {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  textCx: number;
  textCy: number;
  firstBaselineY: number;
  rotation: number;
  badgeCx: number;
  badgeCy: number;
};

type TextLayout = Omit<ZoneLabelLayout, "badgeCx" | "badgeCy">;

// Gap between the badge and the edge it hugs.
const BADGE_MARGIN = 2;
// The badge's white ring, drawn outside its radius.
const BADGE_RING = 1;
const TEXT_PADDING = 5;
// Smallest free area worth moving a name into.
const MIN_TEXT_RECT = 18;
// How many of the largest free areas are tried for the name.
const MAX_TEXT_CANDIDATES = 12;

function overlaps(a: ZoneRect, b: ZoneRect): boolean {
  return (
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  );
}

// For each zone, the zones drawn over it: zones paint in array order, so those
// are the later ones that overlap it. Zones with nothing on top are left out.
export function zonesOnTop(zones: Zone[]): Map<string, ZoneRect[]> {
  const map = new Map<string, ZoneRect[]>();
  zones.forEach((zone, i) => {
    const covers: ZoneRect[] = [];
    for (let j = i + 1; j < zones.length; j++) {
      if (overlaps(zone.geometry, zones[j].geometry)) covers.push(zones[j].geometry);
    }
    if (covers.length > 0) map.set(zone.id, covers);
  });
  return map;
}

function badgeBox(cx: number, cy: number, radius: number): ZoneRect {
  const r = radius + BADGE_RING;
  return { x: cx - r, y: cy - r, w: r * 2, h: r * 2 };
}

// The badge hugs the top-right corner. When another zone covers that corner it
// slides down the right side to just below that zone; if there's no room left
// there, it goes to the left of it instead, as high up as possible.
function placeBadge(zone: ZoneRect, radius: number, covers: ZoneRect[]) {
  const inset = radius + BADGE_MARGIN;
  const corner = { cx: zone.x + zone.w - inset, cy: zone.y + inset };
  const blockers = (cx: number, cy: number) =>
    covers.filter((c) => overlaps(badgeBox(cx, cy, radius), c));

  // Each step clears every zone in the way, so these loops always advance.
  let cy = corner.cy;
  while (cy === corner.cy || cy + inset <= zone.y + zone.h) {
    const hit = blockers(corner.cx, cy);
    if (hit.length === 0) return { cx: corner.cx, cy };
    cy = Math.max(...hit.map((c) => c.y + c.h)) + inset;
  }

  const rows = [corner.cy, ...covers.map((c) => c.y + c.h + inset)]
    .filter((row) => row >= corner.cy && row + inset <= zone.y + zone.h)
    .sort((a, b) => a - b);
  for (const row of rows) {
    let cx = corner.cx;
    while (cx - inset >= zone.x) {
      const hit = blockers(cx, row);
      if (hit.length === 0) return { cx, cy: row };
      cx = Math.min(...hit.map((c) => c.x)) - inset;
    }
  }

  // Nothing of the zone is visible enough to hold it.
  return corner;
}

// Wraps and centers the name in an area, keeping `badgeFootprint` free for a
// badge in its top-right corner (0 when the area has none).
function layoutText(name: string, area: ZoneRect, badgeFootprint: number): TextLayout {
  const { x, y, w, h } = area;

  // Hybrid orientation: rotate 90° (reading bottom-to-top) when the area is
  // clearly portrait. Threshold avoids flipping near-square zones.
  const useVertical = h > w * 1.3;

  let textMaxWidth: number;
  let textMaxHeight: number;
  let textCx: number;
  let textCy: number;
  let rotation = 0;

  if (useVertical) {
    // After -90° rotation, the reading axis follows the zone height.
    // Reserve a notch at the "top end" of the reading direction (zone top)
    // so the label clears the badge corner.
    textMaxWidth = h - TEXT_PADDING * 2 - badgeFootprint;
    textMaxHeight = w - TEXT_PADDING * 2;
    rotation = -90;
    // Shift the center down by half the reserved notch so the rotated text
    // sits below the badge instead of being globally centered.
    textCx = x + w / 2;
    textCy = y + h / 2 + badgeFootprint / 2;
  } else {
    // Horizontal: reserve on the right for the badge.
    const leftEdge = x + TEXT_PADDING;
    const rightEdge = x + w - TEXT_PADDING - badgeFootprint;
    textMaxWidth = Math.max(rightEdge - leftEdge, 16);
    textMaxHeight = h - TEXT_PADDING * 2;
    textCx = (leftEdge + rightEdge) / 2;
    textCy = y + h / 2;
  }

  const { lines, fontSize, lineHeight } = fitText(name, textMaxWidth, textMaxHeight);

  // Center the multi-line block on (textCx, textCy). For SVG text the y
  // coordinate is the baseline of the first line.
  const textBlockHeight = lines.length * lineHeight;
  const firstBaselineY = textCy - textBlockHeight / 2 + fontSize * 0.85;

  return { lines, fontSize, lineHeight, textCx, textCy, firstBaselineY, rotation };
}

// The (estimated) area the drawn name takes up.
function textBox(text: TextLayout): ZoneRect {
  const length =
    Math.max(...text.lines.map((l) => l.length)) * text.fontSize * CHAR_WIDTH_RATIO;
  const thickness = text.lines.length * text.lineHeight;
  const w = text.rotation === 0 ? length : thickness;
  const h = text.rotation === 0 ? thickness : length;
  return { x: text.textCx - w / 2, y: text.textCy - h / 2, w, h };
}

// The rectangles of `zone` left free by `obstacles`, largest first: for every
// horizontal band between two obstacle edges, the gaps between the obstacles
// that reach into it.
function freeRects(zone: ZoneRect, obstacles: ZoneRect[]): ZoneRect[] {
  const right = zone.x + zone.w;
  const bottom = zone.y + zone.h;
  const ys = [...new Set([zone.y, bottom, ...obstacles.flatMap((o) => [o.y, o.y + o.h])])]
    .filter((v) => v >= zone.y && v <= bottom)
    .sort((a, b) => a - b);
  const found: ZoneRect[] = [];
  for (let i = 0; i < ys.length; i++) {
    for (let j = i + 1; j < ys.length; j++) {
      const y = ys[i];
      const h = ys[j] - y;
      if (h < MIN_TEXT_RECT) continue;
      const inBand = obstacles
        .filter((o) => o.y < ys[j] && o.y + o.h > y)
        .sort((a, b) => a.x - b.x);
      let x = zone.x;
      for (const o of [...inBand, { x: right, y, w: 0, h }]) {
        const w = Math.min(o.x, right) - x;
        if (w >= MIN_TEXT_RECT) found.push({ x, y, w, h });
        x = Math.max(x, o.x + o.w);
      }
    }
  }
  return found.sort((a, b) => b.w * b.h - a.w * a.h);
}

export function zoneLabelLayout(zone: ZoneWithCount, covers: ZoneRect[]): ZoneLabelLayout {
  const area = zone.geometry;
  const count = zone.item_count;
  const radius =
    badgeRadius(count) +
    (hasOutRing(zone.piece_count, zone.out_piece_count) ? BADGE_RING_EXTRA : 0);
  const badge = placeBadge(area, radius, count > 0 ? covers : []);
  const badgeFootprint = count > 0 ? radius * 2 + BADGE_MARGIN : 0;

  let text = layoutText(zone.name, area, badgeFootprint);
  const obstacles =
    count > 0 ? [...covers, badgeBox(badge.cx, badge.cy, radius)] : covers;
  const usual = textBox(text);
  if (covers.length > 0 && obstacles.some((o) => overlaps(usual, o))) {
    // The name would be hidden: move it to the visible area where it reads
    // best — whole rather than cut, then largest font, then most room.
    const whole = (t: TextLayout) => t.lines.join(" ") === zone.name.split(/\s+/).join(" ");
    const score = (t: TextLayout) => (whole(t) ? 100 : 0) + t.fontSize;
    let best: TextLayout | null = null;
    for (const rect of freeRects(area, obstacles).slice(0, MAX_TEXT_CANDIDATES)) {
      const candidate = layoutText(zone.name, rect, 0);
      if (!best || score(candidate) > score(best)) best = candidate;
    }
    if (best) text = best;
  }

  return { ...text, badgeCx: badge.cx, badgeCy: badge.cy };
}
