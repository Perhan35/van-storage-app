import React, { ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import type { StyleProp, TextInputInstance, TextInputProps, TextStyle, ViewStyle } from "react-native";
import { Icon } from "react-native-paper";
import { useAppStore } from "../../../store/useAppStore";
import { useAppTheme } from "../../../theme/useAppTheme";
import { useTextSelectionFix } from "../../../hooks/useTextSelectionFix";
import type { QuestionTone } from "./overlayStore";

// The pieces every sheet is made of: white cards holding rows, pills, chips
// and large buttons. Nothing here knows about the sheet library.

const LABEL_WIDTH = 82;

// Shown where a value is missing. Screen readers need a word instead.
export const EMPTY_VALUE = "–";

// --- Buttons ---

export function BigButton({
  label,
  onPress,
  tone = "primary",
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  tone?: QuestionTone;
  disabled?: boolean;
}) {
  const { palette } = useAppTheme();
  const [background, color] = {
    primary: [palette.kitAction, palette.onKitAction],
    danger: [palette.sheetDanger, palette.onSheetDanger],
    plain: [palette.sheetCard, palette.kitAction],
    plainDanger: [palette.sheetCard, palette.sheetDanger],
  }[tone];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.bigButton,
        { backgroundColor: background, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 },
      ]}
    >
      <Text style={[styles.bigButtonText, { color }]}>{label}</Text>
    </Pressable>
  );
}

// Text alone, in the sheet's header.
export function LinkButton({
  label,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  const { palette } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      style={({ pressed }) => [styles.linkButton, { opacity: pressed ? 0.5 : 1 }]}
    >
      <Text numberOfLines={1} style={{ color: palette.kitAction, fontSize: 17 }}>
        {label}
      </Text>
    </Pressable>
  );
}

// The same with an icon, for the other side of a header.
export function IconLink({
  icon,
  label,
  onPress,
}: {
  icon: string;
  label: string;
  onPress: () => void;
}) {
  const { palette } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.linkButton, { opacity: pressed ? 0.5 : 1 }]}
    >
      <Icon source={icon} size={26} color={palette.kitAction} />
    </Pressable>
  );
}

// An icon over a word, side by side with others.
export function ActionTile({
  icon,
  label,
  onPress,
  color,
  accessibilityLabel = label,
}: {
  icon: string;
  label: string;
  onPress: () => void;
  // Its background: a light tint on a card, the card's own white off it.
  color: string;
  accessibilityLabel?: string;
}) {
  const { palette } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, { backgroundColor: color, opacity: pressed ? 0.5 : 1 }]}
    >
      <Icon source={icon} size={26} color={palette.kitAction} />
      <Text style={[styles.tileText, { color: palette.kitAction }]}>{label}</Text>
    </Pressable>
  );
}

// Something the app proposes for the field above: one press puts it in.
export function SuggestionChip({
  label,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const { palette } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [
        styles.suggestion,
        { backgroundColor: palette.sheetSoft, opacity: pressed ? 0.5 : 1 },
      ]}
    >
      <Icon source="creation" size={20} color={palette.kitAction} />
      <Text style={[styles.suggestionText, { color: palette.kitAction }]}>{label}</Text>
    </Pressable>
  );
}

// --- Cards and rows ---

// Puts a line between its children, so rows can come and go freely. Each row
// has to be a direct child (no fragments).
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { palette } = useAppTheme();
  const rows = React.Children.toArray(children);
  return (
    <View style={[styles.card, { backgroundColor: palette.sheetCard }, style]}>
      {rows.map((row, index) => (
        <View
          key={React.isValidElement(row) && row.key != null ? row.key : index}
          style={index > 0 && { borderTopWidth: 1, borderTopColor: palette.sheetLine }}
        >
          {row}
        </View>
      ))}
    </View>
  );
}

// Red text on a card of its own, at the bottom of an edit form.
export function DangerButton({ label, onPress }: { label: string; onPress: () => void }) {
  return <BigButton label={label} onPress={onPress} tone="plainDanger" />;
}

export function SectionTitle({ children, color }: { children: ReactNode; color?: string }) {
  const { palette } = useAppTheme();
  return (
    <Text accessibilityRole="header" style={[styles.sectionTitle, { color: color ?? palette.sheetMuted }]}>
      {children}
    </Text>
  );
}

