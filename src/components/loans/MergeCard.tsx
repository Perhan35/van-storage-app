import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { LOAN_FIELDS, LoanField } from "../../loan/diff";
import type { LoanMerge, MergedItem } from "../../loan/merge";
import type { LoanItem } from "../../loan/payload";
import { useAppTheme } from "../../theme/useAppTheme";
import { BigButton, Card, Chip, FieldRow, Muted, PickRow, StackedRow } from "../sheets/base/SheetUI";

type Props = {
  sent: LoanItem;
  mine: LoanItem;
  theirs: LoanItem;
  // What differs between the two versions.
  fields: LoanField[];
  merged: MergedItem;
  merge: LoanMerge;
  onChange: (merge: LoanMerge) => void;
  person: string;
  tagNames: Map<string, string>;
  textOf: (item: LoanItem, field: LoanField) => string;
  spoken: (text: string) => string;
  disabled: boolean;
  onKeepBoth: () => void;
};

// "10 − 2 − 3", when both changed the quantity.
function sum(sent: number, mine: number, theirs: number): string {
  const step = (to: number) => `${to < sent ? "−" : "+"} ${Math.abs(to - sent)}`;
  return `${sent} ${step(mine)} ${step(theirs)}`;
}

// The third way out of a conflict: what the item becomes with both changes, and
// a question only where both changed the same thing.
export function MergeCard({
  sent,
  mine,
  theirs,
  fields,
  merged,
  merge,
  onChange,
  person,
  tagNames,
  textOf,
  spoken,
  disabled,
  onKeepBoth,
}: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const { item, asked, notes, tags } = merged;
  // A new field each time its text is replaced: the cursor may have been further
  // than the new text goes.
  const [filled, setFilled] = useState(0);
  const by = { mine: t("loan.me"), theirs: person };
  // A new quantity can also change how many are out.
  const shown = LOAN_FIELDS.filter((f) => fields.includes(f) || merged.fields.includes(f));
  const settled = shown.filter(
    (f) => !asked.includes(f) && !(f === "notes" && notes) && !(f === "tags" && tags)
  );

  const lineOf = (field: LoanField, show: (text: string) => string) => {
    const line = `${t(`loan.field_${field}`)} : ${show(textOf(item, field))}`;
    const counted = field === "qty" && mine.qty !== sent.qty && theirs.qty !== sent.qty;
    return counted ? `${line} (${sum(sent.qty, mine.qty, theirs.qty)})` : line;
  };

  return (
    <View style={styles.merge}>
      <Card>
        <StackedRow key="settled">
          <Text style={[styles.title, { color: palette.kitAction }]}>{t("loan.merge_title")}</Text>
          {settled.map((field) => (
            <Text
              key={field}
              accessibilityLabel={lineOf(field, spoken)}
              style={[styles.line, { color: palette.onSurface }]}
            >
              {lineOf(field, (text) => text)}
            </Text>
          ))}
        </StackedRow>
        {asked.map((field) => (
          <View key={field} accessibilityRole="radiogroup">
            <Muted style={styles.question}>
              {t("loan.merge_pick", { field: t(`loan.field_${field}`) })}
            </Muted>
            {([["mine", mine], ["theirs", theirs]] as const).map(([side, version]) => (
              <PickRow
                key={side}
                label={`${by[side]} : ${textOf(version, field)}`}
                selected={merge.picks[field] === side}
                onPress={() => onChange({ ...merge, picks: { ...merge.picks, [field]: side } })}
              />
            ))}
          </View>
        ))}
        {tags && (
          <View key="tags">
            <Muted style={styles.question}>{t("loan.merge_tags")}</Muted>
            {tags.map((tag) => {
              const kept = item.tags.includes(tag);
              return (
                <PickRow
                  key={tag}
                  checkbox
                  label={tagNames.get(tag) ?? tag}
                  selected={kept}
                  onPress={() =>
                    onChange({
                      ...merge,
                      tags: kept ? item.tags.filter((k) => k !== tag) : [...item.tags, tag],
                    })
                  }
                />
              );
            })}
          </View>
        )}
        {notes && (
          <StackedRow key="notes_from" label={t("loan.merge_notes")}>
            <View accessibilityRole="radiogroup" style={styles.chips}>
              {(["both", "mine", "theirs"] as const).map((from) => (
                <Chip
                  key={from}
                  label={from === "both" ? t("loan.merge_both") : by[from]}
                  selected={item.notes === notes[from]}
                  onPress={() => {
                    setFilled(filled + 1);
                    onChange({ ...merge, notes: notes[from] });
                  }}
                />
              ))}
            </View>
          </StackedRow>
        )}
        {notes && (
          <FieldRow
            key={`notes${filled}`}
            label={t("loan.field_notes")}
            value={item.notes}
            onChangeText={(text) => onChange({ ...merge, notes: text })}
            multiline
          />
        )}
      </Card>
      <BigButton label={t("loan.merge")} disabled={disabled} onPress={onKeepBoth} />
    </View>
  );
}

const styles = StyleSheet.create({
  merge: { alignSelf: "stretch", gap: 12 },
  title: { fontSize: 15, lineHeight: 20, fontWeight: "600", textAlign: "center" },
  line: { fontSize: 17, lineHeight: 23, textAlign: "center" },
  question: { paddingHorizontal: 16, paddingTop: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
