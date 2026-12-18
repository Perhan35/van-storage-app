import React, { useRef } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Item, Tag } from "../../db/database";
import { useDraft } from "../../hooks/useDraft";
import { useAppStore } from "../../store/useAppStore";
import { TagActionChip, TagChip, TagChipState } from "../TagChip";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import { Muted } from "./base/SheetUI";
import { showToast } from "./base/overlayStore";
import { useSheetAction } from "./base/useSheetAction";
import { useNewTagPage } from "./TagForm";

type Props = {
  open: boolean;
  // The ticked items.
  items: Item[];
  onClose: () => void;
  // The tags were saved.
  onDone: () => void;
};

// Puts tags on several items at once, or takes them off. A tag that only some
// of them have stays that way unless it is touched.
export function TagItemsSheet({ open, items, onClose, onDone }: Props) {
  const { t } = useTranslation();
  const sheet = useRef<AppSheetHandle>(null);
  const run = useSheetAction(sheet);
  const tags = useAppStore((s) => s.tags);
  const itemTags = useAppStore((s) => s.itemTags);
  const changeItemsTags = useAppStore((s) => s.changeItemsTags);
  const newTag = useNewTagPage(open);
  // Tag id → what it was turned to. Back to how it was = not in here.
  const { draft, patch, dirty } = useDraft<{ changes: Record<string, "on" | "off"> }>(open, () => ({
    changes: {},
  }));

  const before = (tag: Tag): TagChipState => {
    const count = items.filter((item) =>
      itemTags.get(item.id)?.some((other) => other.id === tag.id)
    ).length;
    return count === 0 ? "off" : count === items.length ? "on" : "part";
  };
  const stateOf = (tag: Tag): TagChipState => draft.changes[tag.id] ?? before(tag);

  const setTag = (tag: Tag, state: "on" | "off") => {
    const changes = { ...draft.changes };
    if (before(tag) === state) delete changes[tag.id];
    else changes[tag.id] = state;
    patch({ changes });
  };

  const createTag = async () => {
    try {
      const tag = await newTag.create();
      if (tag) setTag(tag, "on");
      newTag.hide();
    } catch (e) {
      console.warn("Creating the tag failed", e);
      Alert.alert(t("settings.error"), t("kit.save_error"));
    }
  };

  const canSave = dirty || newTag.pending;
  const save = () =>
    run(async () => {
      // Typed on its page but not created yet: kept, like in the item's sheet.
      const pendingTag = newTag.pending ? await newTag.create() : undefined;
      const changes = pendingTag ? { ...draft.changes, [pendingTag.id]: "on" } : draft.changes;
      const idsTurned = (to: "on" | "off") => Object.keys(changes).filter((id) => changes[id] === to);
      const undo = await changeItemsTags(
        items.map((item) => item.id),
        idsTurned("on"),
        idsTurned("off")
      );
      const text = t("tags.items_tagged", { count: items.length });
      onDone();
      return () =>
        showToast(text, () => {
          undo().catch((e) => {
            console.warn("Undoing the tags failed", e);
            Alert.alert(t("settings.error"), t("kit.save_error"));
          });
        });
    });

  const hasPart = tags.some((tag) => stateOf(tag) === "part");

  return (
    <AppSheet
      ref={sheet}
      open={open}
      onClose={onClose}
      title={newTag.visible ? newTag.title : t("tags.title")}
      page={
        newTag.visible ? { key: "tag", backLabel: t("tags.title"), onBack: newTag.hide } : null
      }
      primary={
        newTag.visible
          ? { label: newTag.createLabel, onPress: createTag, disabled: !newTag.canCreate }
          : { label: t("zone.save"), onPress: save, disabled: !canSave }
      }
      guard={{ dirty: canSave, canSave, onSave: save }}
    >
      {newTag.visible ? (
        newTag.content
      ) : (
        <>
          <Muted style={styles.centered}>
            {items.length === 1 ? items[0].name : t("tags.for_items", { count: items.length })}
          </Muted>
          <View style={styles.chips}>
            {tags.map((tag) => {
              const state = stateOf(tag);
              return (
                <TagChip
                  key={tag.id}
                  tag={tag}
                  state={state}
                  onCard={false}
                  onPress={() => setTag(tag, state === "on" ? "off" : "on")}
                />
              );
            })}
            <TagActionChip
              icon="plus"
              label={t("tags.new_short")}
              onCard={false}
              onPress={newTag.show}
            />
          </View>
          {hasPart && <Muted style={styles.hint}>{t("tags.part_hint")}</Muted>}
        </>
      )}
    </AppSheet>
  );
}

const styles = StyleSheet.create({
  centered: { textAlign: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  hint: { fontSize: 14, lineHeight: 19 },
});
