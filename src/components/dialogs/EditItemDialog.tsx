import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, useWindowDimensions } from "react-native";
import { Dialog, Portal, TextInput, Button, SegmentedButtons } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { Item, ItemInput, Season } from "../../db/database";
import { useTextSelectionFix } from "../../hooks/useTextSelectionFix";
import { ExpirationField } from "../ExpirationField";
import { QuantityField } from "../QuantityField";
import { ParentPickerField } from "../ParentPickerField";
import { ParentOption } from "../../utils/itemTree";

type Props = {
  item: Item | null;
  // Where the item can be stored (see itemTree.parentOptions). The "Dans :"
  // field only shows when given — screens without the zone's items at hand
  // (search, out of the van) leave it out, and the parent stays unchanged.
  parentOptions?: ParentOption[];
  // Name of the item's current parent, shown when it isn't an option.
  currentParentName?: string;
  onCancel: () => void;
  onSave: (
    input: ItemInput,
    // undefined when the field wasn't shown.
    parentId?: string | null
  ) => void;
};

export function EditItemDialog({ item, parentOptions, currentParentName, onCancel, onSave }: Props) {
  const { t } = useTranslation();
  const { height: windowHeight } = useWindowDimensions();
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [season, setSeason] = useState<Season>("none");
  const [expirationDate, setExpirationDate] = useState<string | null>(null);
  const [reminderDaysText, setReminderDaysText] = useState("7");
  const [quantity, setQuantity] = useState(1);
  const [minQuantity, setMinQuantity] = useState<number | null>(null);
  const [parentId, setParentId] = useState<string | null>(null);
  const nameSelection = useTextSelectionFix();
  const notesSelection = useTextSelectionFix();
  const reminderDaysSelection = useTextSelectionFix();

  useEffect(() => {
    if (item) {
      setName(item.name);
      setNotes(item.notes);
      setSeason(item.season);
      setExpirationDate(item.expiration_date);
      setReminderDaysText(String(item.reminder_days));
      setQuantity(item.quantity);
      setMinQuantity(item.min_quantity);
      setParentId(item.parent_id ?? null);
      nameSelection.resetSelection();
      notesSelection.resetSelection();
      reminderDaysSelection.resetSelection();
    }
  }, [item]);

  const handleSave = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const reminderDays = Math.max(1, parseInt(reminderDaysText, 10) || 7);
    onSave(
      {
        name: trimmed,
        notes: notes.trim(),
        season,
        expirationDate,
        reminderDays,
        quantity,
        minQuantity,
      },
      parentOptions ? parentId : undefined
    );
  };

  return (
    <Portal>
      <Dialog visible={!!item} onDismiss={onCancel}>
        <Dialog.Title>{t("zone.edit_item")}</Dialog.Title>
        <Dialog.ScrollArea style={[styles.scrollArea, { maxHeight: windowHeight * 0.6 }]}>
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
            {!!parentOptions && (parentOptions.length > 0 || parentId !== null) && (
              <ParentPickerField
                options={parentOptions}
                value={parentId}
                currentName={currentParentName}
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
          <Button onPress={handleSave} disabled={!name.trim()}>
            {t("zone.save")}
          </Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

const styles = StyleSheet.create({
  input: { marginBottom: 12 },
  // The form can be taller than a small phone, so it scrolls; without the
  // area's own rules, which only make sense around a list.
  scrollArea: { paddingHorizontal: 0, borderTopWidth: 0, borderBottomWidth: 0 },
  form: { paddingHorizontal: 24 },
});
