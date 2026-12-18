import React from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import { Icon } from "react-native-paper";
import { Tag } from "../db/database";
import { useAppTheme } from "../theme/useAppTheme";
import { TagDisc } from "./TagDisc";

// "part": only some of the items have it.
export type TagChipState = "on" | "off" | "part";

// A tag to turn on or off.
export function TagChip({
  tag,
  state,
  onPress,
  onCard = true,
}: {
  tag: Pick<Tag, "name" | "color" | "icon">;
  state: TagChipState;
  onPress: () => void;
  // False when the chip sits on the sheet itself rather than on a card: it
  // takes the other of their two greys, to stand out.
  onCard?: boolean;
}) {
  const { palette } = useAppTheme();
  const on = state === "on";
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={tag.name}
      accessibilityState={{ checked: state === "part" ? "mixed" : on }}
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: on
            ? palette.kitAction
            : onCard
              ? palette.sheetBackground
              : palette.sheetCard,
          borderColor: state === "off" ? "transparent" : palette.kitAction,
        },
      ]}
    >
      <TagDisc tag={tag} size={24} />
      <Text
        style={[
          styles.label,
          { color: on ? palette.onKitAction : palette.onSurface, fontWeight: on ? "600" : "400" },
        ]}
      >
        {tag.name}
      </Text>
    </Pressable>
  );
}

// A chip that isn't a tag: "Nouvelle", "Sans étiquette".
export function TagActionChip({
  icon,
  label,
  onPress,
  selected,
  onCard = true,
}: {
  icon: string;
  label: string;
  onPress: () => void;
  // Given when it turns on and off.
  selected?: boolean;
  onCard?: boolean;
}) {
  const { palette } = useAppTheme();
  const isToggle = selected !== undefined;
  const color = selected ? palette.onKitAction : isToggle ? palette.onSurface : palette.kitAction;
  return (
    <Pressable
      accessibilityRole={isToggle ? "checkbox" : "button"}
      accessibilityLabel={label}
      accessibilityState={isToggle ? { checked: selected } : undefined}
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: selected
            ? palette.kitAction
            : onCard
              ? palette.sheetBackground
              : palette.sheetCard,
          borderColor: selected ? palette.kitAction : "transparent",
        },
      ]}
    >
      <Icon source={icon} size={22} color={color} />
      <Text style={[styles.label, { color, fontWeight: selected || !isToggle ? "600" : "400" }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    maxWidth: "100%",
    borderRadius: 22,
    borderWidth: 2,
    paddingLeft: 8,
    paddingRight: 12,
  },
  label: { fontSize: 16, flexShrink: 1 },
});
