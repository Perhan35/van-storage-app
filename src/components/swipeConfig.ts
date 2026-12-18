// How every swipeable item row reacts to a finger: the zone list, search
// results and the out-of-van list all share it, so the gesture feels the same
// everywhere.
//
// The library defaults were too eager, mostly felt on Android:
// - The row took the touch after only 10px sideways, and nothing makes it give
//   up on a vertical move. A slightly slanted scroll grabbed the row instead,
//   which stopped the list dead (the stutter) or swiped the item by mistake.
//   Android's list starts scrolling after about 8dp up or down, so asking for
//   28 sideways leaves a slanted scroll to the list.
// - Letting go past half the button (32px) committed the action, and a quick
//   flick adds its speed on top, so a few px could take an item out. Friction
//   plus a threshold of a whole button asks for a real, deliberate swipe.

export const SWIPE_ACTION_WIDTH = 64;

export const SWIPE_DRAG_OFFSET = 28;

// Rows with nothing to reveal on the left: past any real swipe, so the row's
// own gesture never starts rightward and the touch falls through to the
// stack's swipe-back gesture instead.
export const DISABLE_RIGHTWARD_DRAG = 100000;

export const swipeableFeel = {
  friction: 1.5,
  leftThreshold: SWIPE_ACTION_WIDTH,
  rightThreshold: SWIPE_ACTION_WIDTH,
  dragOffsetFromRight: -SWIPE_DRAG_OFFSET,
  overshootRight: false,
} as const;

// For a row that has a left action (checklist zones): the same feel.
export function dragOffsetFromLeft(hasLeftAction: boolean): number {
  return hasLeftAction ? SWIPE_DRAG_OFFSET : DISABLE_RIGHTWARD_DRAG;
}
