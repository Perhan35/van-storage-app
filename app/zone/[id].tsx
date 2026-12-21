import React, { useEffect, useState, useCallback, useRef, useMemo } from "react";
import {
  BackHandler,
  View,
  StyleSheet,
  FlatList,
  Platform,
  useWindowDimensions,
} from "react-native";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, {
  LinearTransition,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useFocusEffect, useLocalSearchParams, useRouter, useNavigation } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Button,
  Text,
  IconButton,
  Divider,
  FAB,
} from "react-native-paper";
import { borrowedLoanOf, useAppStore } from "../../src/store/useAppStore";
import { listItemsForZone } from "../../src/db/repository";
import { Item } from "../../src/db/database";
import { DEFAULT_LOCATION_ICON } from "../../src/db/templates";
import { useTranslation } from "react-i18next";
import { useAppTheme } from "../../src/theme/useAppTheme";
import { getReadableTextColor } from "../../src/utils/color";
import { EditItemSheet } from "../../src/components/sheets/EditItemSheet";
import { ItemFormValues, ItemSheet } from "../../src/components/sheets/ItemSheet";
import { MoveToSheet, StoreInSheet } from "../../src/components/sheets/PickPlaceSheets";
import { QuantitySheet } from "../../src/components/sheets/QuantitySheet";
import { useOutOfVanMove } from "../../src/hooks/useOutOfVanMove";
import { TagItemsSheet } from "../../src/components/sheets/TagItemsSheet";
import { ZoneFormValues, ZoneSheet } from "../../src/components/sheets/ZoneSheet";
import { BigButton } from "../../src/components/sheets/base/SheetUI";
import { askConfirm, showToast } from "../../src/components/sheets/base/overlayStore";
import { ItemRow } from "../../src/components/ItemRow";
import { plusIcon, tagFabStyle } from "../../src/components/AddFab";
import { ContextMenu } from "../../src/components/ContextMenu";
import {
  ancestorsOf,
  applyChecked,
  canAddInto,
  childrenByParent,
  descendantsOf,
  indexById,
  isRoot,
  parentOptions,
} from "../../src/utils/itemTree";
import { shopReason, shopReasonText } from "../../src/utils/shopping";
import { askItemDeletion, runItemDeletion } from "../../src/utils/itemDeletion";
import { TagFilterBar } from "../../src/components/TagFilterBar";
import {
  EMPTY_TAGS,
  isTagFilterOn,
  matchesTagFilter,
  NO_TAG_FILTER,
  TagFilter,
} from "../../src/utils/tags";
import type { Tag } from "../../src/db/database";
import { loadExpandedItemIds, saveExpandedItemIds } from "../../src/utils/expandedItems";

// Rows slide to their new place, except on Android: the slide is the suspect
// for rows ignoring taps for seconds after adding something inside a group.
// Seen on an installed app only, never reproduced on a computer.
const ROW_TRANSITION =
  Platform.OS === "android" ? undefined : LinearTransition.duration(300);

// How long a freshly-checked item stays put before sliding to the bottom.
const MOVE_DELAY_MS = 1000;

const COMPLETED_HEADER_ID = "__completed_header__";

// The list holds the zone's items as a flattened tree (an open group is
// followed by what's inside it, indented), plus — in checklist zones — a
// single synthetic "Completed" divider.
type CompletedHeaderRow = { __header: true; id: string; count: number };
type ItemListRow = {
  id: string;
  item: Item;
  depth: number;
  // Things stored inside it, at any level (0 = not a group).
  contentCount: number;
  expanded: boolean;
};
type ListRow = ItemListRow | CompletedHeaderRow;

// iOS nav-bar geometry, used to size the custom header title to the space the
// bar button items leave free (see the headerTitle comment below): the native
// back button on the left, the header action buttons on the right.
//
// These are deliberate over-estimates. UIKit centers the title view in the
// free space, so a box *wider* than that space overhangs on both sides and
// slides back under the back button — the failure mode this went through
// several times. Erring high instead costs a few points of gap on the left,
// which is the harmless direction. BACK_BUTTON_WIDTH is the one to nudge if
// the title ever needs to sit tighter to the chevron: UIKit does not expose
// the real width, and on iOS 26 the back button is a circular "liquid glass"
// pill considerably wider than the old bare chevron.
const BACK_BUTTON_WIDTH = 80;
const HEADER_ICON_WIDTH = 44; // split + pencil, size 20
const RESET_ICON_WIDTH = 48; // reset checklist, default size
const HEADER_TRAILING_INSET = 12;
const DONE_BUTTON_WIDTH = 130; // "Terminé", while ticking items

