import React, { useCallback, useMemo, useRef, useState } from "react";
import { Alert, ScrollView, StyleSheet, View } from "react-native";
import type { ViewInstance } from "react-native";
import {
  useFocusEffect,
  useIsFocused,
  useLocalSearchParams,
  useNavigation,
  usePreventRemove,
  useRouter,
} from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { findItemsByBarcode, SearchResultItem } from "../src/db/repository";
import { ownLocations, useAppStore } from "../src/store/useAppStore";
import { useAppTheme } from "../src/theme/useAppTheme";
import { useAndroidKeyboardOverlap } from "../src/hooks/useAndroidKeyboardOverlap";
import { useOutOfVanMove } from "../src/hooks/useOutOfVanMove";
import { LinkBarcodeSheet } from "../src/components/scan/LinkBarcodeSheet";
import { GroceriesScan } from "../src/components/scan/GroceriesScan";
import { ProductScanner } from "../src/components/scan/ProductScanner";
import { ScannedItemCard } from "../src/components/scan/ScannedItemCard";
import { ItemFormValues, ItemSheet } from "../src/components/sheets/ItemSheet";
import { askConfirm, clearToast, showToast } from "../src/components/sheets/base/overlayStore";
import { BigButton, PillChoice } from "../src/components/sheets/base/SheetUI";
import { offerProductLookup } from "../src/utils/productLookup";

