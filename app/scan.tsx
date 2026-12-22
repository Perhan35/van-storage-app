import React, { useCallback, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, View } from "react-native";
import type { ViewInstance } from "react-native";
import { useFocusEffect, useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { findItemsByBarcode, SearchResultItem } from "../src/db/repository";
import { ownLocations, useAppStore } from "../src/store/useAppStore";
import { useAppTheme } from "../src/theme/useAppTheme";
import { useAndroidKeyboardOverlap } from "../src/hooks/useAndroidKeyboardOverlap";
import { useOutOfVanMove } from "../src/hooks/useOutOfVanMove";
import { LinkBarcodeSheet } from "../src/components/scan/LinkBarcodeSheet";
import { ProductScanner } from "../src/components/scan/ProductScanner";
import { ScannedItemCard } from "../src/components/scan/ScannedItemCard";
import { ItemFormValues, ItemSheet } from "../src/components/sheets/ItemSheet";
import { clearToast, showToast } from "../src/components/sheets/base/overlayStore";
import { BigButton, Headline, Muted } from "../src/components/sheets/base/SheetUI";
import { lookupProductName, offerProductLookup, ProductLookup } from "../src/utils/productLookup";

const NOT_ASKED: ProductLookup = { name: "", missing: null };

// Scan a product: the app shows where it is, or offers to add it. One product
// after the other, to put the shopping away.
export default function ScanScreen() {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  // Opened from the search of one location: a new item goes there. Something
  // known is found wherever it is.
  const { location } = useLocalSearchParams<{ location?: string }>();
  const locationId = location ?? null;
  const locations = useAppStore((s) => s.locations);
  const loans = useAppStore((s) => s.loans);
  const zonesByLocation = useAppStore((s) => s.zonesByLocation);
  const addItem = useAppStore((s) => s.addItem);
  const purchaseItem = useAppStore((s) => s.purchaseItem);

  const [code, setCode] = useState<string | null>(null);
  // Null while they are being looked for.
  const [items, setItems] = useState<SearchResultItem[] | null>(null);
  // What the internet says it is. Null while asking.
  const [product, setProduct] = useState<ProductLookup | null>(NOT_ASKED);
  const [adding, setAdding] = useState(false);
  const [linking, setLinking] = useState(false);
  const codeRef = useRef<string | null>(null);
  const containerRef = useRef<ViewInstance>(null);
  const overlap = useAndroidKeyboardOverlap(containerRef);

  const show = (next: string | null) => {
    codeRef.current = next;
    setCode(next);
    setItems(null);
    setProduct(NOT_ASKED);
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
    try {
      const found = await reload();
      if (!found || found.length > 0) return;
      await offerProductLookup();
      if (codeRef.current !== next) return;
      setProduct(null);
      const answer = await lookupProductName(next);
      if (codeRef.current === next) setProduct(answer);
    } catch (e) {
      console.warn("Looking the barcode up failed", e);
      Alert.alert(t("settings.error"), t("search.error"));
      show(null);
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

  const handleCreate = async ({ zoneId, parentId, input }: ItemFormValues) => {
    await addItem(zoneId, input, parentId);
    await reload();
    const name = zones.find((z) => z.id === zoneId)?.name ?? "";
    return () => showToast(t("zone.stored_in", { name }));
  };

  const start = useMemo(
    () => (code ? { barcode: code, name: product?.name ?? "" } : undefined),
    [code, product]
  );

  return (
    <View ref={containerRef} style={[styles.container, { backgroundColor: palette.sheetBackground }]}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 + overlap }]}
      >
        {!code ? (
          // The camera is let go of as soon as another screen covers this one.
          isFocused && <ProductScanner onCode={(next) => void handleCode(next)} />
        ) : !items ? (
          <ActivityIndicator color={palette.kitAction} style={styles.wait} />
        ) : (
          <>
            {items.length === 0 ? (
              <>
                <Headline>{product?.name || t("scan.unknown")}</Headline>
                <Muted style={styles.center}>
                  {!product
                    ? t("scan.looking")
                    : product.name
                      ? `${t("scan.unknown")}\n${t("scan.source")}`
                      : product.missing
                        ? `${code}\n${t(`scan.${product.missing}`)}`
                        : code}
                </Muted>
                <BigButton label={t("zone.new_item")} onPress={() => setAdding(true)} />
                <BigButton label={t("scan.link")} tone="plain" onPress={() => setLinking(true)} />
              </>
            ) : (
              items.map((item) => (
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
              ))
            )}
            <View style={styles.next}>
              <BigButton
                label={t("scan.again")}
                tone={items.length > 0 ? "primary" : "plain"}
                onPress={() => show(null)}
              />
            </View>
            {items.length > 0 && (
              <BigButton label={t("scan.elsewhere")} tone="plain" onPress={() => setAdding(true)} />
            )}
          </>
        )}
      </ScrollView>

      <ItemSheet
        open={adding}
        item={null}
        zones={zones}
        start={
          start && items && items.length > 0 ? { ...start, name: items[0].name } : start
        }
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
  content: { padding: 16, gap: 12 },
  center: { textAlign: "center" },
  wait: { marginTop: 60 },
  // Apart from what concerns this product.
  next: { marginTop: 12 },
});
