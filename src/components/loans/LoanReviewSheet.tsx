import React, { Ref, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { Icon } from "react-native-paper";
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useTranslation } from "react-i18next";
import type { Location } from "../../db/database";
import {
  applyDecisions,
  getLoanReview,
  LoanDecision,
  LoanReview,
  ReviewCard,
  saveDecisions,
} from "../../db/loans";
import type { LoanField } from "../../loan/diff";
import { LoanMerge, MergedItem, mergeLoanItem } from "../../loan/merge";
import type { LoanItem } from "../../loan/payload";
import { useAppStore } from "../../store/useAppStore";
import { useAppTheme } from "../../theme/useAppTheme";
import { formatLongIso } from "../../utils/date";
import { triggerLightHaptic } from "../../utils/haptics";
import { AppSheet, AppSheetHandle } from "../sheets/base/AppSheet";
import { showToast } from "../sheets/base/overlayStore";
import { BigButton, Card, EMPTY_VALUE, Headline, Muted, PickRow } from "../sheets/base/SheetUI";
import { InfoRow, Outcome, ProgressBar } from "./LoanUI";
import { MergeCard } from "./MergeCard";

// How far a card has to be dragged to count as an answer.
const SWIPE_DISTANCE = 90;
const FLY_MS = 180;
const SETTLE_MS = 400;

type Props = { open: boolean; loanId: string | null; onClose: () => void };

