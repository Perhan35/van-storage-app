import React from "react";
import { ZoneWithCount } from "../../db/database";
import { useAppStore } from "../../store/useAppStore";
import { Card, PickRow, SectionTitle } from "./base/SheetUI";

// The zones something can go in, under the name of their location when there
// are several.
export function ZonePickList({
  zones,
  selectedId,
  onPick,
}: {
  zones: ZoneWithCount[];
  selectedId: string;
  onPick: (zoneId: string) => void;
}) {
  const locations = useAppStore((s) => s.locations);
  const groups = [...new Set(zones.map((z) => z.location_id))];
  return groups.map((locationId) => (
    <React.Fragment key={locationId}>
      {groups.length > 1 && (
        <SectionTitle>{locations.find((l) => l.id === locationId)?.name ?? ""}</SectionTitle>
      )}
      <Card>
        {zones
          .filter((z) => z.location_id === locationId)
          .map((z) => (
            <PickRow
              key={z.id}
              label={z.name}
              dot={z.color}
              selected={z.id === selectedId}
              onPress={() => onPick(z.id)}
            />
          ))}
      </Card>
    </React.Fragment>
  ));
}
