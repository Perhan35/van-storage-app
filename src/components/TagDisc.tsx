import React from "react";
import { StyleSheet, Text, View } from "react-native";
import type { StyleProp, TextStyle } from "react-native";
import { Icon } from "react-native-paper";
import { Tag } from "../db/database";
import { useAppTheme } from "../theme/useAppTheme";
import { EMPTY_TAGS } from "../utils/tags";

// Dark on every colour a tag can have, in both themes: the disc brings its own
// background.
const TAG_INK = "#1A1A1A";

// How many fit after a name before it gets too short to read.
const MAX_IN_TITLE = 4;

// A tag without its name: its icon on a disc of its colour.
export function TagDisc({
  tag,
  size = 20,
}: {
  tag: Pick<Tag, "name" | "color" | "icon">;
  size?: number;
}) {
  return (
    <View
      accessibilityLabel={tag.name}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: tag.color,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon source={tag.icon} size={Math.round(size * 0.7)} color={TAG_INK} />
    </View>
  );
}

// What Paper's List.Item hands to a title drawn by hand.
type TitleProps = { color: string; fontSize: number };

// The `title` of a List.Item: the name, and the discs right after it. Without
// tags it is the plain text Paper draws itself. Paper doesn't pass its
// titleStyle on to a title drawn by hand, hence `style`.
export function titleWithTags(
  name: string,
  tags: Tag[] = EMPTY_TAGS,
  style?: StyleProp<TextStyle>
): string | ((props: TitleProps) => React.ReactNode) {
  if (tags.length === 0) return name;
  return ({ color, fontSize }) => <TitleRow name={name} tags={tags} style={[{ color, fontSize }, style]} />;
}

function TitleRow({ name, tags, style }: { name: string; tags: Tag[]; style: StyleProp<TextStyle> }) {
  const { palette } = useAppTheme();
  const shown = tags.length > MAX_IN_TITLE ? tags.slice(0, MAX_IN_TITLE - 1) : tags;
  return (
    <View style={styles.row}>
      <Text numberOfLines={1} style={[styles.name, style]}>
        {name}
      </Text>
      {shown.map((tag) => (
        <TagDisc key={tag.id} tag={tag} />
      ))}
      {shown.length < tags.length && (
        <Text style={[styles.more, { color: palette.onSurfaceVariant }]}>
          +{tags.length - shown.length}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 4 },
  name: { flexShrink: 1, marginRight: 2 },
  more: { fontSize: 13 },
});