// Back from the borrower: each change, one card at a time. Decisions are
// remembered as they are made and only applied when the sheet closes, so any of
// them can be taken back, and stopping half-way loses nothing.
export function LoanReviewSheet({ open, loanId, onClose }: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const sheet = useRef<AppSheetHandle>(null);
  const swipe = useRef<SwipeHandle>(null);
  const refreshAfterLoan = useAppStore((s) => s.refreshAfterLoan);
  const [review, setReview] = useState<LoanReview | null>(null);
  const [pending, setPending] = useState<LoanDecision[]>([]);
  // How many decisions each press made, for taking back as many.
  const presses = useRef<number[]>([]);
  const [zoneId, setZoneId] = useState<string | null>(null);
  // How the owner wants both versions of the current card put together.
  const [merge, setMerge] = useState<LoanMerge>(NO_MERGE);
  // Decisions are written one after the other, the last one wins.
  const writing = useRef<Promise<void>>(Promise.resolve());

  const location = useAppStore((s) => s.locations.find((l) => l.id === review?.locationId));
  const place = usePlaceName(location);
  const zones = useAppStore((s) => (review && s.zonesByLocation[review.locationId]) || NO_ZONES);

  useEffect(() => {
    if (!open || !loanId) return;
    let current = true;
    setReview(null);
    setPending([]);
    presses.current = [];
    setZoneId(null);
    setMerge(NO_MERGE);
    getLoanReview(loanId)
      .then((loaded) => {
        if (!current) return;
        setReview(loaded);
        setPending(loaded.pending);
      })
      .catch((e) => {
        console.warn("Loading the changes failed", e);
        Alert.alert(t("settings.error"), t("kit.save_error"));
        void sheet.current?.close();
      });
    return () => {
      current = false;
    };
  }, [open, loanId, t]);

  const decided = useMemo(() => new Set(pending.map((d) => d.key)), [pending]);
  const cards = review?.cards ?? [];
  const left = cards.filter((c) => !decided.has(c.key));
  const card = left[0] as ReviewCard | undefined;
  // Never accepted in bulk: these need someone to look at them.
  const simple = left.filter((c) => !c.conflict && !c.needsZone);
  // Including what an earlier sitting already settled.
  const before = review ? review.counts.accepted + review.counts.refused + review.counts.chosen : 0;
  const total = before + cards.length;

  const remember = (next: LoanDecision[]) => {
    setPending(next);
    setZoneId(null);
    setMerge(NO_MERGE);
    if (!loanId) return;
    writing.current = writing.current
      .then(() => saveDecisions(loanId, next))
      .catch((e) => {
        console.warn("Saving the decisions failed", e);
        Alert.alert(t("settings.error"), t("kit.save_error"));
      });
  };

  const decide = (accept: boolean) => {
    if (!card) return;
    triggerLightHaptic();
    presses.current.push(1);
    remember([
      ...pending,
      { key: card.key, accept, ...(accept && card.needsZone && zoneId ? { zoneId } : null) },
    ]);
  };

  const merged =
    review && card?.conflict ? mergeLoanItem(card, review.notesSent, merge) : null;
  const mergeReady =
    !!merged &&
    merged.asked.every((f) => merge.picks[f]) &&
    // The owner's own place may well still be there.
    !(card?.needsZone && merged.fields.includes("place") && !zoneId);
  const rewritten =
    !!merged?.notes &&
    merge.notes !== undefined &&
    !Object.values(merged.notes).includes(merge.notes);

  const keepBoth = () => {
    if (!card || !mergeReady) return;
    triggerLightHaptic();
    presses.current.push(1);
    remember([
      ...pending,
      { key: card.key, accept: true, merge, ...(card.needsZone && zoneId ? { zoneId } : null) },
    ]);
  };

  const acceptRest = () => {
    presses.current.push(simple.length);
    remember([...pending, ...simple.map((c) => ({ key: c.key, accept: true }))]);
  };

  const undo = () => remember(pending.slice(0, -(presses.current.pop() ?? 1)));

  const finish = async () => {
    onClose();
    if (!loanId || pending.length === 0) return;
    try {
      await writing.current;
      const result = await applyDecisions(loanId);
      await refreshAfterLoan();
      if (result.left > 0) showToast(t("loan.left", { count: result.left }));
    } catch (e) {
      console.warn("Applying the decisions failed", e);
      Alert.alert(t("settings.error"), t("kit.save_error"));
    }
  };

  // There from the first card on: if it only showed up after an answer, it would
  // push "Accept the rest" under a finger going through the cards quickly.
  const undoButton = (
    <BigButton
      label={t("loan.undo_last")}
      tone="plain"
      disabled={pending.length === 0}
      onPress={undo}
    />
  );

  const body = () => {
    if (!review) return <View style={styles.loading} />;
    if (!card) {
      const counts = { ...review.counts };
      for (const decision of pending) {
        const change = cards.find((c) => c.key === decision.key);
        if (change?.conflict) counts.chosen++;
        else if (decision.accept) counts.accepted++;
        else counts.refused++;
      }
      return (
        <>
          <Outcome title={t("loan.review_done", { place })} />
          <Card>
            <InfoRow key="accepted" label={t("loan.accepted")} value={String(counts.accepted)} />
            <InfoRow key="refused" label={t("loan.refused")} value={String(counts.refused)} />
            {counts.chosen > 0 && (
              <InfoRow key="chosen" label={t("loan.chosen")} value={String(counts.chosen)} />
            )}
          </Card>
          {undoButton}
        </>
      );
    }

    const n = before + pending.length + 1;
    const blocked = card.needsZone && !zoneId;
    return (
      <>
        <View style={styles.progress}>
          <Muted style={styles.progressText}>{t("loan.review_progress", { place, n, total })}</Muted>
          <ProgressBar value={(n - 1) / total} />
        </View>
        {card.conflict ? (
          <ConflictCards
            key={card.key}
            card={card}
            review={review}
            blocked={blocked}
            onPick={decide}
            merged={merged}
            merge={merge}
            onChangeMerge={setMerge}
            mergeReady={mergeReady}
            onKeepBoth={keepBoth}
          />
        ) : (
          <SwipeCard key={card.key} ref={swipe} canAccept={!blocked} onDecide={decide}>
            <ChangeCard card={card} review={review} />
          </SwipeCard>
        )}
        {card.needsZone && (
          <>
            <Muted style={styles.centeredText}>
              {t("loan.zone_gone", { zone: review.zoneNames.get(card.theirs?.zone ?? "") ?? "" })}
            </Muted>
            <Card>
              {zones.map((zone) => (
                <PickRow
                  key={zone.id}
                  label={zone.name}
                  dot={zone.color}
                  selected={zone.id === zoneId}
                  onPress={() => setZoneId(zone.id)}
                />
              ))}
            </Card>
          </>
        )}
        {!card.conflict && (
          <View style={styles.answers}>
            <AnswerButton
              icon="close"
              label={t("loan.refuse")}
              color={palette.sheetDanger}
              background={palette.sheetCard}
              onPress={() => swipe.current?.fly(false)}
            />
            <AnswerButton
              icon="check"
              label={t("loan.accept")}
              color={palette.onKitAction}
              background={palette.kitAction}
              disabled={blocked}
              onPress={() => swipe.current?.fly(true)}
            />
          </View>
        )}
        {!card.conflict && (
          <BigButton
            label={t("loan.accept_rest", { count: simple.length })}
            tone="plain"
            disabled={simple.length === 0}
            onPress={acceptRest}
          />
        )}
        {undoButton}
      </>
    );
  };

  return (
    <AppSheet
      ref={sheet}
      open={open}
      onClose={finish}
      title={review ? t("loan.review_title", { name: review.person }) : ""}
      leave={review && !card ? "none" : "later"}
      // Only a note written by hand is worth a question: the rest is a tap away.
      guard={{
        dirty: rewritten,
        canSave: mergeReady,
        onSave: () => {
          keepBoth();
          void sheet.current?.close();
        },
      }}
      primary={
        review && !card
          ? { label: t("loan.finish"), onPress: () => void sheet.current?.close() }
          : undefined
      }
    >
      {/* Sheets are drawn outside the app's own gesture root. */}
      <GestureHandlerRootView style={styles.gestureRoot}>{body()}</GestureHandlerRootView>
    </AppSheet>
  );
}

