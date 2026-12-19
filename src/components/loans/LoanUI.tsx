import React, { ReactNode, useEffect } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "react-native-paper";
import Svg, { Path, Rect } from "react-native-svg";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useKeepAwake } from "expo-keep-awake";
import { useTranslation } from "react-i18next";
import type { Zone } from "../../db/database";
import type { Outline } from "../../db/templates";
import type { LoanErrorReason } from "../../loan/link";
import { useAppTheme } from "../../theme/useAppTheme";
import { DEFAULT_ZONE_COLOR } from "../../utils/color";
import { outlineToPath } from "../LocationOutline";
import { BigButton, Card, Headline, Muted } from "../sheets/base/SheetUI";

// The pieces the loan sheets share.

// A sentence to read before doing something with the two phones.
export function Guide({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  const { palette } = useAppTheme();
  return (
    <Text style={[styles.guide, { color: muted ? palette.sheetMuted : palette.onSurface }]}>
      {children}
    </Text>
  );
}

// The phone, sending out rings, while it looks for the other one. A phone that
// falls asleep can't be found: the screen stays on as long as this shows.
export function Rings({ icon = "cellphone" }: { icon?: string }) {
  const { palette } = useAppTheme();
  useKeepAwake();
  return (
    <View style={styles.rings} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Ring delay={0} />
      <Ring delay={900} />
      <View style={[styles.ringsCenter, { backgroundColor: palette.kitAction }]}>
        <Icon source={icon} size={34} color={palette.onKitAction} />
      </View>
    </View>
  );
}

function Ring({ delay }: { delay: number }) {
  const { palette } = useAppTheme();
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withDelay(
      delay,
      withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad) }), -1)
    );
  }, [delay, progress]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.7 * (1 - progress.value),
    transform: [{ scale: 0.5 + 0.5 * progress.value }],
  }));
  return <Animated.View style={[styles.ring, { borderColor: palette.kitAction }, style]} />;
}

