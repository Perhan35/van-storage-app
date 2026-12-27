import React, { useEffect, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { ViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { ZoneWithCount } from "../../db/database";
import { findItemsByBarcode, SearchResultItem } from "../../db/repository";
import { useAndroidKeyboardOverlap } from "../../hooks/useAndroidKeyboardOverlap";
import { useAppStore } from "../../store/useAppStore";
import { useAppTheme } from "../../theme/useAppTheme";
import { lookupProductName, offerProductLookup } from "../../utils/productLookup";
import { DEFAULT_REMINDER_DAYS } from "../../utils/reminder";
import { MAX_QUANTITY, shopReason } from "../../utils/shopping";
import { Stepper } from "../Stepper";
import { ItemFormValues, ItemSheet } from "../sheets/ItemSheet";
import { ZonePickList } from "../sheets/ZonePickList";
import { AppSheet } from "../sheets/base/AppSheet";
import { showToast } from "../sheets/base/overlayStore";
import { BigButton, Card, ColorDot, LinkRow, PickRow, SuggestionChip } from "../sheets/base/SheetUI";
import { LinkBarcodeSheet } from "./LinkBarcodeSheet";
import { ProductScanner } from "./ProductScanner";
import { placeOfItem } from "./ScannedItemCard";

// Something bought: more of an item already there (`item`), or a new one, which
// needs a name and a zone.
type Bought = {
  // The code first read. The form can change `code`, or remove it.
  key: string;
  code: string | null;
  count: number;
  item: SearchResultItem | null;
  // Everywhere the item is kept. The first one gets it unless told otherwise.
  places: SearchResultItem[];
  name: string;
  // Another shop's product may have the same code.
  suggested: string;
  zoneId: string;
  // Everything the form was given, once it was opened.
  values?: ItemFormValues;
};

type Props = {
  zones: ZoneWithCount[];
  locationId: string | null;
  // The camera is let go of when another screen covers this one.
  active: boolean;
  // Whether leaving now would lose something.
  onPending: (pending: boolean) => void;
  onDone: () => void;
};

// Back from the shop: everything is scanned in a row, nothing is asked. What is
// missing is filled in on the list, then it is all put away at once.
export function GroceriesScan({ zones, locationId, active, onPending, onDone }: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const insets = useSafeAreaInsets();
  const addItem = useAppStore((s) => s.addItem);
  const leftHanded = useAppStore((s) => s.leftHanded);
  const purchaseItem = useAppStore((s) => s.purchaseItem);
  const [list, setList] = useState<Bought[]>([]);
  // The zone of every new product that wasn't given its own.
  const [zoneId, setZoneId] = useState("");
  const [pickingZone, setPickingZone] = useState(false);
  const [editing, setEditing] = useState<Bought | null>(null);
  const [open, setOpen] = useState(false);
  // The barcode to give to an item already there.
  const [linkCode, setLinkCode] = useState("");
  const [linking, setLinking] = useState(false);
  const [choosing, setChoosing] = useState<Bought | null>(null);
  const [placesOpen, setPlacesOpen] = useState(false);
  // How many products were put away, once they all are.
  const [done, setDone] = useState(0);
  const several = useAppStore((s) => s.locations.length > 1);
  const [busy, setBusy] = useState(false);
  const [formScanning, setFormScanning] = useState(false);
  const listRef = useRef(list);
  listRef.current = list;
  const containerRef = useRef<ViewInstance>(null);
  const overlap = useAndroidKeyboardOverlap(containerRef);

  const pending = list.length > 0;
  useEffect(() => onPending(pending), [pending, onPending]);
  // Left only once nothing is pending any more, or the screen would ask.
  useEffect(() => {
    if (!done || pending) return;
    onDone();
    showToast(t("groceries.done", { count: done }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, pending]);

  const change = (key: string, patch: Partial<Bought>) =>
    setList((all) => all.map((b) => (b.key === key ? { ...b, ...patch } : b)));

  const handleCode = async (code: string) => {
    const again = listRef.current.find((b) => b.code === code);
    if (again) {
      change(again.key, { count: Math.min(MAX_QUANTITY, again.count + 1) });
      return;
    }
    setBusy(true);
    try {
      const found = await findItemsByBarcode(code, locationId);
      // Elsewhere, it only tells the name: what was bought stays here.
      const places = found.filter((i) => zones.some((z) => z.id === i.zone_id));
      const known = places[0] ?? null;
      const bought: Bought = {
        key: code,
        code,
        count: 1,
        item: known,
        places,
        name: found[0]?.name ?? "",
        suggested: "",
        zoneId: "",
      };
      setList((all) => [bought, ...all]);
      if (bought.name) return;
      await offerProductLookup();
      // The next product doesn't wait for the name of this one.
      void lookupProductName(code).then(({ name, uncertain }) => {
        if (!name) return;
        setList((all) =>
          all.map((b) =>
            b.key !== code || b.name ? b : uncertain ? { ...b, suggested: name } : { ...b, name }
          )
        );
      });
    } catch (e) {
      console.warn("Looking the barcode up failed", e);
      Alert.alert(t("settings.error"), t("search.error"));
    } finally {
      setBusy(false);
    }
  };

  const zoneName = (id: string) => zones.find((z) => z.id === id);
  const zoneOf = (b: Bought) => b.zoneId || zoneId;
  const ready = list.every((b) => b.item || (b.name && zoneOf(b)));
  const total = list.reduce((sum, b) => sum + b.count, 0);

  // On the shopping list because its zone's checklist lacks it: buying it checks
  // it, as on that list.
  const isUnchecked = (item: SearchResultItem) => {
    const zone = zoneName(item.zone_id);
    return !!zone && shopReason(item, zone, !!item.has_contents) === "unchecked";
  };

  const handleSave = async () => {
    setBusy(true);
    try {
      for (const b of [...list].reverse()) {
        if (b.item) await purchaseItem(b.item.id, b.count, true, isUnchecked(b.item));
        else {
          await addItem(
            zoneOf(b),
            {
              notes: "",
              season: "none",
              expirationDate: null,
              reminderDays: DEFAULT_REMINDER_DAYS,
              minQuantity: null,
              tagIds: [],
              ...b.values?.input,
              name: b.name,
              quantity: b.count,
              barcode: b.code,
            },
            b.values?.zoneId === zoneOf(b) ? b.values.parentId : null
          );
        }
        // Put away: if the next one fails, this one isn't added twice.
        setList((all) => all.filter((x) => x.key !== b.key));
      }
      setDone(total);
    } catch (e) {
      console.warn("Putting the shopping away failed", e);
      Alert.alert(t("settings.error"), t("kit.save_error"));
    } finally {
      setBusy(false);
    }
  };

  const hasNew = list.some((b) => !b.item);

  return (
    <View ref={containerRef} style={styles.container}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={[styles.content, { paddingBottom: 24 + overlap }]}
      >
        {active && !formScanning && (
          <ProductScanner
            onCode={(code) => void handleCode(code)}
            paused={busy || open || pickingZone || linking || placesOpen}
            typing={list.length === 0}
          >
            {list.length > 0 ? (
              <>
                {hasNew && (
                  <Card>
                    <LinkRow
                      key="zone"
                      wideLabel
                      label={t("groceries.zone")}
                      left={zoneId ? <ColorDot color={zoneName(zoneId)?.color ?? ""} /> : undefined}
                      value={zoneName(zoneId)?.name ?? t("zone.choose")}
                      accent={!zoneId}
                      onPress={() => setPickingZone(true)}
                    />
                  </Card>
                )}
                <Card>
                  {list.map((b) => {
                    const zone = zoneName(b.item?.zone_id ?? zoneOf(b));
                    const place = b.item ? placeOfItem(b.item, several) : zone?.name;
                    return (
                      <View key={b.key}>
                        <View style={[styles.row, leftHanded && styles.rowLeft]}>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={[b.name || t("groceries.name"), place]
                              .filter(Boolean)
                              .join(", ")}
                            // One place only: there is nothing to choose.
                            disabled={!!b.item && b.places.length < 2}
                            onPress={() => {
                              if (b.item) {
                                setChoosing(b);
                                setPlacesOpen(true);
                                return;
                              }
                              setEditing(b);
                              setOpen(true);
                            }}
                            style={styles.text}
                          >
                            <Text
                              style={[styles.name, { color: b.name ? palette.onSurface : palette.kitAction }]}
                            >
                              {b.name || t("groceries.name")}
                            </Text>
                            {!!place && (
                              <View style={styles.zone}>
                                {zone && <ColorDot color={zone.color} size={12} />}
                                <Text style={[styles.zoneText, { color: palette.sheetMuted }]}>
                                  {place}
                                </Text>
                              </View>
                            )}
                          </Pressable>
                          <Stepper
                            value={b.count}
                            onChange={(count) =>
                              count > 0
                                ? change(b.key, { count })
                                : setList((all) => all.filter((x) => x.key !== b.key))
                            }
                            accessibilityLabel={`${t("zone.quantity")}, ${b.name || b.key}`}
                          />
                        </View>
                        {!b.name && !!b.suggested && (
                          <SuggestionChip
                            label={b.suggested}
                            accessibilityLabel={t("scan.use_name", { name: b.suggested })}
                            onPress={() => change(b.key, { name: b.suggested })}
                          />
                        )}
                      </View>
                    );
                  })}
                </Card>
              </>
            ) : undefined}
          </ProductScanner>
        )}
      </ScrollView>
      {list.length > 0 && (
        <View
          style={[
            styles.footer,
            { borderTopColor: palette.sheetLine, paddingBottom: insets.bottom + 12 },
          ]}
        >
          <BigButton
            label={t("groceries.save", { count: total })}
            disabled={!ready || busy}
            onPress={() => void handleSave()}
          />
        </View>
      )}

      <AppSheet open={pickingZone} onClose={() => setPickingZone(false)} title={t("groceries.zone")}>
        <ZonePickList
          zones={zones}
          selectedId={zoneId}
          onPick={(id) => {
            setZoneId(id);
            setPickingZone(false);
          }}
        />
      </AppSheet>
      <AppSheet
        open={placesOpen}
        onClose={() => setPlacesOpen(false)}
        title={choosing?.name ?? ""}
      >
        <Card>
          {(choosing?.places ?? []).map((place) => (
            <PickRow
              key={place.id}
              label={placeOfItem(place, several)}
              selected={place.id === choosing?.item?.id}
              onPress={() => {
                if (choosing) change(choosing.key, { item: place, name: place.name });
                setPlacesOpen(false);
              }}
            />
          ))}
        </Card>
      </AppSheet>
      <ItemSheet
        open={open}
        item={null}
        zones={zones}
        start={
          editing
            ? {
                barcode: editing.code ?? "",
                name: editing.name,
                quantity: editing.count,
                values: editing.values,
              }
            : undefined
        }
        initialZoneId={editing ? zoneOf(editing) : ""}
        onLink={(barcode) => {
          setLinkCode(barcode);
          setLinking(true);
        }}
        onClose={() => setOpen(false)}
        onScanning={setFormScanning}
        onSave={async (values) => {
          if (!editing) return;
          change(editing.key, {
            values,
            name: values.input.name,
            count: values.input.quantity,
            code: values.input.barcode,
            // Its own only when it isn't the one of all the others.
            zoneId: values.zoneId === zoneId ? "" : values.zoneId,
          });
        }}
      />
      <LinkBarcodeSheet
        open={linking}
        barcode={linkCode}
        locationId={locationId}
        onClose={() => setLinking(false)}
        onLinked={async () => {
          if (!editing) return;
          const places = await findItemsByBarcode(linkCode, locationId);
          if (!places[0]) return;
          change(editing.key, { code: linkCode, item: places[0], places, name: places[0].name });
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingTop: 0, gap: 12 },
  row: { flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 4, minHeight: 64 },
  // Left-handed mode: the − + first.
  rowLeft: { flexDirection: "row-reverse", paddingLeft: 4, paddingRight: 16 },
  text: { flex: 1, minHeight: 48, justifyContent: "center", gap: 2, paddingVertical: 8 },
  name: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  zone: { flexDirection: "row", alignItems: "center", gap: 6 },
  zoneText: { fontSize: 15, lineHeight: 20 },
  footer: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1 },
});
