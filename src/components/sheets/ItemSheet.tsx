import React, { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Platform, StyleSheet, Text, View } from "react-native";
import type { TextInputInstance } from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useTranslation } from "react-i18next";
import { Item, ItemInput, Season, ZoneWithCount } from "../../db/database";
import { listItemsForZone } from "../../db/repository";
import { useDraft } from "../../hooks/useDraft";
import { useAppStore } from "../../store/useAppStore";
import { useAppTheme } from "../../theme/useAppTheme";
import { formatLongDate, formatLongIso, parseIsoDate, toIsoDate } from "../../utils/date";
import {
  ancestorsOf,
  childrenByParent,
  descendantsOf,
  indexById,
  parentOptions,
} from "../../utils/itemTree";
import { DEFAULT_REMINDER_DAYS, MAX_REMINDER_DAYS, reminderDate } from "../../utils/reminder";
import { EMPTY_TAGS, toggleTagId } from "../../utils/tags";
import { Stepper } from "../Stepper";
import { TagActionChip, TagChip } from "../TagChip";
import { TagDisc } from "../TagDisc";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import {
  Card,
  Chip,
  ColorDot,
  ControlRow,
  DangerButton,
  FieldRow,
  LinkRow,
  PickRow,
  PillChoice,
  StackedRow,
  SwitchRow,
} from "./base/SheetUI";
import { useSheetAction } from "./base/useSheetAction";
import { ParentPickList } from "./ParentPickList";
import { useNewTagPage } from "./TagForm";

export type ItemFormValues = { zoneId: string; parentId: string | null; input: ItemInput };

type Props = {
  open: boolean;
  onClose: () => void;
  // The item being edited, null for a new one.
  item: Item | null;
  // The zones it can go in: those of its own location.
  zones: ZoneWithCount[];
  // Where a new item goes unless the user says otherwise.
  initialZoneId?: string;
  initialParentId?: string | null;
  // May return something to do once the sheet is closed.
  onSave: (values: ItemFormValues) => Promise<void | (() => void)>;
  // Edit only. Resolves to false when the user backed out, and may also return
  // something to do once the sheet is closed.
  onDelete?: () => Promise<false | (() => void)>;
};

type Draft = {
  name: string;
  notes: string;
  zoneId: string;
  parentId: string | null;
  season: Season;
  expirationDate: string | null;
  reminderDays: number;
  quantity: number;
  minQuantity: number | null;
  tagIds: string[];
};

type Page = "zone" | "parent" | "date";

const REMINDER_PRESETS = [0, 3, 7, 30];
const REMINDER_LABELS: Record<number, string> = {
  0: "zone.reminder_same_day",
  3: "zone.reminder_3_days",
  7: "zone.reminder_1_week",
  30: "zone.reminder_1_month",
};

