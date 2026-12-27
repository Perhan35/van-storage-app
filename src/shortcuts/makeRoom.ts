import { closeOpenSheets } from "../components/sheets/base/overlayStore";
import { useAppStore } from "../store/useAppStore";

// Leaves what is open, asking about unsaved changes. False: the user stays.
export async function makeRoom(): Promise<boolean> {
  if (!(await closeOpenSheets())) return false;
  // Out of the outline first, then out of editing the zones.
  if (useAppStore.getState().outlineEditMode) {
    await useAppStore.getState().requestDiscard();
    if (useAppStore.getState().outlineEditMode) return false;
  }
  await useAppStore.getState().requestDiscard();
  return !useAppStore.getState().editMode;
}
