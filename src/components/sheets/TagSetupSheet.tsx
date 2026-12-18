import React, { useEffect, useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import type { ScrollViewInstance } from "react-native";
import { Icon } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { listItemOutlines, NameChange } from "../../db/repository";
import { APP_LANGUAGES } from "../../i18n";
import { useAppStore } from "../../store/useAppStore";
import { useAppTheme } from "../../theme/useAppTheme";
import { findNamePrefixes, PrefixGroup, prefixToTagName } from "../../utils/namePrefixes";
import { findTagByName, STARTER_TAGS, TagInput, tagKey } from "../../utils/tags";
import { TagChip } from "../TagChip";
import { TagDisc } from "../TagDisc";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import { BigButton, Card, Headline, LinkRow, Muted, SwitchRow } from "./base/SheetUI";
import { freshTagInput } from "./TagForm";

type Step = "choose" | "names" | "done";

// A prefix and the tag it would become: an existing one, or a new one.
type Plan = {
  group: PrefixGroup;
  on: boolean;
  tagId: string;
  suggested: (TagInput & { id: string }) | null;
};

const EXAMPLES = 3;
const PICKED_AT_FIRST = 3;

// The first tags: choose some of those suggested, then turn the beginnings of
// names ("FOOD: Riz") into tags. `start` is "names" for that second part alone.
export function TagSetupSheet({
  open,
  start,
  onClose,
}: {
  open: boolean;
  start: "choose" | "names";
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { palette } = useAppTheme();
  const sheet = useRef<AppSheetHandle>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const busy = useRef(false);
  const tags = useAppStore((s) => s.tags);
  const createTags = useAppStore((s) => s.createTags);
  const applyNameChanges = useAppStore((s) => s.applyNameChanges);
  const undoNameChanges = useAppStore((s) => s.undoNameChanges);
  const [step, setStep] = useState<Step>(start);
  const [picked, setPicked] = useState<string[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [changed, setChanged] = useState(0);

  const once = async (fn: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await fn();
    } catch (e) {
      console.warn("Setting the tags up failed", e);
      Alert.alert(t("settings.error"), t("kit.save_error"));
    } finally {
      busy.current = false;
    }
  };

  const go = (next: Step) => {
    setStep(next);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };

  // "FOOD" means Nourriture too: a prefix is compared with the suggested
  // names in every language of the app.
  const makePlan = (group: PrefixGroup, index: number): Plan => {
    const current = useAppStore.getState().tags;
    const starter = STARTER_TAGS.find((s) =>
      APP_LANGUAGES.some((lng) => tagKey(i18n.t(s.nameKey, { lng })) === group.key)
    );
    const name = starter ? t(starter.nameKey) : prefixToTagName(group.prefix);
    const existing = findTagByName(current, group.prefix) ?? findTagByName(current, name);
    const id = `${Date.now().toString(36)}${index}${Math.random().toString(36).slice(2, 8)}`;
    return {
      group,
      on: group.likely || !!starter || !!existing,
      tagId: existing?.id ?? id,
      suggested: existing ? null : { ...freshTagInput(current), ...starter, name, id },
    };
  };

  const showNames = async () => {
    const found = findNamePrefixes(await listItemOutlines()).map(makePlan);
    setPlans(found);
    setOpenKey(null);
    go(found.length > 0 ? "names" : "done");
  };

  useEffect(() => {
    if (!open) return;
    setStep(start);
    setPicked(STARTER_TAGS.slice(0, PICKED_AT_FIRST).map((s) => s.nameKey));
    setPlans([]);
    setChanged(0);
    if (start === "names") once(showNames);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on opening
  }, [open]);

  const create = () =>
    once(async () => {
      await createTags(
        STARTER_TAGS.filter((s) => picked.includes(s.nameKey)).map((s) => ({
          name: t(s.nameKey),
          color: s.color,
          icon: s.icon,
        }))
      );
      await showNames();
    });

  const active = plans.filter((plan) => plan.on);
  const count = active.reduce((n, plan) => n + plan.group.items.length, 0);

  const convert = () =>
    once(async () => {
      // Two prefixes can lead to one new tag: the first keeps its id.
      const newTags: (TagInput & { id: string })[] = [];
      const changes: NameChange[] = active.flatMap((plan) => {
        let { tagId } = plan;
        if (plan.suggested?.id === tagId) {
          const same = newTags.find((n) => tagKey(n.name) === tagKey(plan.suggested!.name));
          if (same) tagId = same.id;
          else newTags.push(plan.suggested);
        }
        return plan.group.items.map((item) => ({ ...item, tagId }));
      });
      setChanged(await applyNameChanges(changes, newTags));
      go("done");
    });

  const undo = () =>
    once(async () => {
      await undoNameChanges();
      setChanged(0);
      await showNames();
    });

  const patchPlan = (key: string, change: Partial<Plan>) =>
    setPlans((all) => all.map((p) => (p.group.key === key ? { ...p, ...change } : p)));

  const chooseStep = (
    <>
      <Muted style={styles.centered}>{t("tags.setup_hint")}</Muted>
      <View style={styles.tiles}>
        {STARTER_TAGS.map((s) => {
          const on = picked.includes(s.nameKey);
          const name = t(s.nameKey);
          return (
            <View key={s.nameKey} style={styles.tileCell}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityLabel={name}
                accessibilityState={{ checked: on }}
                onPress={() =>
                  setPicked(on ? picked.filter((k) => k !== s.nameKey) : [...picked, s.nameKey])
                }
                style={[
                  styles.tile,
                  {
                    backgroundColor: on ? palette.sheetPick : palette.sheetCard,
                    borderColor: on ? palette.kitAction : "transparent",
                  },
                ]}
              >
                <TagDisc tag={{ ...s, name }} size={36} />
                <Text style={[styles.tileName, { color: palette.onSurface }]}>{name}</Text>
              </Pressable>
            </View>
          );
        })}
      </View>
    </>
  );

  const namesStep = (
    <>
      <Muted style={styles.centered}>{t("tags.names_hint")}</Muted>
      {plans.map((plan) => {
        const { group, suggested } = plan;
        const options = suggested ? [suggested, ...tags] : tags;
        const tag = options.find((o) => o.id === plan.tagId);
        const unfolded = openKey === group.key;
        const objects = t("nav.item_count", { count: group.items.length });
        return (
          <Card key={group.key}>
            <SwitchRow
              key="on"
              label={`« ${group.prefix} »`}
              hint={group.likely ? objects : `${objects}. ${t("tags.names_unsure")}`}
              value={plan.on}
              onChange={(on) => patchPlan(group.key, { on })}
            />
            {plan.on && tag && (
              <LinkRow
                key="tag"
                wideLabel
                label={t("tags.one")}
                left={<TagDisc tag={tag} size={26} />}
                value={tag.name}
                expanded={unfolded}
                onPress={() => setOpenKey(unfolded ? null : group.key)}
              />
            )}
            {plan.on && unfolded && (
              <View key="options" style={styles.options}>
                {options.map((option) => (
                  <TagChip
                    key={option.id}
                    tag={option}
                    state={option.id === plan.tagId ? "on" : "off"}
                    onPress={() => {
                      patchPlan(group.key, { tagId: option.id });
                      setOpenKey(null);
                    }}
                  />
                ))}
              </View>
            )}
            {plan.on && (
              <View key="examples" style={styles.examples}>
                {group.items.slice(0, EXAMPLES).map((item) => (
                  <View key={item.id} style={styles.example}>
                    <Text style={[styles.exampleText, { color: palette.sheetMuted }]}>{item.from}</Text>
                    <Icon source="chevron-right" size={20} color={palette.sheetMuted} />
                    <Text style={[styles.exampleText, { color: palette.onSurface }]}>{item.to}</Text>
                  </View>
                ))}
              </View>
            )}
          </Card>
        );
      })}
    </>
  );

  const doneStep = (
    <View style={styles.done}>
      <Icon source="check-circle" size={56} color={palette.kitAction} />
      <Headline>{changed > 0 ? t("tags.names_done", { count: changed }) : t("tags.ready")}</Headline>
      <Muted style={styles.centered}>{t(changed > 0 ? "tags.names_done_text" : "tags.ready_text")}</Muted>
      {changed > 0 && (
        <View style={styles.undo}>
          <BigButton label={t("tags.names_undo")} tone="plain" onPress={undo} />
        </View>
      )}
    </View>
  );

  return (
    <AppSheet
      ref={sheet}
      open={open}
      onClose={onClose}
      scrollRef={scroll}
      title={t(step === "names" || start === "names" ? "tags.names_title" : "tags.yours")}
      leave={step === "done" ? "none" : "later"}
      primary={
        step === "choose"
          ? {
              label: picked.length > 0 ? t("tags.create_count", { count: picked.length }) : t("tags.pick_one"),
              disabled: picked.length === 0,
              onPress: create,
            }
          : step === "names"
            ? {
                label: count > 0 ? t("tags.names_apply", { count }) : t("tags.names_nothing"),
                disabled: count === 0,
                onPress: convert,
              }
            : { label: t("settings.ok"), onPress: () => sheet.current?.close() }
      }
    >
      {step === "choose" ? chooseStep : step === "names" ? namesStep : doneStep}
    </AppSheet>
  );
}

const styles = StyleSheet.create({
  centered: { textAlign: "center" },
  tiles: { flexDirection: "row", flexWrap: "wrap", margin: -5 },
  tileCell: { width: "50%", padding: 5 },
  tile: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 64,
    borderRadius: 14,
    borderWidth: 2,
    paddingHorizontal: 10,
  },
  tileName: { flex: 1, fontSize: 16, fontWeight: "600" },
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  examples: { gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  example: { flexDirection: "row", alignItems: "center", gap: 6 },
  exampleText: { flex: 1, fontSize: 15 },
  done: { alignItems: "center", gap: 10, paddingTop: 32, paddingBottom: 16 },
  undo: { alignSelf: "stretch", marginTop: 16 },
});