// Adds or edits an item. Everything that isn't needed most of the time is
// folded under "Plus d'options".
export function ItemSheet({
  open,
  onClose,
  item,
  zones,
  initialZoneId = "",
  initialParentId = null,
  onSave,
  onDelete,
}: Props) {
  const { t, i18n } = useTranslation();
  const { palette, isDark } = useAppTheme();
  const remindersEnabled = useAppStore((s) => s.remindersEnabled);
  const tags = useAppStore((s) => s.tags);
  const itemTags = useAppStore((s) => s.itemTags);
  const newTag = useNewTagPage(open);
  const sheet = useRef<AppSheetHandle>(null);
  const nameRef = useRef<TextInputInstance>(null);
  const run = useSheetAction(sheet);

  const { draft, initial, patch, dirty } = useDraft<Draft>(open, () => ({
    name: item?.name ?? "",
    notes: item?.notes ?? "",
    zoneId: item?.zone_id ?? initialZoneId,
    parentId: item ? item.parent_id ?? null : initialParentId,
    season: item?.season ?? "none",
    expirationDate: item?.expiration_date ?? null,
    reminderDays: item?.reminder_days ?? DEFAULT_REMINDER_DAYS,
    quantity: item?.quantity ?? 1,
    minQuantity: item?.min_quantity ?? null,
    tagIds: ((item && itemTags.get(item.id)) ?? EMPTY_TAGS).map((tag) => tag.id),
  }));

  // How the sheet looks, which is nothing to save.
  const { draft: view, patch: setView } = useDraft<{
    page: Page | null;
    moreOpen: boolean;
    tagsOpen: boolean;
    customReminder: boolean;
    // Date being picked on its page, kept only once confirmed.
    pickedDate: string;
    androidPicker: boolean;
  }>(open, () => ({
    page: null,
    moreOpen: item
      ? item.parent_id !== null ||
        item.quantity !== 1 ||
        item.min_quantity !== null ||
        item.season !== "none" ||
        item.expiration_date !== null ||
        itemTags.has(item.id)
      : initialParentId !== null,
    tagsOpen: false,
    customReminder: !!item && !REMINDER_PRESETS.includes(item.reminder_days),
    pickedDate: "",
    androidPicker: false,
  }));

  const zone = zones.find((z) => z.id === draft.zoneId);

  // What the item could be stored inside, in the zone it is going to.
  const [zoneItems, setZoneItems] = useState<Item[]>([]);
  const itemId = item?.id ?? null;
  const itemZoneId = item?.zone_id ?? null;
  useEffect(() => {
    if (!open || !draft.zoneId) return;
    let cancelled = false;
    (async () => {
      const here = await listItemsForZone(draft.zoneId);
      if (itemId && itemZoneId && itemZoneId !== draft.zoneId) {
        // Moving in with its contents, which count against the nesting limit.
        const before = await listItemsForZone(itemZoneId);
        const self = before.find((i) => i.id === itemId);
        if (self) {
          here.push({ ...self, parent_id: null }, ...descendantsOf(itemId, childrenByParent(before)));
        }
      }
      if (!cancelled) setZoneItems(here);
    })().catch((e) => console.warn("Loading the zone's items failed", e));
    return () => {
      cancelled = true;
    };
  }, [open, draft.zoneId, itemId, itemZoneId]);
  const parents = useMemo(() => parentOptions(zoneItems, itemId), [zoneItems, itemId]);
  const parentName = draft.parentId
    ? zoneItems.find((i) => i.id === draft.parentId)?.name ?? ""
    : t("zone.parent_none");

  // Tags that come with the group it is in. `from` is the group's name.
  const inheritedTags = useMemo(() => {
    if (!draft.parentId) return [];
    const byId = indexById(zoneItems);
    const parent = byId.get(draft.parentId);
    const groups = parent ? [parent, ...ancestorsOf(parent.id, byId)] : [];
    return tags.flatMap((tag) => {
      const group = groups.find((g) => itemTags.get(g.id)?.some((other) => other.id === tag.id));
      return group ? [{ tag, from: group.name }] : [];
    });
  }, [draft.parentId, zoneItems, tags, itemTags]);
  const ownTags = tags.filter((tag) => draft.tagIds.includes(tag.id));
  const shownTags = tags.filter(
    (tag) => ownTags.includes(tag) || inheritedTags.some((inherited) => inherited.tag.id === tag.id)
  );

  const createTag = async () => {
    try {
      const tag = await newTag.create();
      if (tag && !draft.tagIds.includes(tag.id)) {
        patch({ tagIds: toggleTagId(draft.tagIds, tag.id, useAppStore.getState().tags) });
      }
      newTag.hide();
    } catch (e) {
      console.warn("Creating the tag failed", e);
      Alert.alert(t("settings.error"), t("kit.save_error"));
    }
  };

  // A date picked on its page but not confirmed yet. Closing the sheet from
  // there asks about it like any other change, and "Enregistrer" keeps it.
  const datePending =
    view.page === "date" &&
    view.pickedDate !== "" &&
    view.pickedDate !== (draft.expirationDate ?? toIsoDate(new Date()));

  const canSave = draft.name.trim().length > 0 && !!zone;
  const save = () => {
    if (!canSave) return;
    run(async () => {
      // Typed on its page but not created yet: same rule as the date.
      const pendingTag = newTag.pending ? await newTag.create() : undefined;
      const tagIds =
        pendingTag && !draft.tagIds.includes(pendingTag.id)
          ? [...draft.tagIds, pendingTag.id]
          : draft.tagIds;
      return onSave({
        zoneId: draft.zoneId,
        parentId: draft.parentId,
        input: {
          name: draft.name.trim(),
          notes: draft.notes.trim(),
          season: draft.season,
          expirationDate: datePending ? view.pickedDate : draft.expirationDate,
          reminderDays: draft.reminderDays,
          quantity: draft.quantity,
          minQuantity: draft.minQuantity,
          tagIds,
        },
      });
    });
  };

  const remove = async () => {
    const after = await onDelete?.();
    if (after) run(async () => after);
  };

  const pickZone = (zoneId: string) => {
    if (zoneId !== draft.zoneId) {
      // What it was stored in stays behind in the other zone. Coming back to
      // the first zone puts everything as it was.
      patch({ zoneId, parentId: zoneId === initial.zoneId ? initial.parentId : null });
    }
    setView({ page: null });
  };

  const openDate = () => {
    if (Platform.OS === "android") {
      setView({ androidPicker: true });
      return;
    }
    setView({ page: "date", pickedDate: draft.expirationDate ?? toIsoDate(new Date()) });
  };

  const back = () => setView({ page: null });
  const pages: Record<Page, string> = {
    zone: t("nav.zone"),
    parent: t("zone.parent_field"),
    date: t("zone.expiration_page"),
  };

  const trigger = draft.expirationDate
    ? reminderDate(draft.expirationDate, draft.reminderDays)
    : null;
  const triggerPast = !!trigger && trigger.getTime() <= Date.now();
  const triggerText = trigger
    ? t(
        triggerPast
          ? "zone.reminder_past"
          : remindersEnabled
            ? "zone.reminder_on"
            : "zone.reminder_on_disabled",
        { date: formatLongDate(trigger, i18n.language) }
      )
    : "";

  const clearDate = (
    <DangerButton
      key="clear-date"
      label={t("zone.expiration_remove")}
      onPress={() => {
        patch({ expirationDate: null });
        back();
      }}
    />
  );

  const form = (
    <>
      <Card>
        <FieldRow
          key="name"
          label={t("zone.name")}
          inputRef={nameRef}
          value={draft.name}
          onChangeText={(name) => patch({ name })}
          placeholder={t("zone.name_example")}
          returnKeyType="done"
        />
        <LinkRow
          key="zone"
          label={t("nav.zone")}
          left={zone && <ColorDot color={zone.color} />}
          value={zone?.name ?? ""}
          onPress={() => setView({ page: "zone" })}
        />
        <FieldRow
          key="notes"
          label={t("zone.notes")}
          value={draft.notes}
          onChangeText={(notes) => patch({ notes })}
          placeholder={t("zone.notes_empty")}
          multiline
        />
      </Card>

      <Card>
        <LinkRow
          key="more"
          label={t("zone.more_options")}
          expanded={view.moreOpen}
          onPress={() => setView({ moreOpen: !view.moreOpen })}
        />
        {view.moreOpen && (
          <LinkRow
            key="tags"
            wideLabel
            label={t("tags.title")}
            left={
              !view.tagsOpen && shownTags.length > 0 ? (
                <View style={styles.discs}>
                  {shownTags.map((tag) => (
                    <TagDisc key={tag.id} tag={tag} size={26} />
                  ))}
                </View>
              ) : undefined
            }
            value={!view.tagsOpen && shownTags.length === 0 ? t("season.none") : undefined}
            accessibilityValue={shownTags.map((tag) => tag.name).join(", ")}
            expanded={view.tagsOpen}
            onPress={() => setView({ tagsOpen: !view.tagsOpen })}
          />
        )}
        {view.moreOpen && view.tagsOpen && (
          <View key="tag-list" style={styles.tagList}>
            <View style={styles.chips}>
              {tags
                // One that comes with the group is named underneath instead.
                .filter((tag) => ownTags.includes(tag) || !shownTags.includes(tag))
                .map((tag) => (
                  <TagChip
                    key={tag.id}
                    tag={tag}
                    state={ownTags.includes(tag) ? "on" : "off"}
                    onPress={() => patch({ tagIds: toggleTagId(draft.tagIds, tag.id, tags) })}
                  />
                ))}
              <TagActionChip icon="plus" label={t("tags.new_short")} onPress={newTag.show} />
            </View>
            {inheritedTags.map(({ tag, from }) => (
              <View key={tag.id} style={styles.inherited}>
                <TagDisc tag={tag} />
                <Text style={[styles.inheritedText, { color: palette.sheetMuted }]}>
                  {t("tags.inherited", { tag: tag.name, name: from })}
                </Text>
              </View>
            ))}
          </View>
        )}
        {view.moreOpen && (parents.length > 0 || draft.parentId !== null) && (
          <LinkRow
            key="parent"
            label={t("zone.parent_field")}
            value={parentName}
            onPress={() => setView({ page: "parent" })}
          />
        )}
        {view.moreOpen && (
          <ControlRow key="quantity" label={t("zone.quantity")}>
            <Stepper
              value={draft.quantity}
              onChange={(quantity) => patch({ quantity })}
              accessibilityLabel={t("zone.quantity")}
            />
          </ControlRow>
        )}
        {view.moreOpen && (
          <SwitchRow
            key="low"
            muted
            label={t("zone.low_switch")}
            value={draft.minQuantity !== null}
            onChange={(on) => patch({ minQuantity: on ? initial.minQuantity ?? 1 : null })}
          />
        )}
        {view.moreOpen && draft.minQuantity !== null && (
          <ControlRow key="low-at" label={t("zone.low_at")}>
            <Stepper
              value={draft.minQuantity}
              onChange={(minQuantity) => patch({ minQuantity })}
              accessibilityLabel={t("zone.low_at")}
            />
          </ControlRow>
        )}
        {view.moreOpen && (
          <StackedRow key="season" label={t("zone.season")}>
            <PillChoice<Season>
              value={draft.season}
              onChange={(season) => patch({ season })}
              options={[
                { value: "none", label: t("season.none") },
                { value: "summer", label: t("season.summer"), icon: "weather-sunny", iconOnly: true },
                { value: "winter", label: t("season.winter"), icon: "snowflake", iconOnly: true },
              ]}
            />
          </StackedRow>
        )}
        {view.moreOpen && (
          <LinkRow
            key="date"
            wideLabel
            label={t("zone.expiration_date")}
            value={
              draft.expirationDate
                ? formatLongIso(draft.expirationDate, i18n.language)
                : t("zone.expiration_none")
            }
            onPress={openDate}
          />
        )}
        {view.moreOpen && draft.expirationDate !== null && (
          <StackedRow key="reminder" label={t("zone.reminder")}>
            <View style={styles.chips} accessibilityRole="radiogroup">
              {REMINDER_PRESETS.map((days) => (
                <Chip
                  key={days}
                  label={t(REMINDER_LABELS[days])}
                  selected={!view.customReminder && draft.reminderDays === days}
                  onPress={() => {
                    patch({ reminderDays: days });
                    setView({ customReminder: false });
                  }}
                />
              ))}
              <Chip
                label={t("zone.reminder_other")}
                selected={view.customReminder}
                onPress={() => setView({ customReminder: true })}
              />
            </View>
            {view.customReminder && (
              <View style={styles.customReminder}>
                <Stepper
                  value={draft.reminderDays}
                  max={MAX_REMINDER_DAYS}
                  onChange={(reminderDays) => patch({ reminderDays })}
                  accessibilityLabel={t("zone.reminder")}
                  lessLabel={t("zone.reminder_less")}
                  moreLabel={t("zone.reminder_more")}
                />
                <Text style={[styles.customText, { color: palette.onSurface }]}>
                  {t("zone.reminder_days_before", { count: draft.reminderDays })}
                </Text>
              </View>
            )}
            <Text
              accessibilityLiveRegion="polite"
              style={[
                styles.reminderInfo,
                { color: triggerPast || !remindersEnabled ? palette.sheetWarning : palette.sheetMuted },
              ]}
            >
              {triggerText}
            </Text>
          </StackedRow>
        )}
      </Card>

      {/* iPhone and web have this button on the calendar page; Android's own
          calendar has none. */}
      {Platform.OS === "android" && view.moreOpen && draft.expirationDate !== null && clearDate}

      {onDelete && <DangerButton label={t("zone.delete_item")} onPress={remove} />}
    </>
  );

  const zonePage = (
    <Card>
      {zones.map((z) => (
        <PickRow
          key={z.id}
          label={z.name}
          dot={z.color}
          selected={z.id === draft.zoneId}
          onPress={() => pickZone(z.id)}
        />
      ))}
    </Card>
  );

  const parentPage = (
    <ParentPickList
      options={parents}
      selectedId={draft.parentId}
      onPick={(parentId) => {
        patch({ parentId });
        back();
      }}
    />
  );

  const datePage = (
    <>
      <Card style={styles.calendar}>
        {Platform.OS === "web" ? (
          // The date picker has no web version: the browser's own does the job.
          React.createElement("input", {
            type: "date",
            value: view.pickedDate,
            "aria-label": t("zone.expiration_date"),
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              setView({ pickedDate: e.target.value }),
            style: {
              fontFamily: "system-ui, sans-serif",
              fontSize: 18,
              height: 52,
              width: "100%",
              boxSizing: "border-box",
              border: "none",
              background: "transparent",
              color: palette.onSurface,
              colorScheme: isDark ? "dark" : "light",
            },
          })
        ) : (
          <DateTimePicker
            value={parseIsoDate(view.pickedDate || toIsoDate(new Date()))}
            mode="date"
            display="inline"
            locale={i18n.language}
            themeVariant={isDark ? "dark" : "light"}
            accentColor={palette.kitAction}
            onValueChange={(_event, date) => setView({ pickedDate: toIsoDate(date) })}
          />
        )}
      </Card>
      {draft.expirationDate !== null && clearDate}
    </>
  );

  return (
    <AppSheet
      ref={sheet}
      open={open}
      onClose={onClose}
      title={
        newTag.visible
          ? newTag.title
          : view.page
            ? pages[view.page]
            : t(item ? "zone.edit_item" : "zone.new_item")
      }
      page={
        newTag.visible
          ? { key: "tag", backLabel: t("zone.item_kind_label"), onBack: newTag.hide }
          : view.page
            ? { key: view.page, backLabel: t("zone.item_kind_label"), onBack: back }
            : null
      }
      primary={
        newTag.visible
          ? { label: newTag.createLabel, onPress: createTag, disabled: !newTag.canCreate }
          : view.page === "date"
          ? {
              label: t("zone.choose"),
              disabled: !view.pickedDate,
              onPress: () => {
                patch({ expirationDate: view.pickedDate });
                back();
              },
            }
          : view.page
            ? undefined
            : { label: t("zone.save"), onPress: save, disabled: !canSave }
      }
      guard={{ dirty: dirty || datePending || newTag.pending, canSave, onSave: save }}
      onWillOpen={item ? undefined : () => nameRef.current?.focus()}
    >
      {newTag.visible
        ? newTag.content
        : view.page === "zone"
        ? zonePage
        : view.page === "parent"
          ? parentPage
          : view.page === "date"
            ? datePage
            : form}
      {Platform.OS === "android" && view.androidPicker && (
        // A window of the system's own, above the sheet.
        <DateTimePicker
          value={parseIsoDate(draft.expirationDate ?? toIsoDate(new Date()))}
          mode="date"
          onValueChange={(_event, date) => {
            setView({ androidPicker: false });
            patch({ expirationDate: toIsoDate(date) });
          }}
          onDismiss={() => setView({ androidPicker: false })}
        />
      )}
    </AppSheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  discs: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    flexShrink: 1,
    gap: 6,
    paddingVertical: 8,
  },
  // Right under its row, which says what it is.
  tagList: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14, gap: 10 },
  inherited: { flexDirection: "row", alignItems: "center", gap: 8 },
  inheritedText: { flex: 1, fontSize: 14, lineHeight: 19 },
  customReminder: { flexDirection: "row", alignItems: "center", gap: 4 },
  customText: { flex: 1, fontSize: 16, fontWeight: "600" },
  reminderInfo: { fontSize: 14, lineHeight: 19 },
  calendar: { paddingHorizontal: 10, paddingVertical: 4 },
});