const NO_ZONES: never[] = [];
const NO_MERGE: LoanMerge = { picks: {} };

// The location leaves the list of loans, not the phone: its name stays.
function usePlaceName(location: Location | undefined): string {
  const last = useRef("");
  if (location) last.current = location.name;
  return last.current;
}

// --- The card that is dragged ---

type SwipeHandle = { fly: (accept: boolean) => void };

function SwipeCard({
  ref,
  canAccept,
  onDecide,
  children,
}: {
  ref: Ref<SwipeHandle>;
  canAccept: boolean;
  onDecide: (accept: boolean) => void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const { width } = useWindowDimensions();
  const x = useSharedValue(0);
  const answered = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const fly = (accept: boolean) => {
    // One answer per card, however many taps and swipes land on it.
    if (answered.current) return;
    if (accept && !canAccept) {
      x.value = withSpring(0);
      return;
    }
    answered.current = true;
    x.value = withTiming(accept ? width : -width, { duration: FLY_MS });
    // Not from the animation's own ending, which an interruption can swallow.
    timer.current = setTimeout(() => onDecide(accept), FLY_MS);
  };
  useImperativeHandle(ref, () => ({ fly }));

  const pan = Gesture.Pan()
    // Up and down stays with the sheet.
    .activeOffsetX([-12, 12])
    .failOffsetY([-14, 14])
    .onUpdate((e) => {
      x.value = e.translationX;
    })
    .onEnd((e) => {
      if (Math.abs(e.translationX) > SWIPE_DISTANCE) runOnJS(fly)(e.translationX > 0);
      else x.value = withSpring(0);
    });

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { rotate: `${x.value / 24}deg` }],
  }));
  const acceptStyle = useAnimatedStyle(() => ({
    opacity: interpolate(x.value, [0, SWIPE_DISTANCE], [0, 1], "clamp"),
  }));
  const refuseStyle = useAnimatedStyle(() => ({
    opacity: interpolate(x.value, [-SWIPE_DISTANCE, 0], [1, 0], "clamp"),
  }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.card, { backgroundColor: palette.sheetCard }, cardStyle]}>
        <Animated.Text style={[styles.stamp, styles.stampLeft, { color: palette.kitAction }, acceptStyle]}>
          {t("loan.accept")}
        </Animated.Text>
        <Animated.Text
          style={[styles.stamp, styles.stampRight, { color: palette.sheetDanger }, refuseStyle]}
        >
          {t("loan.refuse")}
        </Animated.Text>
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

function AnswerButton({
  icon,
  label,
  color,
  background,
  disabled = false,
  onPress,
}: {
  icon: string;
  label: string;
  color: string;
  background: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.answer,
        { backgroundColor: background, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 },
      ]}
    >
      <Icon source={icon} size={24} color={color} />
      <Text style={[styles.answerText, { color }]}>{label}</Text>
    </Pressable>
  );
}

// --- What a card says ---

function useFieldText(review: LoanReview) {
  const { t, i18n } = useTranslation();
  return (item: LoanItem, field: LoanField): string => {
    switch (field) {
      case "name":
        return item.name;
      case "place":
        return placeOf(item, review);
      case "qty":
        return `×${item.qty}`;
      case "out":
        if (!item.out) return t("loan.no");
        return item.outCount
          ? t("loan.out_pieces", { count: item.outCount, total: item.qty })
          : t("loan.yes");
      case "notes":
        return item.notes || EMPTY_VALUE;
      case "exp":
        return item.exp ? formatLongIso(item.exp, i18n.language) : EMPTY_VALUE;
      case "season":
        return item.season === "none" ? EMPTY_VALUE : t(`season.${item.season}`);
      case "min":
        return item.min === null ? EMPTY_VALUE : String(item.min);
      case "buy":
        return t(item.buy ? "loan.yes" : "loan.no");
      case "checked":
        return t(item.checked ? "loan.yes" : "loan.no");
      case "tags":
        return item.tags.map((key) => review.tagNames.get(key) ?? key).join(", ") || EMPTY_VALUE;
      case "barcode":
        return item.barcode ?? EMPTY_VALUE;
    }
  };
}