export function Muted({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const { palette } = useAppTheme();
  return <Text style={[styles.muted, { color: palette.sheetMuted }, style]}>{children}</Text>;
}

// The label of a FieldRow or a LinkRow. With `alignWith` (the labels of the rows
// around it), it is just wide enough for the longest of them, whatever the
// language and the text size, which leaves the most room for the value.
function RowLabel({
  label,
  width,
  alignWith,
}: {
  label: string;
  width: number;
  alignWith?: string[];
}) {
  const { palette } = useAppTheme();
  const text = (
    <Text style={[styles.label, !alignWith && { width }, { color: palette.sheetMuted }]}>{label}</Text>
  );
  if (!alignWith) return text;
  return (
    <View style={styles.alignedLabel}>
      {text}
      {/* Never seen: they only give the column its width. */}
      <View
        aria-hidden
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={styles.labelSizer}
      >
        {alignWith.map((other) => (
          <Text key={other} numberOfLines={1} style={styles.label}>
            {other}
          </Text>
        ))}
      </View>
    </View>
  );
}

// Label on the left, text typed on the right.
export function FieldRow({
  label,
  value,
  onChangeText,
  inputRef,
  labelWidth = LABEL_WIDTH,
  alignWith,
  multiline = false,
  wrap = false,
  ...inputProps
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  inputRef?: React.RefObject<TextInputInstance | null>;
  labelWidth?: number;
  // Labels of the rows it lines up with, instead of a fixed width.
  alignWith?: string[];
  // A single line of text that goes on underneath when it is too long. The
  // return key still closes the keyboard.
  wrap?: boolean;
} & Omit<TextInputProps, "value" | "onChangeText" | "style">) {
  const { palette } = useAppTheme();
  const selection = useTextSelectionFix();
  const ownRef = React.useRef<TextInputInstance>(null);
  const ref = inputRef ?? ownRef;
  const tall = multiline || wrap;
  return (
    <Pressable
      accessible={false}
      onPress={() => ref.current?.focus()}
      style={[styles.row, tall && styles.multilineRow]}
    >
      <RowLabel label={label} width={labelWidth} alignWith={alignWith} />
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        value={value}
        // Pasted line breaks become spaces, one for one so the cursor stays put.
        onChangeText={wrap ? (text) => onChangeText(text.replace(/[\r\n]/g, " ")) : onChangeText}
        selection={selection.selection}
        onSelectionChange={selection.onSelectionChange}
        multiline={tall}
        // Grows with its text; the sheet does the scrolling.
        scrollEnabled={tall ? false : undefined}
        // On the web it takes the last two for the return key not to add a line.
        {...(wrap
          ? { submitBehavior: "blurAndSubmit", blurOnSubmit: true, onSubmitEditing: () => {} }
          : null)}
        placeholderTextColor={palette.sheetMuted}
        selectionColor={palette.kitAction}
        {...inputProps}
        style={[
          styles.input,
          { color: palette.onSurface },
          tall && styles.multilineInput,
          Platform.OS === "web" && webInputStyle,
        ]}
      />
    </Pressable>
  );
}

// Not React Native styles: the browser's focus ring off (the caret shows where
// you are), and a text area as tall as what it holds.
const webInputStyle = { outlineStyle: "none", fieldSizing: "content" } as unknown as TextStyle;

// Opens something: a page of the sheet, or more rows underneath.
export function LinkRow({
  label,
  value,
  left,
  onPress,
  labelWidth = LABEL_WIDTH,
  alignWith,
  wideLabel = false,
  expanded,
  accent = false,
  accessibilityValue = value,
}: {
  label: string;
  value?: string;
  left?: ReactNode;
  onPress: () => void;
  labelWidth?: number;
  // Labels of the rows it lines up with, instead of a fixed width.
  alignWith?: string[];
  // The label takes the free space and the value sits on the right.
  wideLabel?: boolean;
  // Given when the row unfolds something: points down or up.
  expanded?: boolean;
  // The value is something to press ("Changer") rather than a value.
  accent?: boolean;
  // What to read out when the value is a drawing (`left`) or EMPTY_VALUE.
  accessibilityValue?: string;
}) {
  const { palette } = useAppTheme();
  const isFold = expanded !== undefined;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityValue ? `${label}, ${accessibilityValue}` : label}
      accessibilityState={isFold ? { expanded } : undefined}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: palette.sheetSoft }]}
    >
      {wideLabel ? (
        <Text style={[styles.label, styles.flex, { color: palette.sheetMuted }]}>{label}</Text>
      ) : (
        <RowLabel label={label} width={labelWidth} alignWith={alignWith} />
      )}
      {left}
      {value !== undefined && (
        <Text
          style={[
            styles.value,
            !wideLabel && styles.flex,
            {
              color: accent
                ? palette.kitAction
                : value === EMPTY_VALUE
                  ? palette.sheetMuted
                  : palette.onSurface,
            },
            accent && styles.accentValue,
          ]}
        >
          {value}
        </Text>
      )}
      {!accent && (
        <Icon
          source={isFold ? (expanded ? "chevron-up" : "chevron-down") : "chevron-right"}
          size={22}
          color={palette.sheetMuted}
        />
      )}
    </Pressable>
  );
}

