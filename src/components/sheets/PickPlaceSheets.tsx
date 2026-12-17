import React, { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Item, ZoneWithCount } from "../../db/database";
import { ParentOption } from "../../utils/itemTree";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import { Card, Muted, PickRow } from "./base/SheetUI";
import { useSheetAction } from "./base/useSheetAction";
import { ParentPickList } from "./ParentPickList";

// The two "where does it go?" sheets of an item's menu. Picking a place does
// it and closes: there is nothing to confirm.

// "Ranger dans…": inside another item of the same zone.
export function StoreInSheet({
  item,
  options,
  onClose,
  onPick,
}: {
  // Null when the sheet is closed.
  item: Item | null;
  options: ParentOption[];
  onClose: () => void;
  onPick: (item: Item, parentId: string | null) => Promise<void>;
}) {
  const { t } = useTranslation();
  const sheet = useRef<AppSheetHandle>(null);
  const run = useSheetAction(sheet);
  return (
    <AppSheet ref={sheet} open={!!item} onClose={onClose} title={t("zone.store_in_title")}>
      <Muted style={{ textAlign: "center" }}>
        {t("zone.store_in_question", { name: item?.name ?? "" })}
      </Muted>
      <ParentPickList
        options={options}
        selectedId={item?.parent_id ?? null}
        onPick={(parentId) => item && run(() => onPick(item, parentId))}
      />
    </AppSheet>
  );
}

// "Déplacer vers": another zone of the same location.
export function MoveToSheet({
  item,
  zoneName,
  zones,
  onClose,
  onPick,
}: {
  item: Item | null;
  // Where it is now.
  zoneName: string;
  zones: ZoneWithCount[];
  onClose: () => void;
  onPick: (item: Item, zoneId: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const sheet = useRef<AppSheetHandle>(null);
  const run = useSheetAction(sheet);
  return (
    <AppSheet ref={sheet} open={!!item} onClose={onClose} title={t("zone.move_to")}>
      <Muted style={{ textAlign: "center" }}>
        {t("zone.move_from", { name: item?.name ?? "", zone: zoneName })}
      </Muted>
      <Card>
        {zones.map((zone) => (
          <PickRow
            key={zone.id}
            label={zone.name}
            dot={zone.color}
            selected={false}
            onPress={() => item && run(() => onPick(item, zone.id))}
          />
        ))}
      </Card>
    </AppSheet>
  );
}