export function CodeBoxes({ code }: { code: string }) {
  const { palette } = useAppTheme();
  useKeepAwake();
  return (
    <View accessible accessibilityLabel={[...code].join(" ")} style={styles.code}>
      {[...code].map((digit, index) => (
        <View key={index} style={[styles.codeBox, { backgroundColor: palette.sheetCard }]}>
          <Text maxFontSizeMultiplier={1.3} style={[styles.codeDigit, { color: palette.onSurface }]}>
            {digit}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function ProgressBar({ value }: { value: number }) {
  const { palette } = useAppTheme();
  const percent = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={[styles.bar, { backgroundColor: palette.sheetLine }]}
    >
      <View style={[styles.barFill, { width: `${percent}%`, backgroundColor: palette.kitAction }]} />
    </View>
  );
}

// The end of something, good or bad: a large mark, what happened, what next.
export function Outcome({
  ok = true,
  title,
  children,
}: {
  ok?: boolean;
  title: string;
  children?: ReactNode;
}) {
  const { palette } = useAppTheme();
  return (
    <View style={styles.outcome} accessibilityLiveRegion="polite">
      <View
        style={[styles.outcomeMark, { backgroundColor: ok ? palette.kitAction : palette.sheetWarning }]}
      >
        <Icon
          source={ok ? "check-bold" : "exclamation-thick"}
          size={40}
          color={ok ? palette.onKitAction : palette.sheetCard}
        />
      </View>
      <Headline>{title}</Headline>
      {children}
    </View>
  );
}

export function LoanFailure({
  reason,
  person,
  note,
  onRetry,
}: {
  reason: LoanErrorReason;
  person: string;
  // What became of the location, when that isn't obvious.
  note?: string;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Outcome ok={false} title={t(`loan.err_${reason}_title`, { name: person })}>
        <Guide>{t(`loan.err_${reason}_text`)}</Guide>
        {!!note && <Guide muted>{note}</Guide>}
      </Outcome>
      {reason === "permission" && (
        <BigButton label={t("loan.open_settings")} onPress={() => void Linking.openSettings()} />
      )}
      <BigButton
        label={t("loan.retry")}
        tone={reason === "permission" ? "plain" : "primary"}
        onPress={onRetry}
      />
    </>
  );
}

// The plan in small. Zones left out of `shown` are only outlined.
export function LoanPlan({
  outline,
  zones,
  shown,
  height,
}: {
  outline: Outline;
  zones: Zone[];
  shown?: ReadonlySet<string>;
  height: number;
}) {
  const { palette } = useAppTheme();
  // Line widths are in the plan's own units: this keeps them the same on
  // screen whatever its size.
  const unit = outline.h / height;
  return (
    <Svg
      width={(height * outline.w) / outline.h}
      height={height}
      viewBox={`${-3 * unit} ${-3 * unit} ${outline.w + 6 * unit} ${outline.h + 6 * unit}`}
    >
      {zones.map(({ id, geometry, color }) => {
        const sent = !shown || shown.has(id);
        return (
          <Rect
            key={id}
            x={geometry.x}
            y={geometry.y}
            width={geometry.w}
            height={geometry.h}
            rx={4 * unit}
            fill={sent ? color || DEFAULT_ZONE_COLOR : "none"}
            fillOpacity={0.75}
            stroke={sent ? "none" : palette.sheetMuted}
            strokeWidth={unit}
            strokeDasharray={[4 * unit, 4 * unit]}
          />
        );
      })}
      <Path d={outlineToPath(outline)} fill="none" stroke={palette.sheetPlan} strokeWidth={2 * unit} />
    </Svg>
  );
}

// A location and what it is about, at the top of a sheet.
export function PlaceCard({
  plan,
  icon,
  title,
  subtitle,
}: {
  plan?: ReactNode;
  icon: string;
  title: string;
  subtitle: string;
}) {
  const { palette } = useAppTheme();
  return (
    <Card>
      <View style={styles.place}>
        {plan ?? <Icon source={icon || "map-marker"} size={34} color={palette.onSurface} />}
        <View style={styles.flex}>
          <Text style={[styles.placeTitle, { color: palette.onSurface }]}>{title}</Text>
          <Muted>{subtitle}</Muted>
        </View>
      </View>
    </Card>
  );
}

export function InfoRow({ label, value }: { label: string; value: string }) {
  const { palette } = useAppTheme();
  return (
    <View accessible style={styles.info}>
      <Text style={[styles.infoLabel, { color: palette.sheetMuted }]}>{label}</Text>
      <Text style={[styles.infoValue, { color: palette.onSurface }]}>{value}</Text>
    </View>
  );
}

// A row that starts something, with what it does underneath.
export function ActionRow({
  icon,
  title,
  hint,
  onPress,
}: {
  icon: string;
  title: string;
  hint?: string;
  onPress: () => void;
}) {
  const { palette } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [styles.action, pressed && { backgroundColor: palette.sheetSoft }]}
    >
      <Icon source={icon} size={26} color={palette.kitAction} />
      <View style={styles.flex}>
        <Text style={[styles.actionTitle, { color: palette.onSurface }]}>{title}</Text>
        {!!hint && <Text style={[styles.actionHint, { color: palette.sheetMuted }]}>{hint}</Text>}
      </View>
      <Icon source="chevron-right" size={22} color={palette.sheetMuted} />
    </Pressable>
  );
}

// "Prêté à Léa", under a location's name. Opens the loan.
export function LoanPill({
  icon,
  label,
  urgent = false,
  onPress,
}: {
  icon: string;
  label: string;
  urgent?: boolean;
  onPress?: () => void;
}) {
  const { palette } = useAppTheme();
  const color = urgent ? palette.sheetCard : palette.kitAction;
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : "text"}
      disabled={!onPress}
      onPress={onPress}
      hitSlop={10}
      style={({ pressed }) => [
        styles.pill,
        {
          backgroundColor: urgent ? palette.sheetWarning : palette.sheetSoft,
          opacity: pressed ? 0.6 : 1,
        },
      ]}
    >
      <Icon source={icon} size={14} color={color} />
      <Text numberOfLines={1} style={[styles.pillText, { color }]}>
        {label}
      </Text>
    </Pressable>
  );
}

export const LENT_ICON = "arrow-top-right";
export const BORROWED_ICON = "arrow-bottom-left";
export const LOANS_ICON = "swap-horizontal";
export const TO_REVIEW_ICON = "undo-variant";

const styles = StyleSheet.create({
  flex: { flex: 1 },
  guide: { fontSize: 17, lineHeight: 24, textAlign: "center", paddingHorizontal: 8 },
  rings: { height: 168, alignItems: "center", justifyContent: "center" },
  ring: { position: "absolute", width: 164, height: 164, borderRadius: 82, borderWidth: 2 },
  ringsCenter: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  code: { flexDirection: "row", justifyContent: "center", gap: 10, paddingVertical: 8 },
  codeBox: {
    width: 62,
    height: 78,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  codeDigit: { fontSize: 42, fontWeight: "700", fontVariant: ["tabular-nums"] },
  bar: { height: 8, borderRadius: 4, overflow: "hidden" },
  barFill: { height: 8, borderRadius: 4 },
  outcome: { alignItems: "center", gap: 14, paddingVertical: 12 },
  outcomeMark: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  place: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  placeTitle: { fontSize: 22, lineHeight: 28, fontWeight: "700" },
  info: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  infoLabel: { fontSize: 16, lineHeight: 22 },
  infoValue: { flexShrink: 1, fontSize: 17, lineHeight: 23, textAlign: "right" },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 60,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  actionTitle: { fontSize: 17, lineHeight: 23 },
  actionHint: { fontSize: 14, lineHeight: 19, marginTop: 2 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "center",
    gap: 4,
    maxWidth: "100%",
    minHeight: 24,
    borderRadius: 12,
    paddingHorizontal: 8,
    marginTop: 4,
  },
  pillText: { flexShrink: 1, fontSize: 13, fontWeight: "600" },
});
