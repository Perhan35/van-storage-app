import React from "react";
import { useTranslation } from "react-i18next";
import { ParentOption } from "../../utils/itemTree";
import { Card, PickRow } from "./base/SheetUI";

// Where an item can be stored: straight in the zone, or inside another item.
export function ParentPickList({
  options,
  selectedId,
  onPick,
}: {
  options: ParentOption[];
  selectedId: string | null;
  onPick: (parentId: string | null) => void;
}) {
  const { t } = useTranslation();
  return (
    <Card>
      <PickRow
        key="none"
        icon="shape-outline"
        label={t("zone.parent_none")}
        selected={selectedId === null}
        onPress={() => onPick(null)}
      />
      {options.map((option) => (
        <PickRow
          key={option.id}
          icon="package-variant"
          label={option.name}
          depth={option.depth - 1}
          selected={selectedId === option.id}
          onPress={() => onPick(option.id)}
        />
      ))}
    </Card>
  );
}
