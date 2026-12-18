import React, { useRef } from "react";
import { useTranslation } from "react-i18next";
import { WantedItem } from "../../db/database";
import { useDraft } from "../../hooks/useDraft";
import { ownLocations, useAppStore } from "../../store/useAppStore";
import { Stepper } from "../Stepper";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import { Card, ControlRow, Headline, Muted, PickRow, SectionTitle, SwitchRow } from "./base/SheetUI";
import { useSheetAction } from "./base/useSheetAction";

type Props = {
  // Null when the sheet is closed.
  item: WantedItem | null;
  // Set when the kit is scoped to one location: only its zones are offered.
  locationId?: string | null;
  onClose: () => void;
  onConfirm: (
    item: WantedItem,
    zoneId: string,
    outOfVan: boolean,
    quantity: number
  ) => Promise<void | (() => void)>;
};

// "Je l'ai": a real item always needs a zone, so picking one is required.
// Whether it is already in the van is a separate switch — a thing just bought
// often sits at home until the next trip, but it still has a spot waiting.
export function FulfillWantedSheet({ item, locationId, onClose, onConfirm }: Props) {
  const { t } = useTranslation();
  const sheet = useRef<AppSheetHandle>(null);
  const run = useSheetAction(sheet);
  // Never in a borrowed location: it goes back, and the thing with it.
  const own = ownLocations({
    locations: useAppStore((s) => s.locations),
    loans: useAppStore((s) => s.loans),
  });
  const zonesByLocation = useAppStore((s) => s.zonesByLocation);
  const scoped = own.filter((l) => l.id === locationId);
  const locations = scoped.length > 0 ? scoped : own;
  const { draft, patch, dirty } = useDraft<{
    zoneId: string | null;
    atHome: boolean;
    quantity: number;
  }>(!!item, () => ({ zoneId: null, atHome: false, quantity: 1 }));

  const confirm = () => {
    const { zoneId, atHome, quantity } = draft;
    if (item && zoneId) run(() => onConfirm(item, zoneId, atHome, quantity));
  };

  return (
    <AppSheet
      ref={sheet}
      open={!!item}
      onClose={onClose}
      title={t("kit.have_it")}
      primary={{ label: t("kit.fulfill_confirm"), onPress: confirm, disabled: !draft.zoneId }}
      guard={{ dirty, canSave: !!draft.zoneId, onSave: confirm }}
    >
      <Headline>{t("kit.fulfill_title", { name: item?.name ?? "" })}</Headline>
      <Muted style={{ textAlign: "center" }}>
        {item ? t("kit.fulfill_season", { season: t(`season.${item.season}`) }) : ""}
      </Muted>
      {locations.map((location) => {
        const zones = zonesByLocation[location.id] ?? [];
        if (zones.length === 0) return null;
        return (
          <React.Fragment key={location.id}>
            {locations.length > 1 && <SectionTitle>{location.name}</SectionTitle>}
            <Card>
              {zones.map((zone) => (
                <PickRow
                  key={zone.id}
                  label={zone.name}
                  dot={zone.color}
                  selected={zone.id === draft.zoneId}
                  onPress={() => patch({ zoneId: zone.id })}
                />
              ))}
            </Card>
          </React.Fragment>
        );
      })}
      <Card>
        <ControlRow key="quantity" label={t("zone.quantity")}>
          <Stepper
            min={1}
            value={draft.quantity}
            onChange={(quantity) => patch({ quantity })}
            accessibilityLabel={t("zone.quantity")}
          />
        </ControlRow>
        <SwitchRow
          key="home"
          label={t("kit.fulfill_at_home")}
          hint={t("kit.fulfill_at_home_desc")}
          value={draft.atHome}
          onChange={(atHome) => patch({ atHome })}
        />
      </Card>
    </AppSheet>
  );
}
