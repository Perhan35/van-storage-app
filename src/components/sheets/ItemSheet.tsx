import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Platform, StyleSheet, Text, View } from "react-native";
import type { TextInputInstance } from "react-native";
import { Icon } from "react-native-paper";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useTranslation } from "react-i18next";
import { Item, ItemInput, Season, ZoneWithCount } from "../../db/database";
import { findItemsByBarcode, listItemsForZone } from "../../db/repository";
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
import { lookupProductName, NO_LOOKUP, offerProductLookup, ProductLookup } from "../../utils/productLookup";
import { DEFAULT_REMINDER_DAYS, MAX_REMINDER_DAYS, reminderDate } from "../../utils/reminder";
import { EMPTY_TAGS, toggleTagId } from "../../utils/tags";
import { SeasonBadge } from "../SeasonBadge";
import { Stepper } from "../Stepper";
import { TagActionChip, TagChip } from "../TagChip";
import { TagDisc } from "../TagDisc";
import { ProductScanner } from "../scan/ProductScanner";
import { placeOfItem } from "../scan/ScannedItemCard";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import { CalendarCard } from "./base/CalendarCard";
import { ask, showToast } from "./base/overlayStore";
import {
  Card,
  Chip,
  ColorDot,
  ControlRow,
  DangerButton,
  EMPTY_VALUE,
  FieldRow,
  FoldRow,
  LinkRow,
  PillChoice,
  Muted,
  StackedRow,
  SuggestionChip,
  SwitchRow,
} from "./base/SheetUI";
import { useSheetAction } from "./base/useSheetAction";
import { ParentPickList } from "./ParentPickList";
import { useNewTagPage } from "./TagForm";
import { ZonePickList } from "./ZonePickList";

export type ItemFormValues = { zoneId: string; parentId: string | null; input: ItemInput };

type Props = {
  open: boolean;
  onClose: () => void;
  // The item being edited, null for a new one.
  item: Item | null;
  // The zones it can go in: those of its own location, or of several for a new
  // item.
  zones: ZoneWithCount[];
  // A new item made from a scanned product. Without a name, the internet may
  // know it. `values` is what this form gave before, when it is opened again.
  start?: { barcode: string; name: string; quantity?: number; values?: ItemFormValues };
  // The scanned product is an item already there: opens the choice of it. The
  // code may have been scanned again in the form.
  onLink?: (barcode: string) => void;
  // Told when the form's own camera opens and closes: a phone only runs one at
  // a time.
  onScanning?: (scanning: boolean) => void;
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
  barcode: string | null;
  tagIds: string[];
};