// Heads a card and folds the rest of it. The icon on its disc and the bold name
// set it apart from the fields.
export function FoldRow({
  label,
  icon,
  expanded,
  onPress,
}: {
  label: string;
  icon: string;
  expanded: boolean;
  onPress: () => void;
}) {
  const { palette } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, styles.paddedRow, { opacity: pressed ? 0.5 : 1 }]}
    >
      <View style={[styles.foldDisc, { backgroundColor: palette.sheetSoft }]}>
        <Icon source={icon} size={20} color={palette.kitAction} />
      </View>
      <Text style={[styles.value, styles.flex, styles.foldLabel, { color: palette.onSurface }]}>
        {label}
      </Text>
      <Icon source={expanded ? "chevron-up" : "chevron-down"} size={22} color={palette.sheetMuted} />
    </Pressable>
  );
}

export function SwitchRow({
  label,
  hint,
  value,
  onChange,
  muted = false,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  muted?: boolean;
}) {
  const { palette } = useAppTheme();
  const leftHanded = useAppStore((s) => s.leftHanded);
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={[styles.row, styles.paddedRow, leftHanded && styles.mirrored]}
    >
      <View style={styles.flex}>
        <Text
          style={[
            styles.value,
            { color: muted ? palette.sheetMuted : palette.onSurface },
            leftHanded && styles.textRight,
          ]}
        >
          {label}
        </Text>
        {!!hint && (
          <Text style={[styles.hint, { color: palette.sheetMuted }, leftHanded && styles.textRight]}>
            {hint}
          </Text>
        )}
      </View>
      {/* The whole row is the switch for a screen reader. */}
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Switch
          value={value}
          onValueChange={onChange}
          trackColor={{ true: palette.kitAction, false: palette.sheetMuted }}
          thumbColor="#FFFFFF"
          ios_backgroundColor={palette.sheetMuted}
          {...(Platform.OS === "web" ? { activeThumbColor: "#FFFFFF" } : null)}
        />
      </View>
    </Pressable>
  );
}

// Label on the left, a control (stepper) on the right. The other way round in
// left-handed mode.
export function ControlRow({ label, children }: { label: string; children: ReactNode }) {
  const { palette } = useAppTheme();
  const leftHanded = useAppStore((s) => s.leftHanded);
  return (
    <View style={[styles.row, leftHanded ? styles.controlRowLeft : styles.controlRow]}>
      <Text
        style={[
          styles.label,
          styles.flex,
          { color: palette.sheetMuted },
          leftHanded && styles.textRight,
        ]}
      >
        {label}
      </Text>
      {children}
    </View>
  );
}

// A row with its label above something wide (pill, chips, slider).
export function StackedRow({ label, children }: { label?: string; children: ReactNode }) {
  const { palette } = useAppTheme();
  return (
    <View style={styles.stackedRow}>
      {!!label && <Text style={[styles.label, { color: palette.sheetMuted }]}>{label}</Text>}
      {children}
    </View>
  );
}

// One choice in a list, with a ✓ on the current one. With `checkbox`, any number
// of them can be ticked.
export function PickRow({
  label,
  dot,
  icon,
  depth = 0,
  checkbox = false,
  selected,
  onPress,
}: {
  label: string;
  // A zone's colour.
  dot?: string;
  icon?: string;
  // Levels of indentation.
  depth?: number;
  checkbox?: boolean;
  selected: boolean;
  onPress: () => void;
}) {
  const { palette } = useAppTheme();
  const leftHanded = useAppStore((s) => s.leftHanded);
  const box = checkbox && (
    <Icon
      source={selected ? "checkbox-marked" : "checkbox-blank-outline"}
      size={26}
      color={selected ? palette.kitAction : palette.sheetMuted}
    />
  );
  return (
    <Pressable
      accessibilityRole={checkbox ? "checkbox" : "radio"}
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        styles.paddedRow,
        { paddingLeft: 16 + depth * 24 },
        pressed && { backgroundColor: palette.sheetSoft },
      ]}
    >
      {leftHanded && box}
      {!!dot && <ColorDot color={dot} size={18} />}
      {!!icon && <Icon source={icon} size={22} color={palette.sheetMuted} />}
      <Text style={[styles.value, styles.flex, { color: palette.onSurface }]}>{label}</Text>
      {!leftHanded && box}
      {!checkbox && selected && <Icon source="check-bold" size={22} color={palette.kitAction} />}
    </Pressable>
  );
}

