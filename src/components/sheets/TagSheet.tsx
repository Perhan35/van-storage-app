import React, { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Tag } from "../../db/database";
import { useDraft } from "../../hooks/useDraft";
import { useAppStore } from "../../store/useAppStore";
import { findTagByName, TagInput } from "../../utils/tags";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import { DangerButton } from "./base/SheetUI";
import { askConfirm } from "./base/overlayStore";
import { useSheetAction } from "./base/useSheetAction";
import { freshTagInput, TagForm } from "./TagForm";

// Adds or edits a tag, from the list of tags.
export function TagSheet({
  open,
  tag,
  itemCount,
  onClose,
}: {
  open: boolean;
  // Null for a new one.
  tag: Tag | null;
  // How many items have it.
  itemCount: number;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const sheet = useRef<AppSheetHandle>(null);
  const run = useSheetAction(sheet);
  const tags = useAppStore((s) => s.tags);
  const createTags = useAppStore((s) => s.createTags);
  const updateTag = useAppStore((s) => s.updateTag);
  const deleteTag = useAppStore((s) => s.deleteTag);
  const { draft, patch, dirty } = useDraft<TagInput>(open, () =>
    tag ? { name: tag.name, color: tag.color, icon: tag.icon } : freshTagInput(tags)
  );

  const sameName = findTagByName(tags, draft.name);
  const taken = !!sameName && sameName.id !== tag?.id;
  const canSave = draft.name.trim().length > 0 && !taken;
  const save = () => {
    if (!canSave) return;
    const input = { ...draft, name: draft.name.trim() };
    run(async () => {
      if (tag) await updateTag(tag.id, input);
      else await createTags([input]);
    });
  };
  const remove = async () => {
    if (!tag) return;
    const confirmed = await askConfirm({
      title: t("zone.delete_alert", { name: tag.name }),
      message: itemCount > 0 ? t("tags.delete_text", { count: itemCount }) : undefined,
      confirmLabel: t("zone.delete"),
      cancelLabel: t("map.cancel"),
      danger: true,
    });
    if (confirmed) run(async () => () => deleteTag(tag.id));
  };

  return (
    <AppSheet
      ref={sheet}
      open={open}
      onClose={onClose}
      title={t(tag ? "tags.edit" : "tags.new")}
      primary={{ label: t(tag ? "zone.save" : "map.create"), onPress: save, disabled: !canSave }}
      guard={{ dirty, canSave, onSave: save }}
    >
      <TagForm value={draft} onChange={patch} note={taken ? t("tags.exists") : undefined} />
      {tag && <DangerButton label={t("tags.delete")} onPress={remove} />}
    </AppSheet>
  );
}
