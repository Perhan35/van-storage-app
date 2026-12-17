import React, { useRef } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Slider from "@react-native-community/slider";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import ColorPicker, { HueSlider, Panel1 } from "reanimated-color-picker";
import { useTranslation } from "react-i18next";
import { Zone } from "../../db/database";
import { DEFAULT_FILL_OPACITY } from "../../db/repository";
import { useDraft } from "../../hooks/useDraft";
import { useAppTheme } from "../../theme/useAppTheme";
import { getReadableTextColor, hexToRgba, sanitizeHex } from "../../utils/color";
import { PRESET_COLORS } from "../../utils/colors";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import { Card, ColorDot, DangerButton, FieldRow, StackedRow, SwitchRow } from "./base/SheetUI";
import { useSheetAction } from "./base/useSheetAction";

const DEFAULT_COLOR = "#4A90D9";
const NAME_LABEL_WIDTH = 56;

export type ZoneFormValues = {
  name: string;
  color: string;
  fillOpacity: number;
  checklist: boolean;
  shopUnchecked: boolean;
};

type Props = {
  open: boolean;
  // Null for a new zone.
  zone: Zone | null;
  onClose: () => void;
  onSave: (values: ZoneFormValues) => Promise<void | (() => void)>;
  // Edit only. Resolves to false when the user backed out, else to what to do
  // once the sheet is closed.
  onDelete?: () => Promise<false | (() => void)>;
};