// The same text for a screen reader, which can't make sense of a lone dash.
function useSpoken() {
  const { t } = useTranslation();
  return (text: string) => (text === EMPTY_VALUE ? t("loan.nothing") : text);
}

function placeOf(item: LoanItem, review: LoanReview): string {
  const zone = review.zoneNames.get(item.zone) ?? "";
  const parent = item.parent && review.itemNames.get(item.parent);
  return parent ? (zone ? `${zone}, ${parent}` : parent) : zone;
}

function kindKey(card: ReviewCard): string {
  if (card.conflict) return "loan.kind_both";
  if (card.kind !== "edited") return `loan.kind_${card.kind}`;
  if (card.fields.length > 1) return "loan.kind_edited";
  const [field] = card.fields;
  return field === "place" || field === "name" ? `loan.kind_${field}` : `loan.field_${field}`;
}

function KindLabel({ card }: { card: ReviewCard }) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const red = card.kind === "deleted" && !card.conflict;
  return (
    <View style={[styles.kind, { backgroundColor: palette.sheetSoft }]}>
      <Text style={[styles.kindText, { color: red ? palette.sheetDanger : palette.kitAction }]}>
        {t(kindKey(card))}
      </Text>
    </View>
  );
}

function ChangeCard({ card, review }: { card: ReviewCard; review: LoanReview }) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const textOf = useFieldText(review);
  const spoken = useSpoken();
  const item = card.theirs ?? card.mine;
  if (!item) return null;

  if (card.kind === "checked") {
    return (
      <>
        <KindLabel card={card} />
        <Headline>{review.zoneNames.get(item.zone) ?? ""}</Headline>
        <Muted style={styles.centeredText}>
          {t("loan.checked_count", { count: card.withIds.length + 1 })}
        </Muted>
        <Muted style={styles.effect}>{t("loan.effect_edited")}</Muted>
      </>
    );
  }

  return (
    <>
      <KindLabel card={card} />
      <Headline>{item.name}</Headline>
      {card.kind === "edited" ? (
        card.fields.map((field) => (
          <View key={field} style={styles.field}>
            {card.fields.length > 1 && (
              <Muted style={styles.fieldName}>{t(`loan.field_${field}`)}</Muted>
            )}
            <View style={styles.values}>
              {/* Notes that weren't sent: theirs are added to the owner's. */}
              {card.mine && !(field === "notes" && !review.notesSent) && (
                <>
                  <Text
                    numberOfLines={4}
                    accessibilityLabel={spoken(textOf(card.mine, field))}
                    style={[styles.oldValue, { color: palette.sheetMuted, backgroundColor: palette.sheetBackground }]}
                  >
                    {textOf(card.mine, field)}
                  </Text>
                  <Icon source="arrow-right" size={20} color={palette.sheetMuted} />
                </>
              )}
              <Text
                numberOfLines={4}
                accessibilityLabel={spoken(textOf(item, field))}
                style={[styles.newValue, { color: palette.onSurface, backgroundColor: palette.sheetSoft }]}
              >
                {textOf(item, field)}
              </Text>
            </View>
          </View>
        ))
      ) : (
        <Text style={[styles.where, { color: palette.onSurface }]}>
          {[placeOf(item, review), item.qty > 1 ? `×${item.qty}` : ""].filter(Boolean).join(", ")}
        </Text>
      )}
      {card.withIds.length > 0 && (
        <Text style={[styles.warning, { color: palette.sheetWarning }]}>
          {t(card.kind === "deleted" ? "loan.deleted_with" : "loan.out_with", {
            count: card.withIds.length,
          })}
        </Text>
      )}
      <Muted style={styles.effect}>{t(`loan.effect_${card.kind}`)}</Muted>
    </>
  );
}

