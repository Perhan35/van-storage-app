import React from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Icon } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { Tag } from "../../db/database";
import { useDraft } from "../../hooks/useDraft";
import { useTextSelectionFix } from "../../hooks/useTextSelectionFix";
import { useAppStore } from "../../store/useAppStore";
import { useAppTheme } from "../../theme/useAppTheme";
import { PRESET_COLORS } from "../../utils/colors";
import {
  DEFAULT_TAG_COLOR,
  DEFAULT_TAG_ICON,
  findTagByName,
  MAX_TAG_NAME,
  TAG_ICONS,
  TagInput,
} from "../../utils/tags";
import { TagDisc } from "../TagDisc";
import { Card, ColorDot, Muted, StackedRow } from "./base/SheetUI";

// A colour no tag uses yet, as long as there is one.
export function freshTagInput(tags: Tag[]): TagInput {
  const used = new Set(tags.map((tag) => tag.color.toLowerCase()));
  const color = PRESET_COLORS.find((c) => !used.has(c.toLowerCase())) ?? DEFAULT_TAG_COLOR;
  return { name: "", color, icon: DEFAULT_TAG_ICON };
}

// Name, colour and icon of a tag, new or not.
export function TagForm({
  value,
  onChange,
  note,
}: {
  value: TagInput;
  onChange: (change: Partial<TagInput>) => void;
  // Shown under the name, when it is already taken.
  note?: string;
}) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const selection = useTextSelectionFix();
  // An icon or a colour the app no longer offers stays available to its tag.
  const icons = TAG_ICONS.includes(value.icon) ? TAG_ICONS : [...TAG_ICONS, value.icon];
  const isPreset = PRESET_COLORS.some((c) => c.toLowerCase() === value.color.toLowerCase());
  const colors = isPreset ? PRESET_COLORS : [...PRESET_COLORS, value.color];

  return (
    <>
      <Card>
        <View style={styles.nameRow}>
          <TagDisc tag={value} size={34} />
          <TextInput
            accessibilityLabel={t("zone.name")}
            value={value.name}
            onChangeText={(name) => onChange({ name })}
            selection={selection.selection}
            onSelectionChange={selection.onSelectionChange}
            maxLength={MAX_TAG_NAME}
            placeholder={t("tags.name_example")}
            placeholderTextColor={palette.sheetMuted}
            selectionColor={palette.kitAction}
            returnKeyType="done"
            style={[styles.name, { color: palette.onSurface }]}
          />
        </View>
      </Card>
      {!!note && (
        <Muted style={styles.note}>{note}</Muted>
      )}
      <Card>
        <StackedRow label={t("map.color")}>
          <View style={styles.grid} accessibilityRole="radiogroup">
            {colors.map((color, index) => {
              const selected = color.toLowerCase() === value.color.toLowerCase();
              return (
                <Pressable
                  key={color}
                  accessibilityRole="radio"
                  accessibilityLabel={t("zone.color_number", { number: index + 1 })}
                  accessibilityState={{ checked: selected }}
                  onPress={() => onChange({ color })}
                  style={styles.colorCell}
                >
                  <View
                    style={[styles.ring, { borderColor: selected ? palette.kitAction : "transparent" }]}
                  >
                    <ColorDot color={color} size={34} />
                  </View>
                </Pressable>
              );
            })}
          </View>
        </StackedRow>
      </Card>
      <Card>
        <StackedRow label={t("location.icon")}>
          <View style={styles.grid} accessibilityRole="radiogroup">
            {icons.map((icon) => {
              const selected = icon === value.icon;
              return (
                <View key={icon} style={styles.iconCell}>
                  <Pressable
                    accessibilityRole="radio"
                    accessibilityLabel={t(`icon.${icon}`, { defaultValue: icon })}
                    accessibilityState={{ checked: selected }}
                    onPress={() => onChange({ icon })}
                    style={[
                      styles.icon,
                      {
                        backgroundColor: selected ? palette.sheetPick : "transparent",
                        borderColor: selected ? palette.kitAction : "transparent",
                      },
                    ]}
                  >
                    <Icon source={icon} size={26} color={palette.onSurface} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        </StackedRow>
      </Card>
    </>
  );
}

// The "Nouvelle étiquette" page of a sheet that lets tags be chosen. The sheet
// shows `content` instead of its own while `visible`, and spreads the rest on
// its AppSheet.
export function useNewTagPage(open: boolean) {
  const { t } = useTranslation();
  const tags = useAppStore((s) => s.tags);
  const createTags = useAppStore((s) => s.createTags);
  const { draft, patch } = useDraft<TagInput & { visible: boolean }>(open, () => ({
    ...freshTagInput([]),
    visible: false,
  }));
  const { visible, ...input } = draft;
  const name = input.name.trim();
  const existing = findTagByName(tags, name);

  return {
    visible,
    title: t("tags.new"),
    // Typed but not created yet: worth asking about before closing.
    pending: visible && name.length > 0,
    canCreate: name.length > 0,
    createLabel: existing ? t("tags.use_existing", { name: existing.name }) : t("map.create"),
    show: () => patch({ ...freshTagInput(tags), visible: true }),
    hide: () => patch({ visible: false }),
    // The new tag, or the one that has this name already.
    create: async (): Promise<Tag | undefined> =>
      existing ?? (await createTags([{ ...input, name }]))[0],
    content: (
      <TagForm
        value={input}
        onChange={patch}
        note={existing ? t("tags.exists_use") : undefined}
      />
    ),
  };
}

const styles = StyleSheet.create({
  nameRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, paddingHorizontal: 16 },
  name: { flex: 1, minWidth: 0, minHeight: 54, fontSize: 19, fontWeight: "600", padding: 0 },
  note: { fontSize: 14, lineHeight: 19, paddingHorizontal: 16 },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 6 },
  colorCell: { width: "20%", minHeight: 48, alignItems: "center", justifyContent: "center" },
  ring: { padding: 3, borderWidth: 3, borderRadius: 24 },
  iconCell: { width: `${100 / 6}%`, alignItems: "center" },
  icon: {
    width: 46,
    height: 46,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
