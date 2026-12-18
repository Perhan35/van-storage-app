import React from "react";
import { View, StyleSheet, Pressable } from "react-native";
import ReanimatedSwipeable, {
  SwipeableMethods,
  SwipeDirection,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, {
  useAnimatedStyle,
  interpolate,
  Extrapolation,
  SharedValue,
} from "react-native-reanimated";
import { List, IconButton } from "react-native-paper";
import { Text } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { useAppTheme } from "../theme/useAppTheme";
import { Tag } from "../db/database";
import { SearchResultItem, parentPath } from "../db/repository";
import { SeasonBadge } from "./SeasonBadge";
import { expirationIconColor } from "./expirationIcon";
import { getExpirationStatus } from "../utils/expiration";
import { formatExpiration } from "../utils/date";
import { triggerHaptic } from "../utils/haptics";
import { AnimatedCheckRow } from "./AnimatedCheckRow";
import { AnimatedOutOfVanRow } from "./AnimatedOutOfVanRow";
import { titleWithTags } from "./TagDisc";
import { dragOffsetFromLeft, swipeableFeel, SWIPE_ACTION_WIDTH } from "./swipeConfig";
import { isPartlyOut, outCountOf } from "../utils/outOfVan";

const ACTION_WIDTH = SWIPE_ACTION_WIDTH;

// Slides the action button in from its edge as the row is swiped open.
// `translation` mirrors the legacy Swipeable's `drag` value: positive while
// revealing a left action, negative while revealing a right action.
function SwipeActionButton({
  translation,
  side,
  backgroundColor,
  icon,
  onPress,
}: {
  translation: SharedValue<number>;
  side: "left" | "right";
  backgroundColor: string;
  icon: string;
  onPress: () => void;
}) {
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateX:
          side === "left"
            ? interpolate(
                translation.value,
                [0, ACTION_WIDTH],
                [-ACTION_WIDTH, 0],
                Extrapolation.CLAMP
              )
            : interpolate(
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
  item: SearchResultItem;
  // Those of the groups it is in included: the row shows up without them.
  tags: Tag[];
  // Global search (opened from the all-locations overview) prefixes each
  // row's zone line with the location name, since results can span more
  // than one location.
  isGlobalView: boolean;
  onToggleChecked: (item: SearchResultItem) => void;
  onToggleOutOfVan: (item: SearchResultItem) => void;
  onPressItem: (item: SearchResultItem) => void;
  onLongPressItem: (item: SearchResultItem) => void;
  // The "×4" badge, as in the zone list.
  onOpenQuantity: (item: SearchResultItem) => void;
  onSwipeableRef: (itemId: string, ref: SwipeableMethods | null) => void;
};

// One row of the search results list, memoized for the same reason as
// zone/[id].tsx's ItemRow: without it, every row rebuilt its swipeable +
// animated wrappers on every keystroke-driven results refresh, even for rows
// whose data didn't change.
function SearchResultRowInner({
  item,
  tags,
  isGlobalView,
  onToggleChecked,
  onToggleOutOfVan,
  onPressItem,
  onLongPressItem,
  onOpenQuantity,
  onSwipeableRef,
}: Props) {
  const { t, i18n } = useTranslation();
  const { palette } = useAppTheme();
  const titleStyle = item.checked
    ? { color: palette.onSurfaceVariant, textDecorationLine: "line-through" as const }
    : undefined;

  return (
    <ReanimatedSwipeable
      ref={(ref) => onSwipeableRef(item.id, ref)}
      {...swipeableFeel}
      // Outside a checklist there is nothing to reveal on the left: without
      // this a rightward drag opened an empty panel that stayed open.
      dragOffsetFromLeft={dragOffsetFromLeft(!!item.zone_checklist)}
      onSwipeableOpen={(direction) => {
        // ReanimatedSwipeable's SwipeDirection is inverted relative to the
        // legacy Swipeable: LEFT means the row moved left, revealing the
        // *right* actions panel (out-of-van), and RIGHT reveals the left
        // actions panel (checked).
        if (direction === SwipeDirection.LEFT) onToggleOutOfVan(item);
        else if (direction === SwipeDirection.RIGHT) onToggleChecked(item);
      }}
      renderLeftActions={
        item.zone_checklist
          ? (_progress, translation) => (
              <SwipeActionButton
                translation={translation}
                side="left"
                backgroundColor={palette.primary}
                icon={item.checked ? "checkbox-blank-outline" : "check-bold"}
                onPress={() => onToggleChecked(item)}
              />
            )
          : undefined
      }
      renderRightActions={(_progress, translation) => (
        <SwipeActionButton
          translation={translation}
          side="right"
          backgroundColor={item.out_of_van ? palette.success : palette.danger}
          icon={item.out_of_van ? item.location_icon : "export"}
          onPress={() => onToggleOutOfVan(item)}
        />
      )}
    >
      <AnimatedOutOfVanRow
        outOfVan={!!item.out_of_van}
        outColor={palette.danger}
        inColor={palette.success}
        outIcon="export"
        inIcon={item.location_icon}
      >
        <AnimatedCheckRow checked={!!item.checked}>
          <List.Item
            title={titleWithTags(item.name, tags, titleStyle)}
            description={(props) => {
              const location = isGlobalView ? `${item.location_name} • ` : "";
              // Where it is stored: "Salle de bain › Trousse de toilette".
              const place = [item.zone_name, ...parentPath(item)].join(" › ");
              const outLabel = isPartlyOut(item)
                ? t("out.some_out", { count: outCountOf(item), total: item.quantity })
                : t("search.out_of_van");
              const zoneLine = item.out_of_van
                ? `📍 ${location}${place} • ${outLabel}`
                : `📍 ${location}${place}`;
              return (
                <View>
                  <Text style={{ color: props.color, fontSize: props.fontSize }}>{zoneLine}</Text>
                  {!!item.expiration_date && (
                    <Text
                      style={{
                        color: expirationIconColor(
                          getExpirationStatus(item.expiration_date, item.reminder_days),
                          palette
                        ),
                        fontSize: props.fontSize,
                      }}
                    >
                      {t("zone.expires_on", {
                        date: formatExpiration(item.expiration_date, i18n.language),
                      })}
                    </Text>
                  )}
                </View>
              );
            }}
            onPress={() => onPressItem(item)}
            onLongPress={() => {
              triggerHaptic();
              onLongPressItem(item);
            }}
            titleStyle={titleStyle}
            left={(props) => {
              return (
                <View style={styles.itemIcons}>
                  <List.Icon
                    {...props}
                    icon={item.out_of_van ? "export" : item.location_icon}
                    color={item.out_of_van ? palette.danger : undefined}
                  />
                  {item.season !== "none" && (
                    <View style={styles.seasonSlot}>
                      <SeasonBadge season={item.season} size={24} />
                    </View>
                  )}
                </View>
              );
            }}
            right={
              // Same rule as the zone list: one of a thing needs no number,
              // unless its quantity is being watched.
              item.quantity !== 1 || item.min_quantity !== null
                ? () => (
                    <Pressable
                      onPress={() => onOpenQuantity(item)}
                      hitSlop={8}
                      style={styles.quantityButton}
                      accessibilityRole="button"
                      accessibilityLabel={t("zone.quantity_change", {
                        name: item.name,
                        quantity: item.quantity,
                      })}
                    >
                      <Text
                        variant="labelLarge"
                        style={[
                          styles.quantityChip,
                          { borderColor: palette.kitAction, color: palette.kitAction },
                        ]}
                      >
                        ×{item.quantity}
                      </Text>
                    </Pressable>
                  )
                : undefined
            }
          />
        </AnimatedCheckRow>
      </AnimatedOutOfVanRow>
    </ReanimatedSwipeable>
  );
}

export const SearchResultRow = React.memo(SearchResultRowInner);

const styles = StyleSheet.create({
  itemIcons: { flexDirection: "row" },
  seasonSlot: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  quantityButton: { justifyContent: "center" },
  quantityChip: {
    minWidth: 40,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1.5,
    borderRadius: 16,
    overflow: "hidden",
    textAlign: "center",
    fontWeight: "700",
  },
  swipeAction: {
    width: ACTION_WIDTH,
    justifyContent: "center",
    alignItems: "center",
  },
});