// Scan a product: the app shows where it is, or opens the form of a new item,
// which ends the scan once saved. Or scan all the shopping (see GroceriesScan).
export default function ScanScreen() {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  // Opened from the search of one location: a new item goes there. Something
  // known is found wherever it is.
  const { location, groceries } = useLocalSearchParams<{ location?: string; groceries?: string }>();
  const [mode, setMode] = useState<"one" | "all">(groceries ? "all" : "one");
  const locationId = location ?? null;
  const locations = useAppStore((s) => s.locations);
  const loans = useAppStore((s) => s.loans);
  const zonesByLocation = useAppStore((s) => s.zonesByLocation);
  const addItem = useAppStore((s) => s.addItem);
  const purchaseItem = useAppStore((s) => s.purchaseItem);

  const [code, setCode] = useState<string | null>(null);
  // Null while they are being looked for.
  const [items, setItems] = useState<SearchResultItem[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [linking, setLinking] = useState(false);
  // The form is using the camera itself.
  const [formScanning, setFormScanning] = useState(false);
  // Between a scan and what comes of it, which may be a question.
  const [busy, setBusy] = useState(false);
  const codeRef = useRef<string | null>(null);
  const containerRef = useRef<ViewInstance>(null);
  const overlap = useAndroidKeyboardOverlap(containerRef);

  const show = (next: string | null) => {
    codeRef.current = next;
    setCode(next);
    setItems(null);
  };

  const reload = useCallback(async () => {
    const asked = codeRef.current;
    if (!asked) return null;
    const found = await findItemsByBarcode(asked, locationId);
    if (codeRef.current !== asked) return null;
    setItems(found);
    return found;
  }, [locationId]);

  const handleCode = async (next: string) => {
    show(next);
    setBusy(true);
    try {
      const found = await reload();
      if (!found || found.length > 0) return;
      await offerProductLookup();
      if (codeRef.current === next) setAdding(true);
    } catch (e) {
      console.warn("Looking the barcode up failed", e);
      Alert.alert(t("settings.error"), t("search.error"));
      show(null);
    } finally {
      setBusy(false);
    }
  };

  // Back from the item's zone, where it may have changed.
  useFocusEffect(
    useCallback(() => {
      reload().catch((e) => console.warn("Reading the item again failed", e));
    }, [reload])
  );

  const outOfVan = useOutOfVanMove(async () => {
    await reload();
  });

  const zones = useMemo(() => {
    const offered = locationId ? [locationId] : ownLocations({ locations, loans }).map((l) => l.id);
    return offered.flatMap((id) => zonesByLocation[id] ?? []);
  }, [locationId, locations, loans, zonesByLocation]);

  const handleOpen = async (item: SearchResultItem) => {
    // The zone screen only knows the zones of the active location. The overview
    // stays underneath, so back returns there.
    const { activeLocationId, setActiveLocation } = useAppStore.getState();
    if (item.location_id !== activeLocationId) {
      await setActiveLocation(item.location_id, { keepOverviewMode: true });
    }
    router.push(`/zone/${item.zone_id}?highlightItemId=${item.id}`);
  };

  // One more of it, just like something bought: it also leaves the shopping
  // list if it was put there by hand.
  const handleAddOne = async (item: SearchResultItem) => {
    try {
      const undo = await purchaseItem(item.id, 1, true, false);
      const found = await reload();
      const count = found?.find((i) => i.id === item.id)?.quantity ?? item.quantity + 1;
      showToast(t("scan.added", { name: item.name, count }), () => {
        undo()
          .then(reload)
          .catch((e) => console.warn("Taking the addition back failed", e));
      });
    } catch (e) {
      console.warn("Adding one failed", e);
      Alert.alert(t("settings.error"), t("kit.save_error"));
    }
  };

  // Products scanned and not put away yet would be lost.
  const navigation = useNavigation();
  const [pending, setPending] = useState(false);
  const confirmLoss = () =>
    askConfirm({
      title: t("groceries.leave_title"),
      message: t("groceries.leave_text"),
      confirmLabel: t("groceries.leave"),
      cancelLabel: t("groceries.stay"),
      danger: true,
    });
  usePreventRemove(pending, ({ data }) => {
    void confirmLoss().then((sure) => sure && navigation.dispatch(data.action));
  });

  const changeMode = async (next: "one" | "all") => {
    if (next === mode || (pending && !(await confirmLoss()))) return;
    setPending(false);
    show(null);
    setMode(next);
  };

  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  };

  const handleCreate = async ({ zoneId, parentId, input }: ItemFormValues) => {
    await addItem(zoneId, input, parentId);
    show(null);
    const name = zones.find((z) => z.id === zoneId)?.name ?? "";
    return () => {
      // Put away: back to where the scan was asked for.
      leave();
      showToast(t("zone.stored_in", { name }));
    };
  };

  // Put away in a second place: the name is known.
  const knownName = items?.[0]?.name ?? "";
  const start = useMemo(
    () => (code ? { barcode: code, name: knownName } : undefined),
    [code, knownName]
  );

  return (
    <View ref={containerRef} style={[styles.container, { backgroundColor: palette.sheetBackground }]}>
      <View style={styles.mode}>
        <PillChoice
          options={[
            { value: "one", label: t("groceries.one"), icon: "barcode-scan" },
            { value: "all", label: t("groceries.all"), icon: "cart" },
          ]}
          value={mode}
          onChange={(next) => void changeMode(next)}
        />
      </View>
      {mode === "all" ? (
        <GroceriesScan
          zones={zones}
          locationId={locationId}
          active={isFocused}
          onPending={setPending}
          onDone={leave}
        />
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 + overlap }]}
        >
          {/* The camera is let go of as soon as another screen covers this one. */}
          {isFocused && !formScanning && (
            <ProductScanner
              onCode={(next) => void handleCode(next)}
              paused={busy || adding || linking || outOfVan.asking}
            >
              {items && items.length > 0 ? (
                <>
                  {items.map((item) => (
                    <ScannedItemCard
                      key={item.id}
                      item={item}
                      onOpen={() => void handleOpen(item)}
                      onAddOne={() => void handleAddOne(item)}
                      onMove={() => {
                        clearToast();
                        void outOfVan.move(item, !!item.has_contents);
                      }}
                    />
                  ))}
                  <BigButton label={t("scan.elsewhere")} tone="plain" onPress={() => setAdding(true)} />
                </>
              ) : undefined}
            </ProductScanner>
          )}
        </ScrollView>
      )}

      <ItemSheet
        open={adding}
        item={null}
        zones={zones}
        start={start}
        // Kept in a second place: the item it is is known.
        onLink={
          knownName
            ? undefined
            : (barcode) => {
                show(barcode);
                setLinking(true);
              }
        }
        onScanning={setFormScanning}
        onClose={() => setAdding(false)}
        onSave={handleCreate}
      />
      <LinkBarcodeSheet
        open={linking}
        barcode={code ?? ""}
        locationId={locationId}
        onClose={() => setLinking(false)}
        onLinked={async () => {
          await reload();
        }}
      />
      {outOfVan.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingTop: 0, gap: 12 },
  mode: { padding: 16, paddingBottom: 12 },
});
