import React, { useCallback, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import Animated, { useAnimatedRef, useScrollOffset } from "react-native-reanimated";
import { Icon } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Tag } from "../src/db/database";
import { countNameChangesToUndo, listItemOutlines } from "../src/db/repository";
import { useAppStore } from "../src/store/useAppStore";
import { useAppTheme } from "../src/theme/useAppTheme";
import { findNamePrefixes } from "../src/utils/namePrefixes";
import { allTagsOf } from "../src/utils/tags";
import { TagOrderList } from "../src/components/TagOrderList";
import { Card, LinkRow, Muted } from "../src/components/sheets/base/SheetUI";
import { askConfirm } from "../src/components/sheets/base/overlayStore";
import { TagSetupSheet } from "../src/components/sheets/TagSetupSheet";
import { TagSheet } from "../src/components/sheets/TagSheet";

type Counts = { byTag: Map<string, number>; untagged: number; prefixed: number; undoable: number };

// The user's tags: their order, their looks, and tidying names up.
export default function TagsScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const insets = useSafeAreaInsets();
  const tags = useAppStore((s) => s.tags);
  const reorderTags = useAppStore((s) => s.reorderTags);
  const undoNameChanges = useAppStore((s) => s.undoNameChanges);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollY = useScrollOffset(scrollRef);
  const [counts, setCounts] = useState<Counts | null>(null);
  // undefined = closed, null = a new one.
  const [editing, setEditing] = useState<Tag | null | undefined>(undefined);
  const [setup, setSetup] = useState<"choose" | "names" | null>(null);

  const load = useCallback(async () => {
    try {
      const items = await listItemOutlines();
      const undoable = await countNameChangesToUndo();
      const { itemTags } = useAppStore.getState();
      const byTag = new Map<string, number>();
      let untagged = 0;
      for (const item of items) {
        if (allTagsOf(item, itemTags).length === 0) untagged++;
        // Only the item's own: the ones that would lose the tag with it.
        for (const tag of itemTags.get(item.id) ?? []) {
          byTag.set(tag.id, (byTag.get(tag.id) ?? 0) + 1);
        }
      }
      const prefixed = findNamePrefixes(items)
        .filter((group) => group.likely)
        .reduce((n, group) => n + group.items.length, 0);
      setCounts({ byTag, untagged, prefixed, undoable });
    } catch (e) {
      console.warn("Counting the tags failed", e);
    }
  }, []);

  // Again whenever the tags change, and on every return to the screen.
  useFocusEffect(
    useCallback(() => {
      load();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load, tags])
  );

  const attempt = async (fn: () => Promise<void>): Promise<boolean> => {
    try {
      await fn();
      return true;
    } catch (e) {
      console.warn("Changing the tags failed", e);
      Alert.alert(t("settings.error"), t("kit.save_error"));
      return false;
    }
  };

  const restoreNames = async () => {
    const confirmed = await askConfirm({
      title: t("tags.restore_confirm", { count: counts?.undoable ?? 0 }),
      confirmLabel: t("tags.restore_btn"),
      cancelLabel: t("map.cancel"),
    });
    if (!confirmed) return;
    await attempt(undoNameChanges);
    await load();
  };

  return (
    <View style={[styles.container, { backgroundColor: palette.sheetBackground }]}>
      <Animated.ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
      >
        {tags.length === 0 && (
          <Card>
            <LinkRow
              wideLabel
              label={t("tags.start")}
              onPress={() => setSetup("choose")}
            />
          </Card>
        )}
        {!!counts && counts.prefixed > 0 && (
          <Card>
            <LinkRow
              wideLabel
              label={t("tags.names_title")}
              value={t("nav.item_count", { count: counts.prefixed })}
              onPress={() => setSetup("names")}
            />
          </Card>
        )}
        <Card>
          {tags.length > 0 && (
            <TagOrderList
              key="tags"
              tags={tags}
              countOf={(tag) => counts?.byTag.get(tag.id) ?? 0}
              onPressTag={setEditing}
              onReorder={(ids) => attempt(() => reorderTags(ids))}
              scrollRef={scrollRef}
              scrollY={scrollY}
            />
          )}
          <Pressable
            key="new"
            accessibilityRole="button"
            onPress={() => setEditing(null)}
            style={styles.rowMain}
          >
            <Icon source="plus" size={24} color={palette.kitAction} />
            <Text style={[styles.name, styles.new, { color: palette.kitAction }]}>{t("tags.new")}</Text>
          </Pressable>
        </Card>
        {tags.length > 1 && <Muted style={styles.hint}>{t("tags.order_hint")}</Muted>}
        {tags.length > 0 && !!counts && (
          <Card>
            {counts.untagged > 0 && (
              <LinkRow
                key="untagged"
                wideLabel
                label={t("tags.untagged_items")}
                value={String(counts.untagged)}
                onPress={() => router.push("/search?untagged=1")}
              />
            )}
            {counts.undoable > 0 && (
              <LinkRow
                key="undo"
                wideLabel
                label={t("tags.restore")}
                value={String(counts.undoable)}
                onPress={restoreNames}
              />
            )}
          </Card>
        )}
      </Animated.ScrollView>

      <TagSheet
        open={editing !== undefined}
        tag={editing ?? null}
        itemCount={(editing && counts?.byTag.get(editing.id)) || 0}
        onClose={() => setEditing(undefined)}
      />
      <TagSetupSheet
        open={setup !== null}
        start={setup ?? "choose"}
        onClose={() => {
          setSetup(null);
          load();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 14 },
  rowMain: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 16,
  },
  name: { flex: 1, fontSize: 17 },
  new: { fontWeight: "600" },
  hint: { fontSize: 14, lineHeight: 19, paddingHorizontal: 16 },
});