// A row of the expiration and season lists: a name that wraps, where it is, and
// a round button that deals with it.
export function ListRow({
  title,
  titleColor,
  subtitle,
  left,
  action,
  onPress,
}: {
  title: string;
  titleColor?: string;
  subtitle: string;
  left?: ReactNode;
  action: { icon: string; label: string; onPress: () => void };
  onPress: () => void;
}) {
  const { palette } = useAppTheme();
  const leftHanded = useAppStore((s) => s.leftHanded);
  return (
    <View style={[styles.listRow, leftHanded && styles.listRowLeft]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${subtitle}`}
        onPress={onPress}
        style={({ pressed }) => [
          styles.listRowMain,
          leftHanded && styles.listRowMainLeft,
          { opacity: pressed ? 0.5 : 1 },
        ]}
      >
        {left}
        <View style={styles.flex}>
          <Text
            style={[
              styles.value,
              { color: titleColor ?? palette.onSurface, fontWeight: titleColor ? "600" : "400" },
            ]}
          >
            {title}
          </Text>
          <Text style={[styles.hint, { color: palette.sheetMuted }]}>{subtitle}</Text>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${action.label}, ${title}`}
        onPress={action.onPress}
        style={({ pressed }) => [
          styles.roundButton,
          { backgroundColor: palette.sheetSoft, opacity: pressed ? 0.5 : 1 },
        ]}
      >
        <Icon source={action.icon} size={22} color={palette.kitAction} />
      </Pressable>
    </View>
  );
}

// A question or a name in large letters, above the controls.
export function Headline({ children }: { children: ReactNode }) {
  const { palette } = useAppTheme();
  return <Text style={[styles.headline, { color: palette.onSurface }]}>{children}</Text>;
}

