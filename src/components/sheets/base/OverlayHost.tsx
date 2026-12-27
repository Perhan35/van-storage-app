import React, { useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, PanResponder, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../../store/useAppStore";
import { useAppTheme } from "../../../theme/useAppTheme";
import { BigButton } from "./SheetUI";
import { cancelQuestion, hideToast, useOverlayStore } from "./overlayStore";

const SLIDE_MS = 240;
const SLIDE = { duration: SLIDE_MS, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
// How far down the question has to be dragged to be closed.
const DRAG_TO_CLOSE = 70;
// Height of the button pinned at the bottom of a sheet, with some air.
const ABOVE_SHEET_BUTTON = 86;

// Everything drawn above the sheets. Mounted once, by SheetRoot.
export function OverlayHost() {
  const outsideTap = useOverlayStore((s) => s.outsideTap);
  const asking = useOverlayStore((s) => s.question !== null);
  const { t } = useTranslation();

  return (
    <>
      {outsideTap && !asking && outsideTap.top > 0 && (
        <Pressable
          accessibilityLabel={t("expiration.close")}
          onPress={outsideTap.onPress}
          style={[styles.outsideTap, { height: outsideTap.top }]}
        />
      )}
      <ToastBar />
      <QuestionCard />
    </>
  );
}

// A small bottom sheet with large buttons. Drawn here rather than as a real
// sheet: a second sheet would hide the form underneath, which has to stay
// visible while asking about it.
function QuestionCard() {
  const question = useOverlayStore((s) => s.question);
  const { palette } = useAppTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  // Kept on show while it slides out.
  const [shown, setShown] = useState(question);
  const height = useSharedValue(600);
  const progress = useSharedValue(0);
  const drag = useSharedValue(0);

  useEffect(() => {
    if (question) {
      setShown(question);
      drag.value = 0;
      progress.value = reducedMotion ? 1 : withTiming(1, SLIDE);
      return;
    }
    if (reducedMotion) {
      progress.value = 0;
      setShown(null);
      return;
    }
    progress.value = withTiming(0, SLIDE, (finished) => {
      if (finished) runOnJS(setShown)(null);
    });
  }, [question, reducedMotion, progress, drag]);

  // Registered when the question appears, so after the sheet's own listener:
  // Android asks the latest one first.
  const questionId = question?.id;
  useEffect(() => {
    if (questionId === undefined) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      cancelQuestion();
      return true;
    });
    return () => sub.remove();
  }, [questionId]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => g.dy > 6 && g.dy > Math.abs(g.dx),
        onPanResponderMove: (_e, g) => {
          drag.value = Math.max(0, g.dy);
        },
        onPanResponderRelease: (_e, g) => {
          if (g.dy > DRAG_TO_CLOSE || (g.dy > 20 && g.vy > 0.6)) cancelQuestion();
          else drag.value = withTiming(0, SLIDE);
        },
        onPanResponderTerminate: () => {
          drag.value = withTiming(0, SLIDE);
        },
      }),
    [drag]
  );

  const dimStyle = useAnimatedStyle(() => ({ opacity: progress.value * 0.45 }));
  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * height.value + drag.value }],
  }));

  if (!shown) return null;

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents={question ? "auto" : "none"}
      accessibilityViewIsModal
    >
      <Animated.View style={[StyleSheet.absoluteFill, styles.dim, dimStyle]}>
        <Pressable
          accessible={false}
          style={StyleSheet.absoluteFill}
          onPress={() => cancelQuestion()}
        />
      </Animated.View>
      <Animated.View
        {...pan.panHandlers}
        role="alertdialog"
        aria-label={shown.title}
        onLayout={(e) => {
          height.value = e.nativeEvent.layout.height;
        }}
        style={[
          styles.card,
          { backgroundColor: palette.sheetBackground, paddingBottom: Math.max(insets.bottom, 16) + 8 },
          cardStyle,
        ]}
      >
        <View style={[styles.grabber, { backgroundColor: palette.sheetGrabber }]} />
        <Text accessibilityRole="header" style={[styles.title, { color: palette.onSurface }]}>
          {shown.title}
        </Text>
        {!!shown.message && (
          <Text style={[styles.message, { color: palette.sheetMuted }]}>{shown.message}</Text>
        )}
        <View style={styles.buttons}>
          {shown.buttons.map((button) => (
            <BigButton
              key={button.key}
              label={button.label}
              tone={button.tone}
              disabled={button.disabled}
              onPress={() => shown.answer(button.key)}
            />
          ))}
        </View>
      </Animated.View>
    </View>
  );
}

// "« Lampe » supprimé — Annuler".
function ToastBar() {
  const toast = useOverlayStore((s) => s.toast);
  const overSheet = useOverlayStore((s) => s.openSheets > 0);
  const leftHanded = useAppStore((s) => s.leftHanded);
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const opacity = useSharedValue(0);
  const [shown, setShown] = useState(toast);
  const pressed = useRef<number | null>(null);

  useEffect(() => {
    if (toast) {
      setShown(toast);
      opacity.value = withTiming(1, { duration: 150 });
      return;
    }
    opacity.value = withTiming(0, { duration: 150 }, (finished) => {
      if (finished) runOnJS(setShown)(null);
    });
  }, [toast, opacity]);

  const barStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  if (!shown) return null;

  return (
    <Animated.View
      pointerEvents={toast ? "auto" : "none"}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[
        styles.toast,
        overSheet
          ? { bottom: insets.bottom + ABOVE_SHEET_BUTTON, left: 16, right: 16 }
          : // Leaves the "+" button in the bottom corner free.
            { bottom: insets.bottom + 18, left: leftHanded ? 92 : 16, right: leftHanded ? 16 : 92 },
        barStyle,
      ]}
    >
      <Text style={styles.toastText}>{shown.text}</Text>
      {shown.onUndo && (
        <Pressable
          accessibilityRole="button"
          hitSlop={4}
          onPress={() => {
            // Once only, even on a double tap while the message fades.
            if (pressed.current === shown.id) return;
            pressed.current = shown.id;
            hideToast(shown.id);
            shown.onUndo?.();
          }}
          style={styles.toastButton}
        >
          <Text style={styles.toastButtonText}>{t("nav.undo")}</Text>
        </Pressable>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  outsideTap: { position: "absolute", top: 0, left: 0, right: 0 },
  dim: { backgroundColor: "#000000" },
  card: {
    position: "absolute",
    bottom: 0,
    alignSelf: "center",
    width: "100%",
    maxWidth: 640,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 8,
    paddingHorizontal: 16,
    gap: 14,
  },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: "center" },
  title: { fontSize: 17, fontWeight: "600", textAlign: "center", paddingTop: 4, paddingHorizontal: 8 },
  message: { fontSize: 16, lineHeight: 22, textAlign: "center", paddingHorizontal: 8 },
  buttons: { gap: 8 },
  toast: {
    position: "absolute",
    maxWidth: 480,
    minHeight: 54,
    borderRadius: 14,
    backgroundColor: "#2B2B2B",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 16,
    paddingRight: 6,
  },
  toastText: { flex: 1, color: "#FFFFFF", fontSize: 15, paddingVertical: 8 },
  toastButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: 12 },
  toastButtonText: { color: "#8CC4FA", fontSize: 15, fontWeight: "600" },
});
