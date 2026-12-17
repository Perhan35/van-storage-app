import { Alert } from "react-native";
import i18n from "../i18n";
import { Item } from "../db/database";
import { DeleteItemMode, listItemsForZone } from "../db/repository";
import { useAppStore } from "../store/useAppStore";
import { ask, showToast } from "../components/sheets/base/overlayStore";
import { childrenByParent, descendantsOf } from "./itemTree";

// Deleting an item, the same way wherever it is done from: an item holding
// others asks what to do with them, anything else goes at once and can be
// brought back from the message.

export type ItemDeletion = {
  item: Item;
  mode: DeleteItemMode;
  // Everything that goes, the item included.
  removedIds: string[];
  canUndo: boolean;
};

// Null when the user backed out.
export async function askItemDeletion(item: Item): Promise<ItemDeletion | null> {
  const zoneItems = await listItemsForZone(item.zone_id);
  const contents = descendantsOf(item.id, childrenByParent(zoneItems));
  if (contents.length === 0) return { item, mode: "all", removedIds: [item.id], canUndo: true };
  const answer = await ask({
    title: i18n.t("zone.delete_alert", { name: item.name }),
    message: i18n.t("zone.delete_group_text", { count: contents.length }),
    buttons: [
      { key: "keep", label: i18n.t("zone.delete_keep_contents"), tone: "plain" },
      { key: "all", label: i18n.t("zone.delete_with_contents"), tone: "danger" },
      { key: "cancel", label: i18n.t("map.cancel"), tone: "plain" },
    ],
    cancelKey: "cancel",
  });
  if (answer === "cancel") return null;
  const removedIds = answer === "all" ? [item.id, ...contents.map((c) => c.id)] : [item.id];
  return { item, mode: answer as DeleteItemMode, removedIds, canUndo: false };
}

// `reload` refreshes the screen's own list, after the deletion and again after
// an undo.
export async function runItemDeletion(
  { item, mode, canUndo }: ItemDeletion,
  reload: () => Promise<void>
): Promise<void> {
  try {
    const undo = await useAppStore.getState().deleteItem(item.id, mode);
    if (canUndo) showDeleted(item.name, undo, reload);
  } catch (e) {
    console.warn("Deleting the item failed", e);
    Alert.alert(i18n.t("settings.error"), i18n.t("kit.save_error"));
  }
  await reload();
}

// "« Lampe » supprimé", with "Annuler".
export function showDeleted(
  name: string,
  undo: () => Promise<void>,
  reload: () => Promise<void>
): void {
  showToast(i18n.t("zone.deleted", { name }), async () => {
    try {
      await undo();
    } catch (e) {
      console.warn("Undoing the deletion failed", e);
      Alert.alert(i18n.t("settings.error"), i18n.t("kit.save_error"));
    }
    await reload();
  });
}