export function ColorDot({ color, size = 14 }: { color: string; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
}

// --- Choices ---

type PillOption<T extends string> = {
  value: T;
  label: string;
  icon?: string;
  // Drawn in place of `icon` (which still stands for "has an icon").
  iconNode?: ReactNode;
};

// One outlined pill split in parts, the selected one tinted. Options with an
// icon show icon + name; when the names do not fit the width (small screen,
// large font), the pill falls back to the icons alone.
export function PillChoice<T extends string>({
  options,
  value,
  onChange,
}: {
  options: PillOption<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  const { palette } = useAppTheme();
  const [width, setWidth] = React.useState<number | null>(null);
  // Natural width of all parts with their name, measured off screen.
  const [natural, setNatural] = React.useState(0);
  const allIcons = options.every((option) => !!option.icon);
  // Borders: 1 around the pill, 1 between two parts.
  const room = width === null ? 0 : width - 2 - (options.length - 1);
  const iconsOnly = allIcons && width !== null && natural > 0 && natural > room;
  const partWidths = React.useRef<Record<string, number>>({});
  const measure = (key: string, w: number) => {
    partWidths.current[key] = w;
    const keys = Object.keys(partWidths.current);
    if (keys.length < options.length) return;
    const next = keys.reduce((sum, k) => sum + partWidths.current[k], 0);
    setNatural((prev) => (Math.abs(prev - next) < 0.5 ? prev : next));
  };
  return (
    <View
      accessibilityRole="radiogroup"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.pill, { borderColor: palette.sheetMuted }]}
    >
      {allIcons && (
        <View pointerEvents="none" style={styles.pillMeasure} importantForAccessibility="no-hide-descendants">
          <View style={styles.pillMeasureRow}>
            {options.map((option) => (
              <View
                key={option.value}
                onLayout={(e) => measure(option.value, e.nativeEvent.layout.width)}
                style={[styles.pillPart, styles.pillPartNatural]}
              >
                {option.iconNode ?? <Icon source={option.icon as string} size={22} color={palette.onSurface} />}
                <Text numberOfLines={1} style={[styles.pillText, { color: palette.onSurface }]}>
                  {option.label}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: selected }}
            onPress={() => onChange(option.value)}
            style={[
              styles.pillPart,
              allIcons && !iconsOnly && styles.pillPartFit,
              index > 0 && { borderLeftWidth: 1, borderLeftColor: palette.sheetMuted },
              selected && { backgroundColor: palette.sheetPick },
            ]}
          >
            {!!option.icon &&
              (option.iconNode ?? <Icon source={option.icon} size={22} color={palette.onSurface} />)}
            {!iconsOnly && (
              <Text style={[styles.pillText, { color: palette.onSurface }]}>{option.label}</Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { palette } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={[
        styles.chip,
        { backgroundColor: selected ? palette.kitAction : palette.sheetBackground },
      ]}
    >
      <Text
        style={{
          fontSize: 16,
          fontWeight: selected ? "600" : "400",
          color: selected ? palette.onKitAction : palette.onSurface,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bigButton: {
    minHeight: 52,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  bigButtonText: { fontSize: 17, fontWeight: "600", textAlign: "center" },
  tile: {
    flex: 1,
    minHeight: 72,
    borderRadius: 14,
    paddingHorizontal: 6,
    paddingVertical: 10,
    gap: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  tileText: { fontSize: 14, lineHeight: 18, fontWeight: "600", textAlign: "center" },
  suggestion: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 8,
    minHeight: 44,
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginHorizontal: 16,
    marginBottom: 12,
  },
  suggestionText: { flexShrink: 1, fontSize: 16, lineHeight: 21, fontWeight: "600" },
  linkButton: { minHeight: 44, minWidth: 44, justifyContent: "center", paddingHorizontal: 8 },
  card: { borderRadius: 14, overflow: "hidden" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 16,
  },
  paddedRow: { paddingVertical: 8 },
  controlRow: { paddingRight: 6 },
  // Left-handed mode: the control first, the text against the right edge.
  mirrored: { flexDirection: "row-reverse" },
  controlRowLeft: { flexDirection: "row-reverse", paddingLeft: 6 },
  textRight: { textAlign: "right" },
  multilineRow: { alignItems: "flex-start", paddingTop: 14, paddingBottom: 12 },
  stackedRow: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14, gap: 10 },
  label: { fontSize: 16, lineHeight: 22 },
  alignedLabel: { flexShrink: 0 },
  labelSizer: { height: 0, overflow: "hidden", opacity: 0 },
  value: { fontSize: 17, lineHeight: 23 },
  foldDisc: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  foldLabel: { fontWeight: "600" },
  accentValue: { fontSize: 16, textAlign: "right" },
  hint: { fontSize: 14, lineHeight: 19, marginTop: 2 },
  input: { flex: 1, minWidth: 0, minHeight: 50, fontSize: 17, padding: 0 },
  multilineInput: { minHeight: 24, lineHeight: 23, paddingTop: 0, textAlignVertical: "top" },
  // Closer to the card it names than to the one before.
  sectionTitle: { fontSize: 15, fontWeight: "600", paddingHorizontal: 16, marginTop: 4, marginBottom: -6 },
  headline: { fontSize: 20, lineHeight: 26, fontWeight: "700", textAlign: "center" },
  listRow: { flexDirection: "row", alignItems: "center", paddingRight: 10 },
  listRowMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    paddingVertical: 8,
    paddingLeft: 16,
    paddingRight: 8,
  },
  listRowLeft: { flexDirection: "row-reverse", paddingRight: 0, paddingLeft: 10 },
  listRowMainLeft: { paddingLeft: 10, paddingRight: 16 },
  roundButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  muted: { fontSize: 16, lineHeight: 22 },
  pill: { flexDirection: "row", borderWidth: 1, borderRadius: 23, overflow: "hidden" },
  pillPart: {
    flex: 1,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 6,
  },
  pillText: { fontSize: 15, fontWeight: "600" },
  // Off-screen copy of the parts at their natural width, to know if names fit.
  pillMeasure: { position: "absolute", top: 0, left: 0, width: 2000, opacity: 0 },
  pillMeasureRow: { flexDirection: "row", alignSelf: "flex-start" },
  pillPartNatural: { flex: 0 },
  // Names shown: parts share the line by the width of their content.
  pillPartFit: { flexGrow: 1, flexBasis: "auto" },
  chip: { minHeight: 44, borderRadius: 22, paddingHorizontal: 14, justifyContent: "center" },
});