export function ZoneSheet({ open, zone, onClose, onSave, onDelete }: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const sheet = useRef<AppSheetHandle>(null);
  const run = useSheetAction(sheet);
  const { draft, patch, dirty } = useDraft<ZoneFormValues>(open, () => ({
    name: zone?.name ?? "",
    color: sanitizeHex(zone?.color, DEFAULT_COLOR),
    fillOpacity: zone?.fill_opacity ?? DEFAULT_FILL_OPACITY,
    checklist: !!zone?.checklist,
    shopUnchecked: !!zone?.shop_unchecked,
  }));
  const { draft: view, patch: setView } = useDraft<{ colorPage: boolean; picked: string }>(
    open,
    () => ({ colorPage: false, picked: DEFAULT_COLOR })
  );

  // A colour picked on its page but not confirmed yet. Closing the sheet from
  // there asks about it like any other change, and "Enregistrer" keeps it.
  const colorPending =
    view.colorPage && view.picked.toLowerCase() !== draft.color.toLowerCase();

  const canSave = draft.name.trim().length > 0;
  const save = () => {
    if (!canSave) return;
    run(() =>
      onSave({
        ...draft,
        name: draft.name.trim(),
        color: colorPending ? view.picked : draft.color,
        shopUnchecked: draft.checklist && draft.shopUnchecked,
      })
    );
  };
  const remove = async () => {
    const after = await onDelete?.();
    if (after) run(async () => after);
  };

  const isPreset = PRESET_COLORS.some((c) => c.toLowerCase() === draft.color.toLowerCase());
  const percent = t("zone.percent", { value: Math.round(draft.fillOpacity * 100) });

  const form = (
    <>
      <View
        style={[
          styles.preview,
          { borderColor: draft.color, backgroundColor: hexToRgba(draft.color, draft.fillOpacity) },
        ]}
        accessible={false}
      >
        <Text
          numberOfLines={2}
          style={[
            styles.previewName,
            { color: getReadableTextColor(draft.color, draft.fillOpacity, palette.sheetBackground) },
          ]}
        >
          {draft.name.trim() || t("map.new_zone")}
        </Text>
      </View>

      <Card>
        <FieldRow
          key="name"
          label={t("zone.name")}
          labelWidth={NAME_LABEL_WIDTH}
          value={draft.name}
          onChangeText={(name) => patch({ name })}
          placeholder={t("zone.zone_name_example")}
          returnKeyType="done"
        />
        <StackedRow key="color" label={t("map.color")}>
          <View style={styles.swatches} accessibilityRole="radiogroup">
            {PRESET_COLORS.map((color, index) => {
              const selected = color.toLowerCase() === draft.color.toLowerCase();
              return (
                <Pressable
                  key={color}
                  accessibilityRole="radio"
                  accessibilityLabel={t("zone.color_number", { number: index + 1 })}
                  accessibilityState={{ checked: selected }}
                  onPress={() => patch({ color })}
                  style={styles.swatchCell}
                >
                  <View
                    style={[styles.swatchRing, { borderColor: selected ? palette.kitAction : "transparent" }]}
                  >
                    <ColorDot color={color} size={34} />
                  </View>
                </Pressable>
              );
            })}
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => setView({ colorPage: true, picked: draft.color })}
            style={styles.otherColor}
          >
            <Text style={[styles.otherColorText, { color: palette.kitAction }]}>
              {t("zone.other_color")}
            </Text>
            {!isPreset && <ColorDot color={draft.color} size={24} />}
          </Pressable>
        </StackedRow>
        {!!zone && (
          <View key="fill" style={styles.fill}>
            <View style={styles.fillLabels}>
              <Text style={[styles.fillLabel, { color: palette.sheetMuted }]}>{t("zone.fill")}</Text>
              <Text style={[styles.fillValue, { color: palette.onSurface }]}>{percent}</Text>
            </View>
            <Slider
              accessibilityLabel={t("zone.fill")}
              accessibilityValue={{ text: percent }}
              style={styles.slider}
              minimumValue={0.1}
              maximumValue={1}
              step={0.05}
              value={draft.fillOpacity}
              onValueChange={(value) => patch({ fillOpacity: Math.round(value * 100) / 100 })}
              minimumTrackTintColor={palette.kitAction}
              maximumTrackTintColor={palette.sheetMuted}
              thumbTintColor={palette.kitAction}
            />
          </View>
        )}
      </Card>

      <Card>
        <SwitchRow
          key="checklist"
          label={t("zone.checklist")}
          value={draft.checklist}
          onChange={(checklist) => patch({ checklist })}
        />
        {!!zone && draft.checklist && (
          <SwitchRow
            key="shop"
            label={t("zone.shop_unchecked")}
            hint={t("zone.shop_unchecked_hint")}
            value={draft.shopUnchecked}
            onChange={(shopUnchecked) => patch({ shopUnchecked })}
          />
        )}
      </Card>

      {onDelete && <DangerButton label={t("zone.delete_zone")} onPress={remove} />}
    </>
  );

  const colorPage = (
    // Its gestures need a root of their own inside the sheet on Android.
    <GestureHandlerRootView style={styles.gestureRoot}>
      <ColorPicker
        // Read once: feeding every step back would fight the finger.
        value={draft.color}
        onChangeJS={(colors) => {
          if (colors.hex) setView({ picked: sanitizeHex(colors.hex).slice(0, 7) });
        }}
        style={styles.picker}
      >
        <Panel1 style={styles.panel} />
        <HueSlider style={styles.hue} />
      </ColorPicker>
      <Card>
        <View style={styles.pickedRow}>
          <ColorDot color={view.picked} size={30} />
          <Text style={[styles.pickedHex, { color: palette.onSurface }]}>
            {view.picked.toUpperCase()}
          </Text>
        </View>
      </Card>
    </GestureHandlerRootView>
  );

  const back = () => setView({ colorPage: false });

  return (
    <AppSheet
      ref={sheet}
      open={open}
      onClose={onClose}
      title={view.colorPage ? t("map.color") : t(zone ? "zone.edit_zone" : "map.new_zone")}
      page={view.colorPage ? { key: "color", backLabel: t("nav.zone"), onBack: back } : null}
      // The colour panel is dragged in every direction.
      draggable={!view.colorPage}
      primary={
        view.colorPage
          ? {
              label: t("zone.choose"),
              onPress: () => {
                patch({ color: view.picked });
                back();
              },
            }
          : { label: t(zone ? "zone.save" : "map.create"), onPress: save, disabled: !canSave }
      }
      guard={{ dirty: dirty || colorPending, canSave, onSave: save }}
    >
      {view.colorPage ? colorPage : form}
    </AppSheet>
  );
}

const styles = StyleSheet.create({
  preview: {
    height: 96,
    borderRadius: 16,
    borderWidth: 3,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  previewName: { fontSize: 18, fontWeight: "700", textAlign: "center" },
  swatches: { flexDirection: "row", flexWrap: "wrap", rowGap: 6 },
  swatchCell: { width: "20%", minHeight: 48, alignItems: "center", justifyContent: "center" },
  swatchRing: { padding: 3, borderWidth: 3, borderRadius: 24 },
  otherColor: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 10,
    minHeight: 44,
    marginVertical: -8,
  },
  otherColorText: { fontSize: 16 },
  fill: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  fillLabels: { flexDirection: "row" },
  fillLabel: { flex: 1, fontSize: 16 },
  fillValue: { fontSize: 16 },
  slider: { width: "100%", height: 44 },
  gestureRoot: { flexGrow: 1, gap: 14 },
  picker: { gap: 14 },
  panel: { height: 220, borderRadius: 16 },
  hue: { height: 30, borderRadius: 15 },
  pickedRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 16 },
  pickedHex: { fontSize: 17 },
});