export default function ZoneDetailScreen() {
  const { id, highlightItemId } = useLocalSearchParams<{ id: string; highlightItemId?: string }>();
  const router = useRouter();
  const navigation = useNavigation();
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const zones = useAppStore((s) => s.zones);
  const activeLocationIcon = useAppStore(
    (s) => s.locations.find((l) => l.id === s.activeLocationId)?.icon ?? DEFAULT_LOCATION_ICON
  );
  const isBorrowed = useAppStore((s) => !!borrowedLoanOf(s.loans, s.activeLocationId));
  const addItem = useAppStore((s) => s.addItem);
  const moveItem = useAppStore((s) => s.moveItem);
  const setItemParent = useAppStore((s) => s.setItemParent);
  const setItemChecked = useAppStore((s) => s.setItemChecked);
  const setItemQuantity = useAppStore((s) => s.setItemQuantity);
  const setItemToBuy = useAppStore((s) => s.setItemToBuy);
  const resetChecklist = useAppStore((s) => s.resetChecklist);
  const updateZone = useAppStore((s) => s.updateZone);
  const deleteZone = useAppStore((s) => s.deleteZone);
  const splitZone = useAppStore((s) => s.splitZone);
  const zoneColorFullScreen = useAppStore((s) => s.zoneColorFullScreen);
  const itemTags = useAppStore((s) => s.itemTags);
  const allTags = useAppStore((s) => s.tags);

  const [items, setItems] = useState<Item[]>([]);
  const [addItemVisible, setAddItemVisible] = useState(false);
  // Item the new one goes inside ("Ajouter dedans"), null from the "+" button.
  const [addParentId, setAddParentId] = useState<string | null>(null);
  // Item being stored inside another one ("Ranger dans…").
  const [storingItem, setStoringItem] = useState<Item | null>(null);
  // Groups (items with things inside) currently open. Closed by default;
  // remembered across visits (see utils/expandedItems).
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [expandedLoaded, setExpandedLoaded] = useState(false);
  const [editingItem, setEditingItem] = useState<Item | null>(null);
  // By id: the sheet edits the item live, so it has to follow the list.
  const [quantityItemId, setQuantityItemId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ item: Item; x: number; y: number } | null>(null);
  const [movingItem, setMovingItem] = useState<Item | null>(null);
  const [zoneEditVisible, setZoneEditVisible] = useState(false);
  // Items ticked to be tagged together, null outside of that mode.
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string> | null>(null);
  const [tagItemsVisible, setTagItemsVisible] = useState(false);
  // Tags the list is narrowed to. Starts empty on every visit.
  const [tagFilter, setTagFilter] = useState<TagFilter>(NO_TAG_FILTER);
  // Groups opened by hand while a filter is on. They start closed each time
  // the filter changes, whatever the usual open groups are.
  const [filterExpandedIds, setFilterExpandedIds] = useState<Set<string>>(new Set());
  // Height of the filter bar, and how far it has slid up out of view (0 = shown).
  const [filterBarHeight, setFilterBarHeight] = useState(0);
  const filterBarOffset = useSharedValue(0);
  const lastScrollY = useSharedValue(0);
  const swipeableRefs = useRef<Map<string, SwipeableMethods>>(new Map());
  // Items just checked linger in place (checked + struck through) for a beat
  // before sliding into the "Completed" section — these are the ids waiting
  // out that beat, plus the timers that release them.
  const [pendingMoveIds, setPendingMoveIds] = useState<Set<string>>(new Set());
  const moveTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const listRef = useRef<FlatList<ListRow>>(null);
  // Item deep-linked from elsewhere (e.g. the expiration overview) that
  // should be scrolled to and flashed once the list has it. Tracked
  // separately from the route param so it only fires once per navigation.
  const [highlightedItemId, setHighlightedItemId] = useState<string | null>(null);
  const highlightHandledRef = useRef<string | null>(null);

  useEffect(
    () => () => {
      moveTimers.current.forEach((timer) => clearTimeout(timer));
      moveTimers.current.clear();
    },
    []
  );

  const zone = zones.find((z) => z.id === id);
  // The header background is the zone's own color (solid, no blending), so
  // its tint must be derived from that color rather than the fixed app
  // palette.headerTint (always white) — otherwise text/icons disappear on
  // light zone colors.
  const zoneHeaderTint = zone ? getReadableTextColor(zone.color, 1) : palette.headerTint;

  const loadItems = useCallback(async () => {
    if (id) {
      const data = await listItemsForZone(id);
      setItems(data);
    }
  }, [id]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  useEffect(() => {
    let cancelled = false;
    loadExpandedItemIds()
      .then((ids) => {
        if (!cancelled) setExpandedIds(ids);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setExpandedLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Applies a change to the open groups and remembers it.
  const updateExpanded = useCallback((change: (prev: Set<string>) => Set<string>) => {
    setExpandedIds((prev) => {
      const next = change(prev);
      if (next !== prev) saveExpandedItemIds(next).catch(() => {});
      return next;
    });
  }, []);

  const handleToggleExpanded = useCallback(
    (item: Item) => {
      if (filteringRef.current) {
        setFilterExpandedIds((prev) => {
          const next = new Set(prev);
          if (next.has(item.id)) next.delete(item.id);
          else next.add(item.id);
          return next;
        });
        return;
      }
      updateExpanded((prev) => {
        const next = new Set(prev);
        if (next.has(item.id)) next.delete(item.id);
        else next.add(item.id);
        return next;
      });
    },
    [updateExpanded]
  );

  // Latest items, for callbacks that must stay stable (they're ItemRow props,
  // see the useCallback note further down) yet need the current tree.
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // Opens the given items and every group they sit in, so they're visible.
  // After a change to the items, call it once they are reloaded, with no await
  // in between: the list then moves once instead of twice in a row.
  const revealItems = useCallback(
    (ids: (string | null | undefined)[]) => {
      const byId = indexById(itemsRef.current);
      const toOpen: string[] = [];
      for (const id of ids) {
        if (!id) continue;
        toOpen.push(id, ...ancestorsOf(id, byId).map((a) => a.id));
      }
      if (toOpen.length === 0) return;
      updateExpanded((prev) => {
        if (toOpen.every((id) => prev.has(id))) return prev;
        const next = new Set(prev);
        toOpen.forEach((id) => next.add(id));
        return next;
      });
    },
    [updateExpanded]
  );

  const tree = useMemo(() => {
    const byId = indexById(items);
    const children = childrenByParent(items);
    const contentCounts = new Map<string, number>();
    for (const parentId of children.keys()) {
      contentCounts.set(parentId, descendantsOf(parentId, children).length);
    }
    return { byId, children, contentCounts };
  }, [items]);

  // The tags each item counts as having here: its own plus its groups'.
  const effectiveTags = useMemo(() => {
    const map = new Map<string, Tag[]>();
    for (const item of items) {
      const own = itemTags.get(item.id) ?? EMPTY_TAGS;
      const inherited = ancestorsOf(item.id, tree.byId).flatMap((a) => itemTags.get(a.id) ?? EMPTY_TAGS);
      if (inherited.length === 0) {
        map.set(item.id, own);
        continue;
      }
      const byId = new Map([...own, ...inherited].map((tag) => [tag.id, tag]));
      map.set(item.id, [...byId.values()].sort((a, b) => a.sort_order - b.sort_order));
    }
    return map;
  }, [items, itemTags, tree]);

  // What the bar offers: the tags something in this zone has, in the user's
  // order, and "Sans étiquette" only while some item has none.
  const zoneTags = useMemo(() => {
    const used = new Set<string>();
    let hasUntagged = false;
    for (const tags of effectiveTags.values()) {
      if (tags.length === 0) hasUntagged = true;
      for (const tag of tags) used.add(tag.id);
    }
    return { tags: allTags.filter((tag) => used.has(tag.id)), hasUntagged };
  }, [effectiveTags, allTags]);

  // The filter minus whatever the zone no longer has (a tag taken off the
  // last item, an item tagged).
  const activeFilter = useMemo<TagFilter>(() => {
    const ids = tagFilter.tagIds.filter((tagId) => zoneTags.tags.some((tag) => tag.id === tagId));
    return {
      tagIds: ids,
      all: tagFilter.all,
      untagged: tagFilter.untagged && zoneTags.hasUntagged,
    };
  }, [tagFilter, zoneTags]);
  const filtering = isTagFilterOn(activeFilter);
  const filteringRef = useRef(filtering);
  filteringRef.current = filtering;
  const showFilterBar = zoneTags.tags.length > 0;

  // With a filter on: the items that match, plus the groups they sit in.
  const visibleIds = useMemo(() => {
    if (!filtering) return null;
    const visible = new Set<string>();
    for (const item of items) {
      if (!matchesTagFilter(effectiveTags.get(item.id) ?? EMPTY_TAGS, activeFilter)) continue;
      visible.add(item.id);
      for (const a of ancestorsOf(item.id, tree.byId)) visible.add(a.id);
    }
    return visible;
  }, [filtering, items, effectiveTags, activeFilter, tree]);

  const handleChangeFilter = useCallback(
    (next: TagFilter) => {
      setTagFilter(next);
      setFilterExpandedIds(new Set());
      filterBarOffset.value = 0;
    },
    [filterBarOffset]
  );
  // A checked item counts as "done" (and sinks to the bottom) only once its
  // linger window has elapsed — while pending it keeps its active-list spot.
  const isDone = useCallback(
    (item: Item) => !!item.checked && !pendingMoveIds.has(item.id),
    [pendingMoveIds]
  );

  // Stable partition: active items keep their loaded order on top, done items
  // fall to the bottom (also keeping their relative order). Applied to each
  // set of siblings, so a group's checked contents sink within the group and
  // only a whole finished group drops into "Completed".
  const sortSiblings = useCallback(
    (list: Item[]) => {
      if (!zone?.checklist) return list;
      return list
        .map((item, index) => ({ item, index }))
        .sort((a, b) => {
          const rank = Number(isDone(a.item)) - Number(isDone(b.item));
          return rank !== 0 ? rank : a.index - b.index;
        })
        .map((entry) => entry.item);
    },
    [zone?.checklist, isDone]
  );

  const listData = useMemo<ListRow[]>(() => {
    const { byId, children, contentCounts } = tree;
    const rows: ListRow[] = [];
    const seen = new Set<string>();
    // With a filter on, only what matches (and the groups around it) is
    // listed, and the groups start closed.
    const shown = (item: Item) => !visibleIds || visibleIds.has(item.id);
    const openIds = visibleIds ? filterExpandedIds : expandedIds;
    const pushTree = (item: Item, depth: number) => {
      if (seen.has(item.id)) return;
      seen.add(item.id);
      const kids = (children.get(item.id) ?? []).filter(shown);
      const contentCount = visibleIds
        ? descendantsOf(item.id, children).filter(shown).length
        : contentCounts.get(item.id) ?? 0;
      const expanded = contentCount > 0 && openIds.has(item.id);
      rows.push({ id: item.id, item, depth, contentCount, expanded });
      if (!expanded) return;
      for (const child of sortSiblings(kids)) pushTree(child, depth + 1);
    };
    const roots = sortSiblings(items.filter((item) => isRoot(item, byId) && shown(item)));
    const firstDone = zone?.checklist ? roots.findIndex(isDone) : -1;
    roots.forEach((root, index) => {
      // Inject a "Completed" divider ahead of the first done group.
      if (index === firstDone) {
        rows.push({ __header: true, id: COMPLETED_HEADER_ID, count: roots.length - firstDone });
      }
      pushTree(root, 1);
    });
    return rows;
  }, [tree, items, expandedIds, filterExpandedIds, visibleIds, sortSiblings, zone?.checklist, isDone]);

  // Opens the groups a deep-linked item (search, expiration overview) sits
  // in, so the scroll below can find its row.
  useEffect(() => {
    if (!highlightItemId || !expandedLoaded || highlightHandledRef.current === highlightItemId) return;
    if (!tree.byId.has(highlightItemId)) return;
    revealItems(ancestorsOf(highlightItemId, tree.byId).map((a) => a.id));
  }, [highlightItemId, expandedLoaded, tree, revealItems]);

  useEffect(() => {
    if (!highlightItemId || highlightHandledRef.current === highlightItemId) return;
    const index = listData.findIndex((row) => !("__header" in row) && row.id === highlightItemId);
    // Not visible yet: its groups are still opening (see the effect above).
    if (index === -1) return;
    highlightHandledRef.current = highlightItemId;
    setHighlightedItemId(highlightItemId);
    const scrollTimer = setTimeout(() => {
      listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 });
    }, 100);
    return () => clearTimeout(scrollTimer);
  }, [highlightItemId, listData]);

  // useCallback'd (and moved above the setOptions effect below, which lists
  // them as deps) so that effect doesn't rebuild the header on every render —
  // a plain function here would get a new identity each time regardless of
  // whether anything the header shows actually changed.
  const handleResetChecklist = useCallback(async () => {
    if (!id) return;
    const confirmed = await askConfirm({
      title: t("zone.reset_checklist_confirm"),
      confirmLabel: t("zone.reset_checklist_btn"),
      cancelLabel: t("map.cancel"),
    });
    if (!confirmed) return;
    await resetChecklist(id);
    await loadItems();
  }, [id, t, resetChecklist, loadItems]);

  const handleSplitZone = useCallback(async () => {
    if (!zone) return;
    const { w, h } = zone.geometry;
    const direction = w >= h ? t("zone.split_left_right") : t("zone.split_top_bottom");
    const confirmed = await askConfirm({
      title: t("zone.split_zone_alert_title", { name: zone.name }),
      message: t("zone.split_zone_alert_text", { direction }),
      confirmLabel: t("zone.split_confirm"),
      cancelLabel: t("map.cancel"),
    });
    if (!confirmed) return;
    const newZoneId = await splitZone(zone.id);
    if (newZoneId) router.replace(`/zone/${newZoneId}`);
  }, [zone, t, splitZone, router]);

  // Narrowed to the two primitives the header actually reads (a count and a
  // boolean) rather than the whole `items` array: `items` is replaced wholesale
  // by every optimistic checkbox toggle (see handleToggleChecked), which
  // otherwise reran this effect — rebuilding both header closures and calling
  // navigation.setOptions — on every single tap.
  const itemsCount = items.length;
  const hasChecked = !!zone?.checklist && items.some((i) => i.checked);

  const selecting = selectedIds !== null;
  const selectedCount = selectedIds?.size ?? 0;

  // Android's back button leaves the ticking first, then the screen.
  useFocusEffect(
    useCallback(() => {
      if (!selecting) return;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        setSelectedIds(null);
        return true;
      });
      return () => sub.remove();
    }, [selecting])
  );

  useEffect(() => {
    if (!zone) return;
    navigation.setOptions({
      title: zone.name,
      headerStyle: { backgroundColor: zone.color },
      // This bar is the zone's color in both themes, so it opts out of the
      // root layout's dark glass, which would swallow black icons.
      headerUserInterfaceStyle: "light",
      headerTintColor: zoneHeaderTint,
      // On iOS the custom headerTitle is handed to UIKit as the nav bar's
      // `titleView`, which is always centered — `headerTitleAlign` is a
      // documented no-op there. Its width comes from Yoga, and UIKit centers
      // it inside the space left free by the bar button items *without*
      // clamping it: left = BACK_BUTTON_WIDTH + (available - W) / 2. So a
      // short zone name sat in the middle, and anything wider than the free
      // space (a long name, or an over-wide box) spilled back under the
      // chevron.
      //
      // Sizing the box to that free space is what makes its centered position
      // land against the chevron, with its far edge stopping where the action
      // buttons start. The widths above are rounded up rather than down, so
      // the box stays narrower than the gap and can never slide back under the
      // chevron. Android left-aligns the title itself.
      headerTitleAlign: "left",
      headerTitle: () => (
        <View
          style={[
            styles.headerTitleContainer,
            Platform.OS === "ios" && {
              width:
                windowWidth -
                BACK_BUTTON_WIDTH -
                (selecting
                  ? DONE_BUTTON_WIDTH
                  : (isBorrowed ? 0 : 2 * HEADER_ICON_WIDTH) + (hasChecked ? RESET_ICON_WIDTH : 0)) -
                HEADER_TRAILING_INSET,
            },
          ]}
        >
          <Text
            variant="titleMedium"
            style={{ color: zoneHeaderTint, fontWeight: "bold" }}
            numberOfLines={1}
          >
            {zone.name}
          </Text>
          <Text variant="bodySmall" style={{ color: zoneHeaderTint }}>
            {selecting
              ? t("tags.selected", { count: selectedCount })
              : t(itemsCount === 1 ? "map.objects_count_one" : "map.objects_count_other", {
                  count: itemsCount,
                })}
          </Text>
        </View>
      ),
      // No headerRight at all when there is nothing to show (a borrowed
      // location's zone with nothing ticked): iOS 26+ draws its glass bubble
      // around whatever it is given, even an empty view.
      headerRight: !selecting && !hasChecked && isBorrowed ? undefined : () =>
        selecting ? (
          <Button
            textColor={zoneHeaderTint}
            labelStyle={styles.doneLabel}
            onPress={() => setSelectedIds(null)}
          >
            {t("tags.select_done")}
          </Button>
        ) : (
        <View style={styles.headerActions}>
          {hasChecked && (
            <IconButton
              icon="checkbox-multiple-blank-outline"
              iconColor={zoneHeaderTint}
              accessibilityLabel={t("zone.reset_checklist")}
              onPress={handleResetChecklist}
            />
          )}
          {/* The zones of a borrowed location are its owner's. */}
          {!isBorrowed && (
            <>
              <IconButton
                icon="call-split"
                size={20}
                iconColor={zoneHeaderTint}
                accessibilityLabel={t("zone.split_zone")}
                onPress={handleSplitZone}
              />
              <IconButton
                icon="pencil"
                size={20}
                iconColor={zoneHeaderTint}
                accessibilityLabel={t("zone.edit_zone")}
                onPress={() => setZoneEditVisible(true)}
              />
            </>
          )}
        </View>
      ),
    });
  }, [
    zone,
    itemsCount,
    hasChecked,
    isBorrowed,
    selecting,
    selectedCount,
    navigation,
    palette,
    windowWidth,
    t,
    zoneHeaderTint,
    handleResetChecklist,
    handleSplitZone,
  ]);

  const openAddItem = (parentId: string | null) => {
    setAddParentId(parentId);
    setAddItemVisible(true);
  };

  const storedInToast = (zoneId: string) =>
    showToast(t("zone.stored_in", { name: zones.find((z) => z.id === zoneId)?.name ?? "" }));

  const handleCreateItem = async ({ zoneId, parentId, input }: ItemFormValues) => {
    await addItem(zoneId, input, parentId);
    if (zoneId !== id) return () => storedInToast(zoneId);
    await loadItems();
    // Open the group it went into, so the new item shows up.
    revealItems([parentId]);
  };

  const forgetExpanded = (removedIds: string[]) =>
    updateExpanded((prev) => {
      if (!removedIds.some((itemId) => prev.has(itemId))) return prev;
      const next = new Set(prev);
      removedIds.forEach((itemId) => next.delete(itemId));
      return next;
    });

  const handleDeleteItem = async (item: Item) => {
    setMenu(null);
    const deletion = await askItemDeletion(item);
    if (!deletion) return;
    forgetExpanded(deletion.removedIds);
    await runItemDeletion(deletion, loadItems);
  };

  const handleSetParent = async (item: Item, parentId: string | null) => {
    if (parentId === item.parent_id) return;
    await setItemParent(item.id, parentId);
    await loadItems();
    // Keep the item in sight: open the group it went into.
    revealItems([parentId]);
  };

  const handleMoveItem = async (item: Item, newZoneId: string) => {
    await moveItem(item.id, newZoneId);
    await loadItems();
  };

  // useCallback'd from here down through handleHighlightDone: these are
  // passed as props to ItemRow (see below), which is React.memo'd precisely
  // so an unrelated row's re-render doesn't cascade into every other row's
  // swipeable/animated wrappers. A plain function identity here would defeat
  // that memoization on every render of this screen.
  // Asks how many first when there are several of it (see useOutOfVanMove).
  const outOfVan = useOutOfVanMove(loadItems);
  const moveOutOfVan = outOfVan.move;
  const handleToggleOutOfVan = useCallback(
    async (item: Item) => {
      setMenu(null);
      swipeableRefs.current.get(item.id)?.close();
      const hasContents = itemsRef.current.some((it) => it.parent_id === item.id);
      await moveOutOfVan(item, hasContents);
    },
    [moveOutOfVan]
  );

  const clearPendingMove = useCallback((itemId: string) => {
    const timer = moveTimers.current.get(itemId);
    if (timer) {
      clearTimeout(timer);
      moveTimers.current.delete(itemId);
    }
    setPendingMoveIds((prev) => {
      if (!prev.has(itemId)) return prev;
      const next = new Set(prev);
      next.delete(itemId);
      return next;
    });
  }, []);

  // Holds freshly checked items in place (checked + struck through) for a
  // beat so the completion registers, then releases them to slide down.
  const holdInPlace = useCallback(
    (ids: string[]) => {
      for (const itemId of ids) {
        clearPendingMove(itemId);
        setPendingMoveIds((prev) => new Set(prev).add(itemId));
        const timer = setTimeout(() => {
          moveTimers.current.delete(itemId);
          setPendingMoveIds((prev) => {
            if (!prev.has(itemId)) return prev;
            const next = new Set(prev);
            next.delete(itemId);
            return next;
          });
        }, MOVE_DELAY_MS);
        moveTimers.current.set(itemId, timer);
      }
    },
    [clearPendingMove]
  );

  const handleToggleChecked = useCallback(
    async (item: Item) => {
      swipeableRefs.current.get(item.id)?.close();
      const nextChecked = !item.checked;
      // Reset any in-flight move so re-tapping doesn't leave a stale timer.
      clearPendingMove(item.id);
      // Reflect the toggle immediately so the checkbox + strikethrough land the
      // instant the row is tapped, rather than after the async DB write. The
      // same checklist rule as the database applies: everything inside the
      // item follows it, and the groups it sits in update (see applyChecked).
      const prev = itemsRef.current;
      const next = applyChecked(prev, item.id, nextChecked);
      setItems(next);
      if (zone?.checklist) {
        const newlyChecked = next
          .filter((it, i) => it.checked && !prev[i].checked)
          .map((it) => it.id);
        holdInPlace(newlyChecked);
      }
      try {
        await setItemChecked(item.id, nextChecked);
      } catch {
        // Roll the optimistic toggle back if the write failed.
        clearPendingMove(item.id);
        await loadItems();
      }
    },
    [zone?.checklist, clearPendingMove, holdInPlace, setItemChecked, loadItems]
  );

  // Shown at once, saved behind: holding the list back for a reload on every
  // tap of − / + would make it lag. A failed save puts the stored value back.
  const patchItem = async (itemId: string, patch: Partial<Item>, save: () => Promise<void>) => {
    setItems((prev) => prev.map((it) => (it.id === itemId ? { ...it, ...patch } : it)));
    try {
      await save();
    } catch (e) {
      console.warn("Saving the item failed", e);
      await loadItems();
    }
  };

  const handleChangeQuantity = (item: Item, quantity: number) =>
    patchItem(item.id, { quantity }, () => setItemQuantity(item.id, quantity));

  const handleToggleToBuy = (item: Item) =>
    patchItem(item.id, { to_buy: item.to_buy ? 0 : 1 }, () =>
      setItemToBuy(item.id, !item.to_buy)
    );

  const handleOpenQuantity = useCallback((item: Item) => {
    setQuantityItemId(item.id);
  }, []);

  const handlePressItem = useCallback((item: Item) => {
    setEditingItem(item);
  }, []);

  const handleToggleSelected = useCallback((item: Item) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(item.id)) next.add(item.id);
      return next;
    });
  }, []);

  const handleOpenItemMenu = useCallback((item: Item, x: number, y: number) => {
    setMenu({ item, x, y });
  }, []);

  const handleSwipeableRef = useCallback((itemId: string, ref: SwipeableMethods | null) => {
    if (ref) swipeableRefs.current.set(itemId, ref);
    else swipeableRefs.current.delete(itemId);
  }, []);

  const handleHighlightDone = useCallback(() => {
    setHighlightedItemId(null);
  }, []);

  const handleSaveZone = async (values: ZoneFormValues) => {
    if (!id) return;
    const { name, color, fillOpacity, checklist, shopUnchecked } = values;
    await updateZone(id, name, color, fillOpacity, checklist, shopUnchecked);
  };

  const handleDeleteZone = async () => {
    if (!zone) return false;
    const count = items.length;
    const confirmed = await askConfirm({
      title: t("zone.delete_alert", { name: zone.name }),
      message: count > 0 ? t("zone.delete_zone_alert_text", { count }) : undefined,
      confirmLabel: t("zone.delete_zone"),
      cancelLabel: t("map.cancel"),
      danger: true,
    });
    if (!confirmed) return false;
    // Once the sheet is gone: this screen empties as soon as its zone does.
    return async () => {
      // Read first: the user may have left already, while the sheet was closing.
      const stillHere = navigation.isFocused();
      await deleteZone(zone.id);
      if (stillHere) router.back();
    };
  };

  // The filter bar follows the finger: it slides away as the list goes down
  // and comes back as soon as the list goes up, wherever it is.
  const handleListScroll = useAnimatedScrollHandler((e) => {
    const y = e.contentOffset.y;
    const maxY = e.contentSize.height - e.layoutMeasurement.height;
    // Rubber-banding past either end isn't the user scrolling.
    if (y <= 0) {
      filterBarOffset.value = 0;
    } else if (y < maxY) {
      const next = filterBarOffset.value - (y - lastScrollY.value);
      filterBarOffset.value = Math.min(0, Math.max(-filterBarHeight, next));
    }
    lastScrollY.value = y;
  });
  const filterBarStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: filterBarOffset.value }],
  }));

  if (!zone) {
    return (
      <View style={[styles.center, { backgroundColor: palette.surface }]}>
        <Text>{t("zone.not_found")}</Text>
      </View>
    );
  }

  const otherZones = zones
    .filter((z) => z.id !== id)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));

  const storeParentOptions = storingItem ? parentOptions(items, storingItem.id) : [];

  const screenBackground = zoneColorFullScreen ? zone.color + "26" : palette.surface;


  return (
    <View style={[styles.container, { backgroundColor: screenBackground }]}>
      {/* Items list */}
      <Animated.FlatList
        ref={listRef}
        data={listData}
        keyExtractor={(item) => item.id}
        onScroll={handleListScroll}
        scrollEventThrottle={16}
        contentContainerStyle={[
          // Clear of the add button and of the selection bar.
          { paddingBottom: insets.bottom + 96 },
          showFilterBar && { paddingTop: filterBarHeight },
        ]}
        itemLayoutAnimation={ROW_TRANSITION}
        // Windowing tuning, now that rows are cheap to skip re-rendering (see
        // ItemRow's memo) — worth also trimming how many render off-screen.
        // removeClippedSubviews is turned off on purpose: FlatList turns it on
        // by itself on Android, and it's known to conflict with
        // gesture-handler Swipeable rows (a clipped row can lose its
        // open/close state, and detaching rows mid-scroll makes it stutter).
        removeClippedSubviews={false}
        initialNumToRender={12}
        maxToRenderPerBatch={8}
        windowSize={10}
        onScrollToIndexFailed={(info) => {
          // Row not yet measured (e.g. off-screen on first render) — jump to
          // an estimated offset, then retry once layout has settled.
          listRef.current?.scrollToOffset({
            offset: info.averageItemLength * info.index,
            animated: false,
          });
          setTimeout(() => {
            listRef.current?.scrollToIndex({ index: info.index, animated: true, viewPosition: 0.5 });
          }, 100);
        }}
        renderItem={({ item }) => {
          if ("__header" in item) {
            return (
              <View style={styles.completedHeader}>
                <Text
                  variant="labelMedium"
                  style={{ color: palette.onSurfaceVariant }}
                >
                  {t("zone.completed", { count: item.count })}
                </Text>
              </View>
            );
          }
          const reason = shopReason(item.item, zone, item.contentCount > 0);
          const reasonText = reason && shopReasonText(reason, item.item.quantity);
          return (
            <ItemRow
              item={item.item}
              tags={itemTags.get(item.id) ?? EMPTY_TAGS}
              selecting={selecting}
              selected={!!selectedIds?.has(item.id)}
              onToggleSelected={handleToggleSelected}
              depth={item.depth}
              contentCount={item.contentCount}
              expanded={item.expanded}
              onToggleExpanded={handleToggleExpanded}
              zoneChecklist={!!zone.checklist}
              activeLocationIcon={activeLocationIcon}
              highlighted={highlightedItemId === item.id}
              onHighlightDone={handleHighlightDone}
              onToggleChecked={handleToggleChecked}
              onToggleOutOfVan={handleToggleOutOfVan}
              onPressItem={handlePressItem}
              onOpenMenu={handleOpenItemMenu}
              shoppingNote={reasonText ? t(reasonText.key, { count: reasonText.count }) : null}
              onOpenQuantity={handleOpenQuantity}
              onSwipeableRef={handleSwipeableRef}
            />
          );
        }}
        ItemSeparatorComponent={Divider}
        ListEmptyComponent={
          <View style={styles.center}>
            <Text variant="bodyMedium" style={{ color: palette.onSurfaceVariant }}>
              {t("zone.empty")}
            </Text>
          </View>
        }
      />

      {showFilterBar && (
        <Animated.View
          style={[styles.filterBar, { backgroundColor: palette.surface }, filterBarStyle]}
          onLayout={(e) => setFilterBarHeight(e.nativeEvent.layout.height)}
        >
          <TagFilterBar
            tags={zoneTags.tags}
            filter={activeFilter}
            onChange={handleChangeFilter}
            showUntagged={zoneTags.hasUntagged}
            style={[styles.filterBarInner, { backgroundColor: screenBackground }]}
          />
        </Animated.View>
      )}

      <ContextMenu
        visible={!!menu}
        onDismiss={() => setMenu(null)}
        anchor={menu ? { x: menu.x, y: menu.y } : { x: 0, y: 0 }}
        header={
          menu
            ? {
                title: menu.item.name,
                icon: "package-variant",
                subtitle: t("zone.item_kind_label"),
              }
            : undefined
        }
        items={
          menu
            ? [
                {
                  icon: "pencil-outline",
                  label: t("zone.edit"),
                  onPress: () => setEditingItem(menu.item),
                },
                ...(canAddInto(menu.item.id, items)
                  ? [
                      {
                        icon: "package-variant-plus",
                        label: t("zone.add_inside"),
                        onPress: () => openAddItem(menu.item.id),
                      },
                    ]
                  : []),
                ...(parentOptions(items, menu.item.id).some((o) => o.id !== menu.item.parent_id)
                  ? [
                      {
                        icon: "package-down",
                        label: t("zone.store_in"),
                        onPress: () => setStoringItem(menu.item),
                      },
                    ]
                  : []),
                ...(menu.item.parent_id && tree.byId.has(menu.item.parent_id)
                  ? [
                      {
                        icon: "package-up",
                        label: t("zone.remove_from", {
                          name: tree.byId.get(menu.item.parent_id)!.name,
                        }),
                        // Up one level: into the group the parent sits in,
                        // or straight into the zone.
                        onPress: () =>
                          handleSetParent(
                            menu.item,
                            tree.byId.get(menu.item.parent_id!)!.parent_id ?? null
                          ),
                      },
                    ]
                  : []),
                ...(otherZones.length > 0
                  ? [
                      {
                        icon: "arrow-right-bold",
                        label: t("zone.move"),
                        onPress: () => setMovingItem(menu.item),
                      },
                    ]
                  : []),
                {
                  icon: menu.item.out_of_van ? "tray-arrow-down" : "export",
                  label: menu.item.out_of_van ? t("zone.put_back") : t("zone.take_out"),
                  onPress: () => handleToggleOutOfVan(menu.item),
                },
                {
                  icon: menu.item.to_buy ? "cart-off" : "cart-plus",
                  label: menu.item.to_buy ? t("zone.to_buy_off") : t("zone.to_buy"),
                  onPress: () => handleToggleToBuy(menu.item),
                },
                {
                  icon: "check-circle-outline",
                  label: t("tags.select"),
                  onPress: () => setSelectedIds(new Set([menu.item.id])),
                },
                {
                  icon: "delete-outline",
                  label: t("zone.delete"),
                  tone: "danger",
                  dividerBefore: true,
                  onPress: () => handleDeleteItem(menu.item),
                },
              ]
            : []
        }
      />

      {/* Always painted in the zone's own color like the header above it, so
          the add button reads as belonging to this zone rather than to the
          app chrome — independent of zoneColorFullScreen, which only governs
          the screen background. It therefore borrows the header's derived
          tint for the "+" glyph. */}
      <FAB
        visible={!selecting}
        icon={plusIcon}
        color={zoneHeaderTint}
        style={[
          styles.fab,
          tagFabStyle(palette.secondary),
          {
            backgroundColor: zone.color,
            shadowColor: zone.color,
            shadowOpacity: 0.35,
            shadowOffset: { width: 0, height: 4 },
            shadowRadius: 8,
            bottom: insets.bottom + 16,
          },
        ]}
        onPress={() => openAddItem(null)}
        accessibilityLabel={t("zone.add_item")}
      />

      {selecting && (
        <View
          style={[
            styles.selectionBar,
            {
              backgroundColor: palette.sheetBackground,
              borderTopColor: palette.sheetLine,
              paddingBottom: insets.bottom + 12,
            },
          ]}
        >
          <BigButton
            label={
              selectedCount === 0
                ? t("tags.select_hint")
                : t("tags.tag_items", { count: selectedCount })
            }
            disabled={selectedCount === 0}
            onPress={() => setTagItemsVisible(true)}
          />
        </View>
      )}

      <ItemSheet
        open={addItemVisible}
        item={null}
        zones={zones}
        initialZoneId={zone.id}
        initialParentId={addParentId}
        onClose={() => setAddItemVisible(false)}
        onSave={handleCreateItem}
      />

      <EditItemSheet
        item={editingItem}
        zones={zones}
        onClose={() => setEditingItem(null)}
        reload={loadItems}
        onParentChanged={(parentId) => revealItems([parentId])}
        onRemoved={forgetExpanded}
      />

      {outOfVan.sheet}

      <QuantitySheet
        item={(quantityItemId && tree.byId.get(quantityItemId)) || null}
        onChangeQuantity={handleChangeQuantity}
        onToggleToBuy={handleToggleToBuy}
        onClose={() => setQuantityItemId(null)}
      />

      <TagItemsSheet
        open={tagItemsVisible}
        items={items.filter((item) => selectedIds?.has(item.id))}
        onClose={() => setTagItemsVisible(false)}
        onDone={() => setSelectedIds(null)}
      />

      <ZoneSheet
        open={zoneEditVisible}
        zone={zone}
        onClose={() => setZoneEditVisible(false)}
        onSave={handleSaveZone}
        onDelete={handleDeleteZone}
      />

      <StoreInSheet
        item={storingItem}
        options={storeParentOptions}
        onClose={() => setStoringItem(null)}
        onPick={handleSetParent}
      />

      <MoveToSheet
        item={movingItem}
        zoneName={zone.name}
        zones={otherZones}
        onClose={() => setMovingItem(null)}
        onPick={handleMoveItem}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 32,
  },
  headerTitleContainer: { alignItems: "flex-start" },
  headerActions: { flexDirection: "row", alignItems: "center" },
  doneLabel: { fontSize: 17, fontWeight: "600" },
  selectionBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  filterBar: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 1 },
  filterBarInner: { paddingTop: 8 },
  completedHeader: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 6 },
  fab: {
    position: "absolute",
    right: 16,
    bottom: 16,
  },
});
