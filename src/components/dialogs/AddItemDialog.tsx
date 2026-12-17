import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions } from "react-native";
import { Dialog, Portal, TextInput, Button, SegmentedButtons, List } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { ItemInput, Season, ZoneWithCount } from "../../db/database";
import { useTextSelectionFix } from "../../hooks/useTextSelectionFix";
import { ExpirationField } from "../ExpirationField";
import { QuantityField } from "../QuantityField";
import { ParentPickerField } from "../ParentPickerField";
import { ParentOption } from "../../utils/itemTree";

type Props = {
  visible: boolean;
  zones: ZoneWithCount[];
  zoneId: string;
  zoneLocked?: boolean;
  // Items of the zone the new one can be stored inside. The "Dans :" field
  // only shows when given (the zone screen does; the map's quick add, whose
  // zone can change, doesn't).
  parentOptions?: ParentOption[];
  // Preselected parent ("Ajouter dedans" from an item's menu).
  initialParentId?: string | null;
  onCancel: () => void;
  onSave: (zoneId: string, input: ItemInput, parentId: string | null) => void;
};

export function AddItemDialog({
  visible,
  zones,
  zoneId,
  zoneLocked = false,
  parentOptions,
  initialParentId = null,
  onCancel,
  onSave,
}: Props) {
  const { t } = useTranslation();
  const { height: windowHeight } = useWindowDimensions();
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [season, setSeason] = useState<Season>("none");
  const [selectedZoneId, setSelectedZoneId] = useState(zoneId);
  const [zonePickerVisible, setZonePickerVisible] = useState(false);
  const [expirationDate, setExpirationDate] = useState<string | null>(null);
  const [reminderDaysText, setReminderDaysText] = useState("7");
  const [quantity, setQuantity] = useState(1);
  const [minQuantity, setMinQuantity] = useState<number | null>(null);
  const [parentId, setParentId] = useState<string | null>(initialParentId);
  const nameSelection = useTextSelectionFix();
  const notesSelection = useTextSelectionFix();
  const reminderDaysSelection = useTextSelectionFix();

  useEffect(() => {
    if (visible) {
      setName("");
      setNotes("");
      setSeason("none");
      setSelectedZoneId(zoneId);
      setExpirationDate(null);
      setReminderDaysText("7");
      setQuantity(1);
      setMinQuantity(null);
      setParentId(initialParentId);
      nameSelection.resetSelection();
      notesSelection.resetSelection();
      reminderDaysSelection.resetSelection();
    }
  }, [visible, zoneId, initialParentId]);

  const handleSave = () => {
    const trimmed = name.trim();
    if (!trimmed || !selectedZoneId) return;
    const reminderDays = Math.max(1, parseInt(reminderDaysText, 10) || 7);
    onSave(
      selectedZoneId,
      {
        name: trimmed,
        notes: notes.trim(),
        season,
        expirationDate,
        reminderDays,
        quantity,
        minQuantity,
      },
      parentOptions ? parentId : null
    );
  };

  const selectedZone = zones.find((z) => z.id === selectedZoneId);

  return (
    <>
      <Portal>
        <Dialog visible={visible} onDismiss={onCancel}>
          <Dialog.Title>{t("zone.new_item")}</Dialog.Title>
          <Dialog.ScrollArea style={[styles.formArea, { maxHeight: windowHeight * 0.6 }]}>
            <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
              <TextInput
                mode="outlined"
                label={t("zone.name")}
                value={name}
                onChangeText={setName}
                selection={nameSelection.selection}
                onSelectionChange={nameSelection.onSelectionChange}
                style={styles.input}
              />
              {zoneLocked ? (
                <TextInput
                  mode="outlined"
                  label={t("nav.zone")}
                  value={selectedZone?.name ?? ""}
                  editable={false}
                  style={styles.input}
                />
              ) : (
                <Pressable onPress={() => setZonePickerVisible(true)}>
                  <TextInput
                    mode="outlined"
                    label={t("nav.zone")}
                    value={selectedZone?.name ?? ""}
                    editable={false}
                    pointerEvents="none"
                    right={<TextInput.Icon icon="menu-down" />}
                    style={styles.input}
                  />
                </Pressable>
              )}
              {!!parentOptions && (parentOptions.length > 0 || parentId !== null) && (
                <ParentPickerField
                  options={parentOptions}
                  value={parentId}
                  onChange={setParentId}
                  style={styles.input}
                />
              )}
              <TextInput
                mode="outlined"
                label={t("zone.notes")}
                value={notes}
                onChangeText={setNotes}
                selection={notesSelection.selection}
                onSelectionChange={notesSelection.onSelectionChange}
                multiline
                style={styles.input}
              />
              <QuantityField
                quantity={quantity}
                minQuantity={minQuantity}
                onChangeQuantity={setQuantity}
                onChangeMinQuantity={setMinQuantity}
              />
              <SegmentedButtons
                value={season}
                onValueChange={(v) => setSeason(v as Season)}
                style={styles.input}
                buttons={[
                  { value: "none", label: t("season.none") },
                  { value: "summer", icon: "weather-sunny", accessibilityLabel: t("season.summer") },
                  { value: "winter", icon: "snowflake", accessibilityLabel: t("season.winter") },
                ]}
              />
              <ExpirationField
                expirationDate={expirationDate}
                reminderDaysText={reminderDaysText}
                onChangeExpirationDate={setExpirationDate}
                onChangeReminderDaysText={setReminderDaysText}
                reminderDaysSelection={reminderDaysSelection.selection}
                onReminderDaysSelectionChange={reminderDaysSelection.onSelectionChange}
              />
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button onPress={onCancel}>{t("map.cancel")}</Button>
            <Button onPress={handleSave} disabled={!name.trim() || !selectedZoneId}>
              {t("zone.save")}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      {!zoneLocked && (
        <Portal>
          <Dialog visible={zonePickerVisible} onDismiss={() => setZonePickerVisible(false)}>
            <Dialog.Title>{t("nav.zone")}</Dialog.Title>
            <Dialog.ScrollArea style={styles.scrollArea}>
              <ScrollView>
                {zones.map((zone) => (
                  <List.Item
                    key={zone.id}
                    title={zone.name}
                    style={{ backgroundColor: zone.color + "33" }}
                    onPress={() => {
                      setSelectedZoneId(zone.id);
                      setZonePickerVisible(false);
                    }}
                  />
                ))}
              </ScrollView>
            </Dialog.ScrollArea>
          </Dialog>
        </Portal>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  input: { marginBottom: 12 },
  // The form can be taller than a small phone, so it scrolls; without the
  // area's own rules, which only make sense around a list.
  formArea: { paddingHorizontal: 0, borderTopWidth: 0, borderBottomWidth: 0 },
  form: { paddingHorizontal: 24 },
  scrollArea: { maxHeight: 400 },
});
