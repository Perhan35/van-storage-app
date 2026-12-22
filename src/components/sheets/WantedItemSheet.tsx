import React, { useRef } from "react";
import type { TextInputInstance } from "react-native";
import { useTranslation } from "react-i18next";
import { KitSeason, WantedItem } from "../../db/database";
import { useDraft } from "../../hooks/useDraft";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import {
  Card,
  DangerButton,
  EMPTY_VALUE,
  FieldRow,
  Muted,
  PillChoice,
  StackedRow,
} from "./base/SheetUI";
import { useSheetAction } from "./base/useSheetAction";
import { SeasonBadge } from "../SeasonBadge";

export type WantedFormValues = { name: string; season: KitSeason; notes: string };

type Props = {
  open: boolean;
  // null = noting a new thing; otherwise the wanted item being edited.
  item: WantedItem | null;
  // Pre-selected season for a new item: the kit the user is looking at.
  defaultSeason: KitSeason;
  onClose: () => void;
  onSave: (item: WantedItem | null, values: WantedFormValues) => Promise<void>;
  // Runs once the sheet is closed. Only an existing item can be deleted.
  onDelete?: (item: WantedItem) => void;
};

export function WantedItemSheet({ open, item, defaultSeason, onClose, onSave, onDelete }: Props) {
  const { t } = useTranslation();
  const sheet = useRef<AppSheetHandle>(null);
  const nameRef = useRef<TextInputInstance>(null);
  const run = useSheetAction(sheet);
  const { draft, patch, dirty } = useDraft<WantedFormValues>(open, () => ({
    name: item?.name ?? "",
    season: item?.season ?? defaultSeason,
    notes: item?.notes ?? "",
  }));

  const labels = [t("zone.name"), t("zone.notes")];
  const canSave = draft.name.trim().length > 0;
  const save = () => {
    if (!canSave) return;
    run(() => onSave(item, { ...draft, name: draft.name.trim(), notes: draft.notes.trim() }));
  };

  return (
    <AppSheet
      ref={sheet}
      open={open}
      onClose={onClose}
      title={t("kit.wanted_edit_title")}
      primary={{ label: t(item ? "zone.save" : "kit.add"), onPress: save, disabled: !canSave }}
      guard={{ dirty, canSave, onSave: save }}
      onWillOpen={item ? undefined : () => nameRef.current?.focus()}
    >
      {!item && <Muted style={{ textAlign: "center" }}>{t("kit.wanted_hint")}</Muted>}
      <Card>
        <FieldRow
          key="name"
          label={t("zone.name")}
          alignWith={labels}
          wrap
          inputRef={nameRef}
          value={draft.name}
          onChangeText={(name) => patch({ name })}
          returnKeyType="done"
        />
        <FieldRow
          key="notes"
          label={t("zone.notes")}
          alignWith={labels}
          value={draft.notes}
          onChangeText={(notes) => patch({ notes })}
          placeholder={EMPTY_VALUE}
          multiline
        />
        <StackedRow key="season" label={t("kit.wanted_season")}>
          <PillChoice<KitSeason>
            value={draft.season}
            onChange={(season) => patch({ season })}
            options={[
              { value: "winter", label: t("season.winter"), icon: "snowflake", iconNode: <SeasonBadge season="winter" /> },
              { value: "summer", label: t("season.summer"), icon: "weather-sunny", iconNode: <SeasonBadge season="summer" /> },
            ]}
          />
        </StackedRow>
      </Card>
      {item && onDelete && (
        <DangerButton
          label={t("zone.delete_item")}
          onPress={() => run(async () => () => onDelete(item))}
        />
      )}
    </AppSheet>
  );
}
