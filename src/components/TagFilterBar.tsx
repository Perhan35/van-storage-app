import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { Tag } from "../db/database";
import { useAppTheme } from "../theme/useAppTheme";
import { NO_TAG_FILTER, TagFilter, toggleTagId } from "../utils/tags";
import { PillChoice } from "./sheets/base/SheetUI";
import { TagActionChip, TagChip } from "./TagChip";

// The row of tags to filter a list by, with "Sans étiquette" and, from two
// tags on, the choice between any of them and all of them. Shared by the
// search and the zone screens.
export function TagFilterBar({
  tags,
  filter,
  onChange,
  showUntagged = true,
  style,
}: {
  // The tags to offer, in the user's order.
  tags: Tag[];
  filter: TagFilter;
  onChange: (next: TagFilter) => void;
  showUntagged?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  return (
    <View style={[styles.filters, { borderBottomColor: palette.divider }, style]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        contentContainerStyle={styles.chips}
      >
        {tags.map((tag) => (
          <TagChip
            key={tag.id}
            tag={tag}
            state={filter.tagIds.includes(tag.id) ? "on" : "off"}
            onPress={() =>
              onChange({
                ...filter,
                untagged: false,
                tagIds: toggleTagId(filter.tagIds, tag.id, tags),
              })
            }
          />
        ))}
        {showUntagged && (
          <TagActionChip
            icon="tag-off-outline"
            label={t("tags.none")}
            selected={filter.untagged}
            onPress={() => onChange({ ...NO_TAG_FILTER, untagged: !filter.untagged })}
          />
        )}
      </ScrollView>
      {filter.tagIds.length > 1 && (
        <View style={styles.anyOrAll}>
          <PillChoice<"any" | "all">
            value={filter.all ? "all" : "any"}
            onChange={(value) => onChange({ ...filter, all: value === "all" })}
            options={[
              { value: "any", label: t("tags.match_any") },
              { value: "all", label: t("tags.match_all") },
            ]}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  filters: { paddingBottom: 12, gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  chips: { gap: 8, paddingHorizontal: 12 },
  anyOrAll: { paddingHorizontal: 12 },
});
