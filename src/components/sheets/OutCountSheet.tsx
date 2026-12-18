import React, { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Item } from "../../db/database";
import { useDraft } from "../../hooks/useDraft";
import { outCountOf } from "../../utils/outOfVan";
import { Stepper } from "../Stepper";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import { Headline, Muted } from "./base/SheetUI";
import { useSheetAction } from "./base/useSheetAction";

export type OutCountRequest = {
  item: Item;
  // Taking some out, or putting some back.
  kind: "ask-out" | "ask-back";
  // All of what can move: the quantity, or how many are out.
  max: number;
};

type Props = {
  // Null when the sheet is closed.
  request: OutCountRequest | null;
  onClose: () => void;
  // How many of it end up out of the van.
  onConfirm: (item: Item, outCount: number) => Promise<void>;
};

// "Combien en sors-tu ?" for something there are several of. It starts on
// all of them, so one tap on the button does what a swipe always did.
export function OutCountSheet({ request: openRequest, onClose, onConfirm }: Props) {
  const { t } = useTranslation();
  const sheet = useRef<AppSheetHandle>(null);
  const run = useSheetAction(sheet);
  // Stays on show while the sheet slides out.
  const lastRequest = useRef<OutCountRequest | null>(null);
  if (openRequest) lastRequest.current = openRequest;
  const request = openRequest ?? lastRequest.current;
  const { draft, patch } = useDraft(!!openRequest, () => ({ count: openRequest?.max ?? 1 }));

  const taking = request?.kind === "ask-out";
  const quantity = request?.item.quantity ?? 0;
  const outBefore = request ? outCountOf(request.item) : 0;
  const outAfter = taking ? draft.count : outBefore - draft.count;
  const question = t(taking ? "out.how_many_out" : "out.how_many_back");

  const confirm = () => {
    if (!request) return;
    run(() => onConfirm(request.item, outAfter));
  };

  return (
    <AppSheet
      ref={sheet}
      open={!!openRequest}
      onClose={onClose}
      title={request?.item.name ?? ""}
      primary={{ label: t(taking ? "zone.take_out" : "zone.put_back"), onPress: confirm }}
    >
      <Headline>{question}</Headline>
      <Stepper
        size="large"
        min={1}
        max={request?.max ?? 1}
        value={draft.count}
        onChange={(count) => patch({ count })}
        accessibilityLabel={question}
      />
      <Muted style={{ textAlign: "center" }}>
        {t("out.split_result", { inside: quantity - outAfter, out: outAfter })}
      </Muted>
    </AppSheet>
  );
}
