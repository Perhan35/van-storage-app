import React from "react";
import { useTranslation } from "react-i18next";
import { Item, ZoneWithCount } from "../../db/database";
import { useAppStore } from "../../store/useAppStore";
import { askItemDeletion, runItemDeletion } from "../../utils/itemDeletion";
import { showToast } from "./base/overlayStore";
import { ItemFormValues, ItemSheet } from "./ItemSheet";

type Props = {
  // The item being edited, null when the sheet is closed.
  item: Item | null;
  // The zones of the item's own location.
  zones: ZoneWithCount[];
  onClose: () => void;
  // Refreshes the list the item was opened from.
  reload: () => Promise<void>;
  // It went inside another item, or out of one.
  onParentChanged?: (parentId: string | null) => void;
  onRemoved?: (itemIds: string[]) => void;
};

// ItemSheet, plus what saving and deleting do. Shared by the zone, search and
// out-of-van screens.
export function EditItemSheet({ item, zones, onClose, reload, onParentChanged, onRemoved }: Props) {
  const { t } = useTranslation();
  const updateItem = useAppStore((s) => s.updateItem);
  const moveItem = useAppStore((s) => s.moveItem);
  const setItemParent = useAppStore((s) => s.setItemParent);

  const handleSave = async ({ zoneId, parentId, input }: ItemFormValues) => {
    if (!item) return;
    await updateItem(item.id, input);
    const moved = zoneId !== item.zone_id;
    // Also takes it out of what it was stored in.
    if (moved) await moveItem(item.id, zoneId);
    const parentChanged = parentId !== (moved ? null : item.parent_id);
    if (parentChanged) await setItemParent(item.id, parentId);
    await reload();
    // Right after the reload, so the list changes once and not twice.
    if (parentChanged) onParentChanged?.(parentId);
    if (!moved) return;
    const name = zones.find((z) => z.id === zoneId)?.name ?? "";
    return () => showToast(t("zone.stored_in", { name }));
  };

  const handleDelete = async () => {
    const deletion = item && (await askItemDeletion(item));
    if (!deletion) return false;
    return () => {
      onRemoved?.(deletion.removedIds);
      runItemDeletion(deletion, reload);
    };
  };

  return (
    <ItemSheet
      open={!!item}
      item={item}
      zones={zones}
      onClose={onClose}
      onSave={handleSave}
      onDelete={handleDelete}
    />
  );
}
