// Sizes of the map's item-count badge and the "still in the van" ring around
// it. Pure (no React), shared by the badge and the label layout.

export const RING_GAP = 3; // from the badge's edge to the ring's middle
export const RING_WIDTH = 2.5;

// How much further a ringed badge reaches than a plain one, for the label
// layout to keep the zone's name clear of it.
export const BADGE_RING_EXTRA = RING_GAP + RING_WIDTH / 2 + 1;

export function badgeRadius(count: number): number {
  return count >= 100 ? 11 : count >= 10 ? 9 : 7.5;
}

// The ring shows only while some of the zone is out.
export function hasOutRing(pieces: number | undefined, outPieces: number | undefined): boolean {
  return !!pieces && !!outPieces && outPieces > 0;
}
