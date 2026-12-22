import React, { useEffect, useRef, useState } from "react";
import type { TextInputInstance } from "react-native";
import { useTranslation } from "react-i18next";
import { searchItems, SearchResultItem, setItemBarcode } from "../../db/repository";
import { useAppStore } from "../../store/useAppStore";
import { NO_TAG_FILTER } from "../../utils/tags";
import { AppSheet, AppSheetHandle } from "../sheets/base/AppSheet";
import { askConfirm, showToast } from "../sheets/base/overlayStore";
import { Card, FieldRow, Muted, PickRow } from "../sheets/base/SheetUI";
import { useSheetAction } from "../sheets/base/useSheetAction";
import { placeOfItem } from "./ScannedItemCard";

type Props = {
  open: boolean;
  barcode: string;
  // Null for every location.
  locationId: string | null;
  onClose: () => void;
  onLinked: () => Promise<void>;
};

// More than fits a glance: typing one more letter is faster than scrolling.
const MAX_SHOWN = 30;

// Gives the scanned barcode to something put in the app before.
export function LinkBarcodeSheet({ open, barcode, locationId, onClose, onLinked }: Props) {
  const { t } = useTranslation();
  const sheet = useRef<AppSheetHandle>(null);
  const run = useSheetAction(sheet);
  const input = useRef<TextInputInstance>(null);
  const several = useAppStore((s) => s.locations.length > 1);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<SearchResultItem[]>([]);

  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  useEffect(() => {
    if (!open || !query.trim()) {
      setFound([]);
      return;
    }
    let current = true;
    searchItems(query, locationId, useAppStore.getState().itemTags, NO_TAG_FILTER)
      .then((items) => current && setFound(items.slice(0, MAX_SHOWN)))
      .catch((e) => console.warn("Searching the items failed", e));
    return () => {
      current = false;
    };
  }, [open, query, locationId]);

  const link = async (item: SearchResultItem) => {
    if (item.barcode && item.barcode !== barcode) {
      const replace = await askConfirm({
        title: t("scan.replace_title", { name: item.name }),
        message: t("scan.replace_text"),
        confirmLabel: t("scan.replace"),
        cancelLabel: t("map.cancel"),
      });
      if (!replace) return;
    }
    run(async () => {
      await setItemBarcode(item.id, barcode);
      await onLinked();
      return () => showToast(t("scan.linked", { name: item.name }));
    });
  };

  return (
    <AppSheet
      ref={sheet}
      open={open}
      onClose={onClose}
      title={t("scan.link_title")}
      onWillOpen={() => input.current?.focus()}
    >
      <Card>
        <FieldRow
          key="query"
          label={t("zone.name")}
          alignWith={[t("zone.name")]}
          inputRef={input}
          value={query}
          onChangeText={setQuery}
          placeholder={t("search.placeholder")}
          autoCorrect={false}
        />
      </Card>
      {found.length > 0 ? (
        <Card>
          {found.map((item) => (
            <PickRow
              key={item.id}
              label={`${item.name}, ${placeOfItem(item, several)}`}
              selected={false}
              onPress={() => void link(item)}
            />
          ))}
        </Card>
      ) : (
        <Muted style={{ textAlign: "center" }}>
          {query.trim() ? t("search.no_results", { query }) : t("scan.link_hint")}
        </Muted>
      )}
    </AppSheet>
  );
}
