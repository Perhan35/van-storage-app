import React from "react";
import { View, StyleSheet } from "react-native";
import ReanimatedSwipeable, {
  SwipeableMethods,
  SwipeDirection,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, {
  Extrapolation,
  LinearTransition,
  SharedValue,
  SlideOutRight,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
} from "react-native-reanimated";
import { Icon, IconButton, List, Text } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../store/useAppStore";
import { useAppTheme } from "../theme/useAppTheme";
import { Tag } from "../db/database";
import { OutOfVanItem, parentPath } from "../db/repository";
import { seasonIconName } from "./seasonIcon";
import { SeasonBadge } from "./SeasonBadge";
import { triggerHaptic } from "../utils/haptics";
import { titleWithTags } from "./TagDisc";
import { swipeableFeel, SWIPE_ACTION_WIDTH, DISABLE_RIGHTWARD_DRAG } from "./swipeConfig";
import { showsOutPieces } from "../utils/outOfVan";
import { OutPiecesBar } from "./OutPiecesBar";

const ACTION_WIDTH = SWIPE_ACTION_WIDTH;

// Slides the action button in from its edge as the row is swiped open.
// Swiping left reveals it, matching the out-of-van toggle direction used
// elsewhere in the app (zone list, search results).
function SwipeActionButton({
  translation,
  backgroundColor,
  icon,
  onPress,
}: {
  translation: SharedValue<number>;
  backgroundColor: string;
  icon: string;
  onPress: () => void;
}) {
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateX: interpolate(
          translation.value,
          [-ACTION_WIDTH, 0],
          [0, ACTION_WIDTH],
          Extrapolation.CLAMP
        ),
      },
    ],
  }));

  return (
    <Animated.View style={[styles.swipeAction, { backgroundColor }, animatedStyle]}>
      <IconButton icon={icon} iconColor="#fff" size={26} onPress={onPress} />
    </Animated.View>
  );
}

type Props = {
  item: OutOfVanItem;
  // Those of the groups it is in included: the row shows up without them.
  tags: Tag[];
  isGlobalView: boolean;
  // Things taken out together with it (stored inside it).
  contentCount: number;
  onPutBack: (item: OutOfVanItem) => void;
  onLocate: (item: OutOfVanItem) => void;
  onLongPressItem: (item: OutOfVanItem) => void;
  onSwipeableRef: (itemId: string, ref: SwipeableMethods | null) => void;
};

// One row of the out-of-van list, memoized like ItemRow/SearchResultRow:
// without it, putting one item back rebuilt every other row's swipeable and
// exit/layout animation wrappers too.
function OutOfVanRowInner({
  item,
  tags,
  isGlobalView,
  contentCount,
  onPutBack,
  onLocate,
  onLongPressItem,
  onSwipeableRef,
}: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const leftHanded = useAppStore((s) => s.leftHanded);
  const reducedMotion = useReducedMotion();
  const seasonIcon = seasonIconName(item.season);
  const putBackButton = (
    <IconButton
      icon={item.location_icon}
      size={24}
      onPress={() => onPutBack(item)}
      style={leftHanded ? styles.putBackButtonLeft : styles.putBackButton}
      accessibilityLabel={t("zone.put_back")}
    />
  );

  return (
    <Animated.View
      exiting={reducedMotion ? undefined : SlideOutRight.duration(280)}
      layout={reducedMotion ? undefined : LinearTransition.duration(220)}
    >
      <ReanimatedSwipeable
        ref={(ref) => onSwipeableRef(item.id, ref)}
        {...swipeableFeel}
        // Nothing on the left: the touch goes to the swipe-back gesture.
        dragOffsetFromLeft={DISABLE_RIGHTWARD_DRAG}
        onSwipeableOpen={(direction) => {
          if (direction === SwipeDirection.LEFT) onPutBack(item);
        }}
        renderRightActions={(_progress, translation) => (
          <SwipeActionButton
            translation={translation}
            backgroundColor={palette.success}
            icon={item.location_icon}
            onPress={() => onPutBack(item)}
          />
        )}
      >
        <List.Item
          title={titleWithTags(item.name, tags)}
          description={(props) => (
            <View>
              <Text
                style={{ color: props.color, fontSize: props.fontSize }}
                // Two lines at most, as Paper does for a plain description.
                numberOfLines={2}
                ellipsizeMode={props.ellipsizeMode}
              >
                {[
                  `📍 ${isGlobalView ? `${item.location_name} • ` : ""}${[item.zone_name, ...parentPath(item)].join(" › ")}`,
                  seasonIcon ? t(`season.${item.season}`) : null,
                  contentCount > 0 ? t("out.content_count", { count: contentCount }) : null,
                  item.notes || null,
                ]
                  .filter(Boolean)
                  .join(" • ")}
              </Text>
              {/* Same as in the zone list: a segment per piece, red = still in. */}
              {showsOutPieces(item) && <OutPiecesBar item={item} fontSize={props.fontSize} />}
            </View>
          )}
          onPress={() => onLocate(item)}
          onLongPress={() => {
            triggerHaptic();
            onLongPressItem(item);
          }}
          // The season icon sits under the exit icon rather than beside it,
          // and the put-back button hugs the right edge: both leave the
          // title and the place more room.
          left={(props) => (
            <>
              {leftHanded && putBackButton}
              <View style={[props.style, styles.itemIcons, leftHanded && styles.afterButton]}>
                <Icon source="export" size={24} color={palette.danger} />
                {seasonIcon && (
                  // Same size as the exit icon: a smaller one, centered under
                  // it, started further right and looked out of line.
                  <SeasonBadge season={item.season} size={24} />
                )}
              </View>
            </>
          )}
          right={leftHanded ? undefined : () => putBackButton}
          style={leftHanded ? undefined : styles.listItem}
        />
      </ReanimatedSwipeable>
    </Animated.View>
  );
}

export const OutOfVanRow = React.memo(OutOfVanRowInner);

const styles = StyleSheet.create({
  // Fills the row's whole height and centers the icons in it, like the
  // put-back button on the right. Paper's own alignSelf "center" left them
  // level with the title on rows whose text runs over several lines.
  itemIcons: { alignSelf: "stretch", alignItems: "flex-start", justifyContent: "center", gap: 2 },
  // Paper's MD3 List.Item keeps 24px on the right, and IconButton its own 6px
  // margin: trimmed, as in the zone list (ItemRow).
  listItem: { paddingRight: 4 },
  putBackButton: { marginRight: 0 },
  putBackButtonLeft: { marginLeft: 4, marginRight: 0 },
  // The button in front of it already keeps it off the edge.
  afterButton: { marginLeft: 4 },
  swipeAction: {
    width: ACTION_WIDTH,
    justifyContent: "center",
    alignItems: "center",
  },
});
