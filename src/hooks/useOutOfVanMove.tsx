import React, { useCallback, useRef, useState } from "react";
import { Item } from "../db/database";
import { useAppStore } from "../store/useAppStore";
import { outOfVanMove } from "../utils/outOfVan";
import { OutCountRequest, OutCountSheet } from "../components/sheets/OutCountSheet";

// The one way a screen takes an item out of the van or puts it back by hand
// (swipe, menu, button): when there are several of it, it asks how many
// first. Render `sheet` once in the screen. `onDone` runs after every change.
// Bulk moves ("Tout charger", season changeover) move everything and never
// ask: they go through setItemsOutOfVan instead.
export function useOutOfVanMove(onDone: () => void | Promise<void>) {
  const setItemOutOfVan = useAppStore((s) => s.setItemOutOfVan);
  const setItemOutCount = useAppStore((s) => s.setItemOutCount);
  const [request, setRequest] = useState<OutCountRequest | null>(null);
  // Through a ref, so `move` keeps its identity for the memoized rows.
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const move = useCallback(
    async (item: Item, hasContents: boolean) => {
      const next = outOfVanMove(item, hasContents);
      if (next.kind === "out" || next.kind === "back") {
        await setItemOutOfVan(item.id, next.kind === "out");
        await onDoneRef.current();
        return;
      }
      setRequest({ item, kind: next.kind, max: next.max });
    },
    [setItemOutOfVan]
  );

  const confirm = useCallback(
    async (item: Item, outCount: number) => {
      await setItemOutCount(item.id, outCount);
      await onDoneRef.current();
    },
    [setItemOutCount]
  );

  const sheet = (
    <OutCountSheet request={request} onClose={() => setRequest(null)} onConfirm={confirm} />
  );

  return { move, sheet, asking: request !== null };
}
