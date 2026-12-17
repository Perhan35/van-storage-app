import React, { useRef } from "react";
import { useTranslation } from "react-i18next";
import { LabelDef, LabelSide } from "../../db/database";
import { useDraft } from "../../hooks/useDraft";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import { BigButton, Card, FieldRow, SwitchRow } from "./base/SheetUI";
import { useSheetAction } from "./base/useSheetAction";

type Props = {
  // The side being edited, or null when the sheet is closed.
  side: LabelSide | null;
  // What is stored for that side, if anything.
  label?: LabelDef;
  // Built-in fallback for front/rear; null for left/right (no default).
  defaultText: string | null;
  onClose: () => void;
  onSave: (side: LabelSide, def: LabelDef) => Promise<void>;
  onReset: (side: LabelSide) => Promise<void>;
};

export function InscriptionSheet({ side, label, defaultText, onClose, onSave, onReset }: Props) {
  const { t } = useTranslation();
  const sheet = useRef<AppSheetHandle>(null);
  const run = useSheetAction(sheet);
  const { draft, initial, patch, dirty } = useDraft(!!side, () => ({
    text: label?.text?.trim() ?? "",
    hidden: !!label?.hidden,
  }));
  // Left and right have no default: nothing to offer while they are empty.
  const canReset = defaultText !== null || initial.text.length > 0 || initial.hidden;
  const save = () =>
    side && run(() => onSave(side, { text: draft.text.trim(), hidden: draft.hidden }));

  return (
    <AppSheet
      ref={sheet}
      open={!!side}
      onClose={onClose}
      title={t("map.edit_inscription")}
      primary={{ label: t("zone.save"), onPress: save }}
      guard={{ dirty, canSave: true, onSave: save }}
    >
      <Card>
        <FieldRow
          key="text"
          label={t("map.inscription_label")}
          value={draft.text}
          onChangeText={(text) => patch({ text })}
          placeholder={defaultText ?? undefined}
          autoCapitalize="characters"
          returnKeyType="done"
        />
        {/* For every side, left and right included, so an inscription can be
            hidden for a while without losing its text. */}
        <SwitchRow
          key="hide"
          label={t("map.inscription_hide")}
          value={draft.hidden}
          onChange={(hidden) => patch({ hidden })}
        />
      </Card>
      {canReset && (
        <BigButton
          tone="plain"
          label={
            defaultText !== null
              ? t("map.inscription_reset", { value: defaultText })
              : t("map.inscription_clear")
          }
          onPress={() => side && run(() => onReset(side))}
        />
      )}
    </AppSheet>
  );
}