// Both versions: one to keep, or the two put together.
function ConflictCards({
  card,
  review,
  blocked,
  onPick,
  merged,
  merge,
  onChangeMerge,
  mergeReady,
  onKeepBoth,
}: {
  card: ReviewCard;
  review: LoanReview;
  // Theirs has nowhere to go until a zone is chosen.
  blocked: boolean;
  onPick: (theirs: boolean) => void;
  merged: MergedItem | null;
  merge: LoanMerge;
  onChangeMerge: (merge: LoanMerge) => void;
  mergeReady: boolean;
  onKeepBoth: () => void;
}) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const textOf = useFieldText(review);
  const spoken = useSpoken();
  const name = (card.mine ?? card.sent ?? card.theirs)?.name ?? "";
  // A tap meant for the card before doesn't choose a version here.
  const ready = useRef(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      ready.current = true;
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, []);

  const version = (label: string, item: LoanItem | null, theirs: boolean) => {
    // Facing a deletion, there is nothing to compare field by field.
    const fields = card.mine && card.theirs ? card.fields : [];
    const linesWith = (show: (text: string) => string) =>
      !item
        ? [t("loan.deleted_value")]
        : fields.length === 0
          ? [t("loan.kept_value"), placeOf(item, review)]
          : fields.map((field) => `${t(`loan.field_${field}`)} : ${show(textOf(item, field))}`);
    const lines = linesWith((text) => text);
    const disabled = theirs && blocked;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[label, ...linesWith(spoken)].join(", ")}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => ready.current && onPick(theirs)}
        style={({ pressed }) => [
          styles.version,
          {
            backgroundColor: pressed ? palette.sheetSoft : palette.sheetCard,
            borderColor: palette.kitAction,
            opacity: disabled ? 0.4 : 1,
          },
        ]}
      >
        <Text style={[styles.versionLabel, { color: palette.kitAction }]}>{label}</Text>
        {lines.map((line, index) => (
          <Text key={index} style={[styles.versionLine, { color: palette.onSurface }]}>
            {line}
          </Text>
        ))}
      </Pressable>
    );
  };

  return (
    <View style={styles.conflict}>
      <KindLabel card={card} />
      <Headline>{name}</Headline>
      <Muted style={styles.centeredText}>{t("loan.choose_keep")}</Muted>
      <View style={[styles.answers, styles.versions]}>
        {version(t("loan.mine"), card.mine, false)}
        {version(t("loan.theirs", { name: review.person }), card.theirs, true)}
      </View>
      {merged?.useful && card.sent && card.mine && card.theirs && (
        <MergeCard
          sent={card.sent}
          mine={card.mine}
          theirs={card.theirs}
          fields={card.fields}
          merged={merged}
          merge={merge}
          onChange={onChangeMerge}
          person={review.person}
          tagNames={review.tagNames}
          textOf={textOf}
          spoken={spoken}
          disabled={!mergeReady}
          onKeepBoth={() => ready.current && onKeepBoth()}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  gestureRoot: { flexGrow: 1, gap: 14 },
  loading: { height: 320 },
  progress: { gap: 8 },
  progressText: { fontSize: 15, textAlign: "center" },
  centeredText: { textAlign: "center", paddingHorizontal: 12 },
  card: {
    minHeight: 260,
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 52,
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    shadowColor: "#000000",
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  stamp: { position: "absolute", top: 14, fontSize: 20, fontWeight: "700" },
  stampLeft: { left: 18 },
  stampRight: { right: 18 },
  kind: { borderRadius: 15, paddingHorizontal: 13, paddingVertical: 5 },
  kindText: { fontSize: 15, fontWeight: "600" },
  field: { alignSelf: "stretch", gap: 4 },
  fieldName: { fontSize: 14, lineHeight: 19, textAlign: "center" },
  values: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  oldValue: {
    flexShrink: 1,
    borderRadius: 12,
    overflow: "hidden",
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 17,
    lineHeight: 23,
    textAlign: "center",
  },
  newValue: {
    flexShrink: 1,
    borderRadius: 12,
    overflow: "hidden",
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 17,
    lineHeight: 23,
    fontWeight: "600",
    textAlign: "center",
  },
  where: { fontSize: 18, lineHeight: 24, textAlign: "center" },
  warning: { fontSize: 16, lineHeight: 22, fontWeight: "600", textAlign: "center" },
  effect: { fontSize: 15, lineHeight: 20, textAlign: "center" },
  answers: { flexDirection: "row", gap: 12 },
  answer: {
    flex: 1,
    minHeight: 60,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  answerText: { fontSize: 17, fontWeight: "600" },
  conflict: { alignItems: "center", gap: 14, paddingVertical: 8 },
  version: {
    flex: 1,
    minHeight: 150,
    borderRadius: 16,
    borderWidth: 2,
    paddingHorizontal: 12,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  versions: { alignSelf: "stretch" },
  versionLabel: { fontSize: 15, lineHeight: 20, fontWeight: "600", textAlign: "center" },
  versionLine: { fontSize: 17, lineHeight: 23, textAlign: "center" },
});