type Page = "zone" | "parent" | "date" | "barcode";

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
  start,
  onLink,
  onScanning,
  initialZoneId = "",
  initialParentId = null,
  onSave,
  onDelete,
}: Props) {
  const { t, i18n } = useTranslation();
  const { palette } = useAppTheme();
  const remindersEnabled = useAppStore((s) => s.remindersEnabled);
  const tags = useAppStore((s) => s.tags);
  const itemTags = useAppStore((s) => s.itemTags);
  const newTag = useNewTagPage(open);
  const sheet = useRef<AppSheetHandle>(null);
  const nameRef = useRef<TextInputInstance>(null);
  const run = useSheetAction(sheet);

  const { draft, initial, patch, dirty } = useDraft<Draft>(open, () => {
    const before = item ? undefined : start?.values;
    const input = before?.input;
    return {
      name: item?.name ?? start?.name ?? "",
      notes: item?.notes ?? input?.notes ?? "",
      zoneId: item?.zone_id ?? initialZoneId,
      parentId: item
        ? item.parent_id ?? null
        : before && before.zoneId === initialZoneId
          ? before.parentId
          : initialParentId,
      season: item?.season ?? input?.season ?? "none",
      expirationDate: item?.expiration_date ?? input?.expirationDate ?? null,
      reminderDays: item?.reminder_days ?? input?.reminderDays ?? DEFAULT_REMINDER_DAYS,
      quantity: item?.quantity ?? start?.quantity ?? 1,
      minQuantity: item?.min_quantity ?? input?.minQuantity ?? null,
      barcode: item ? item.barcode : start?.barcode || null,
      tagIds:
        input?.tagIds ?? ((item && itemTags.get(item.id)) ?? EMPTY_TAGS).map((tag) => tag.id),
    };
  });

  // How the sheet looks, which is nothing to save.
  const { draft: view, patch: setView } = useDraft<{
    page: Page | null;
    moreOpen: boolean;
    tagsOpen: boolean;
    customReminder: boolean;
    // Date being picked on its page, kept only once confirmed.
    pickedDate: string;
    androidPicker: boolean;
    // The last barcode scanned in this form, and the name of the item that has
    // it in the app, if any.
    scan: { knownName: string } | null;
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
    scan: null,
  }));

  const scanning = open && view.page === "barcode";
  useEffect(() => onScanning?.(scanning), [scanning, onScanning]);

  const zone = zones.find((z) => z.id === draft.zoneId);

  const locations = useAppStore((s) => s.locations);
  const purchaseItem = useAppStore((s) => s.purchaseItem);

  // A new product without a name yet: maybe the internet knows it (see
  // lookupProductName). When there is already a name, typed or saved before, it
  // is only suggested.
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  // The last name that came from a barcode rather than from the user: scanning
  // another product replaces it.
  const scannedName = useRef("");
  useEffect(() => {
    // Given back by this form (`values`), it may have been typed.
    if (open) scannedName.current = (!item && !start?.values && start?.name) || "";
    // Only as the sheet opens, like the draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const fillName = useCallback(
    (name: string) => {
      scannedName.current = name;
      patch({ name });
    },
    [patch]
  );
  const editing = item !== null;
  const nameIsKept = useCallback(() => {
    const name = latestDraft.current.name.trim();
    return editing || (name !== "" && name !== scannedName.current.trim());
  }, [editing]);
  const { scan } = view;
  // One saved before was looked up in its time.
  const newBarcode = open && (!editing || scan) ? draft.barcode : null;
  // Null while asking.
  const [lookup, setLookup] = useState<ProductLookup | null>(NO_LOOKUP);
  // A name to use with one press, until it is.
  const [suggestion, setSuggestion] = useState("");
  useEffect(() => {
    setLookup(NO_LOOKUP);
    setSuggestion("");
    if (!newBarcode) return;
    if (scan?.knownName) {
      if (nameIsKept()) setSuggestion(scan.knownName);
      return;
    }
    // Named already, by the app or before this form was opened again.
    if (latestDraft.current.name.trim() && (!scan || !nameIsKept())) return;
    let cancelled = false;
    setLookup(null);
    lookupProductName(newBarcode).then((answer) => {
      if (cancelled) return;
      setLookup(answer);
      if (!answer.name) return;
      if (answer.uncertain || nameIsKept()) setSuggestion(answer.name);
      else fillName(answer.name);
    });
    return () => {
      cancelled = true;
    };
  }, [newBarcode, scan, fillName, nameIsKept]);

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
          barcode: draft.barcode,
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

  // Scanned from the form. Something the app already knows is more likely one
  // more of it than a second item.
  const handleBarcode = async (barcode: string) => {
    back();
    let knownName = "";
    try {
      // An item already there only gets the code.
      const [known] = item
        ? []
        : await findItemsByBarcode(barcode, zones[0]?.location_id ?? null);
      if (known) {
        const answer = await ask({
          title: t("scan.known_title"),
          message: `${known.name}\n${placeOfItem(known, locations.length > 1)}`,
          buttons: [
            { key: "add", label: t("scan.known_add"), tone: "primary" },
            { key: "create", label: t("scan.known_create"), tone: "plain" },
            { key: "cancel", label: t("map.cancel"), tone: "plain" },
          ],
          cancelKey: "cancel",
        });
        if (answer === "cancel") return;
        if (answer === "add") {
          run(async () => {
            const undo = await purchaseItem(known.id, 1, true, false);
            const text = t("scan.added", { name: known.name, count: known.quantity + 1 });
            return () => showToast(text, () => void undo());
          });
          return;
        }
        knownName = known.name;
      } else {
        await offerProductLookup();
      }
    } catch (e) {
      console.warn("Looking the barcode up failed", e);
    }
    // Another product: the name of the one scanned before goes, even when there
    // is none to put instead yet (see the lookup above).
    const another = barcode !== latestDraft.current.barcode;
    if (!nameIsKept() && (another || !latestDraft.current.name.trim())) fillName(knownName);
    patch({ barcode });
    setView({ scan: { knownName } });
  };
  const pages: Record<Page, string> = {
    zone: t("nav.zone"),
    parent: t("zone.parent_field"),
    date: t("zone.expiration_page"),
    barcode: t("scan.field"),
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

  const barcodeRow = (
    <LinkRow
      key="barcode"
      wideLabel
      label={t("scan.field")}
      value={draft.barcode ?? t("scan.field_scan")}
      accent={!draft.barcode}
      onPress={() => setView({ page: "barcode" })}
    />
  );

  const suggested =
    suggestion.toLowerCase() === draft.name.trim().toLowerCase() ? "" : suggestion;
  // The barcode itself is folded away under the options: this says that the scan
  // worked, and why it gave no name.
  const lookupText = !lookup
    ? t("scan.looking")
    : lookup.missing
      ? t(`scan.${lookup.missing}`)
      : "";

  const labels = [t("zone.name"), t("nav.zone"), t("zone.notes")];
  const form = (
    <>
      <Card>
        <View key="name">
          <FieldRow
            label={t("zone.name")}
            alignWith={labels}
            wrap
            inputRef={nameRef}
            value={draft.name}
            onChangeText={(name) => patch({ name })}
            placeholder={t("zone.name_example")}
            returnKeyType="done"
          />
          {!!suggested && (
            <SuggestionChip
              label={suggested}
              accessibilityLabel={t("scan.use_name", { name: suggested })}
              onPress={() => {
                fillName(suggested);
                setSuggestion("");
              }}
            />
          )}
        </View>
        <LinkRow
          key="zone"
          label={t("nav.zone")}
          alignWith={labels}
          left={zone && <ColorDot color={zone.color} />}
          value={zone?.name ?? t("zone.choose")}
          accent={!zone}
          onPress={() => setView({ page: "zone" })}
        />
        <FieldRow
          key="notes"
          label={t("zone.notes")}
          alignWith={labels}
          value={draft.notes}
          onChangeText={(notes) => patch({ notes })}
          placeholder={EMPTY_VALUE}
          multiline
        />
      </Card>
      {newBarcode && (
        <View accessible accessibilityLabel={`${t("scan.field")} ${newBarcode}. ${lookupText}`} style={styles.scanned}>
          <Icon source="barcode" size={22} color={palette.sheetMuted} />
          <Muted style={styles.scannedText}>
            {[newBarcode, lookupText].filter(Boolean).join(" · ")}
          </Muted>
        </View>
      )}

      <Card>
        <FoldRow
          key="more"
          icon="tune-variant"
          label={t(view.moreOpen ? "zone.fewer_options" : "zone.more_options")}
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
            value={!view.tagsOpen && shownTags.length === 0 ? EMPTY_VALUE : undefined}
            accessibilityValue={shownTags.map((tag) => tag.name).join(", ") || t("season.none")}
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
            alignWith={labels}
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
                { value: "none", label: t("season.none"), icon: "minus-circle-outline" },
                { value: "summer", label: t("season.summer"), icon: "weather-sunny", iconNode: <SeasonBadge season="summer" /> },
                { value: "winter", label: t("season.winter"), icon: "snowflake", iconNode: <SeasonBadge season="winter" /> },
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
                : EMPTY_VALUE
            }
            accessibilityValue={draft.expirationDate ? undefined : t("zone.expiration_none")}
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
        {view.moreOpen && barcodeRow}
        {view.moreOpen && draft.barcode && onLink && (
          <LinkRow
            key="link"
            wideLabel
            label={t("scan.link")}
            onPress={() => {
              const { barcode } = draft;
              if (barcode) run(async () => () => onLink(barcode));
            }}
          />
        )}
      </Card>

      {/* iPhone and web have this button on the calendar page; Android's own
          calendar has none. */}
      {Platform.OS === "android" && view.moreOpen && draft.expirationDate !== null && clearDate}

      {onDelete && <DangerButton label={t("zone.delete_item")} onPress={remove} />}
    </>
  );

  // Under the name of their location when there are several.
  const zonePage = <ZonePickList zones={zones} selectedId={draft.zoneId} onPick={pickZone} />;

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
      <CalendarCard
        value={view.pickedDate}
        label={t("zone.expiration_date")}
        onChange={(pickedDate) => setView({ pickedDate })}
      />
      {draft.expirationDate !== null && clearDate}
    </>
  );

  const barcodePage = (
    <>
      <ProductScanner onCode={(code) => void handleBarcode(code)} />
      {draft.barcode && (
        <DangerButton
          label={t("scan.remove")}
          onPress={() => {
            patch({ barcode: null });
            back();
          }}
        />
      )}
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
      action={
        item
          ? undefined
          : {
              icon: "barcode-scan",
              label: t("scan.title"),
              onPress: () => setView({ page: "barcode" }),
            }
      }
      guard={{ dirty: dirty || datePending || newTag.pending, canSave, onSave: save }}
      // Not when a name may come by itself: the keyboard would be in the way.
      onWillOpen={
        item || start?.name || (start && useAppStore.getState().productLookup)
          ? undefined
          : () => nameRef.current?.focus()
      }
    >
      {newTag.visible
        ? newTag.content
        : view.page === "zone"
        ? zonePage
        : view.page === "parent"
          ? parentPage
          : view.page === "date"
            ? datePage
            : view.page === "barcode"
              ? barcodePage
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
  scanned: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  scannedText: { flexShrink: 1 },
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
});
