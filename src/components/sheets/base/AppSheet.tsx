import React, {
  ReactElement,
  ReactNode,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { BackHandler, Keyboard, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import type { ScrollViewInstance, ScrollViewProps } from "react-native";
import { TrueSheet, TrueSheetOverlay, TrueSheetProvider } from "@lodev09/react-native-true-sheet";
import type { TrueSheetMethods } from "@lodev09/react-native-true-sheet";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../../store/useAppStore";
import { useAppTheme } from "../../../theme/useAppTheme";
import { OverlayHost } from "./OverlayHost";
import { BigButton, IconLink, LinkButton } from "./SheetUI";
import { ask, cancelQuestion, countOpenSheet, setOutsideTap } from "./overlayStore";

// The only file that knows the bottom-sheet library, so it can be swapped for
// another one. Every sheet of the app goes through AppSheet.

// Goes once around the app: lets sheets open, and draws the questions and the
// undo message above them.
export function SheetRoot({ children }: { children: ReactNode }) {
  return (
    <TrueSheetProvider>
      {children}
      <TrueSheetOverlay>
        <OverlayHost />
      </TrueSheetOverlay>
    </TrueSheetProvider>
  );
}

export type AppSheetHandle = {
  // Resolves once the sheet has left the screen. Wait for it before
  // navigating, deleting what the sheet shows, or opening another one.
  close: () => Promise<void>;
  // Same as tapping outside: asks first if something would be lost.
  requestClose: () => Promise<boolean>;
};

type Guard = {
  dirty: boolean;
  canSave: boolean;
  // Saves and closes, like the form's own button.
  onSave: () => void;
};

type Props = {
  open: boolean;
  // The sheet is off the screen, whoever closed it. Set `open` to false here.
  onClose: () => void;
  title: string;
  ref?: React.Ref<AppSheetHandle>;
  // "cancel" for a form, "close" when there is nothing to save, "later" for an
  // offer that can wait, "none" when
  // the sheet's own buttons are the ways out.
  leave?: "cancel" | "close" | "later" | "none";
  // The large button pinned at the bottom.
  primary?: { label: string; onPress: () => void; disabled?: boolean };
  // An icon at the top right (left in left-handed mode), gone while an inner
  // page is shown.
  action?: { icon: string; label: string; onPress: () => void };
  // Unsaved changes. Without it the sheet always closes at once.
  guard?: Guard;
  // Set while an inner page (zone list, calendar…) replaces the form: the
  // button at the top left goes back to it instead of leaving.
  page?: { key: string; backLabel: string; onBack: () => void } | null;
  // False while something in the sheet needs vertical drags for itself.
  draggable?: boolean;
  // Just before the sheet slides in: the moment to focus a field, so the
  // keyboard comes up with it.
  onWillOpen?: () => void;
  scrollProps?: ScrollViewProps;
  scrollRef?: React.RefObject<ScrollViewInstance | null>;
  children: ReactNode;
};

type Phase = "closed" | "opening" | "open" | "closing";

// Sheets on their way out. The next one waits for them: two at once would
// hide or cancel each other.
const leaving = new Set<Promise<void>>();

const DETENTS: ("auto" | number)[] = ["auto", 1];

export function AppSheet({
  open,
  onClose,
  title,
  ref,
  leave = "cancel",
  primary,
  action,
  guard,
  page,
  draggable = true,
  onWillOpen,
  scrollProps,
  scrollRef: outerScrollRef,
  children,
}: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const leftHanded = useAppStore((s) => s.leftHanded);
  const sheetRef = useRef<TrueSheetMethods>(null);
  const ownScrollRef = useRef<ScrollViewInstance>(null);
  const scrollRef = outerScrollRef ?? ownScrollRef;
  const phase = useRef<Phase>("closed");
  const wanted = useRef(open);
  // Asked to open again while still sliding out.
  const reopen = useRef(false);
  const closed = useRef<{ promise: Promise<void>; resolve: () => void } | null>(null);
  const [presented, setPresented] = useState(false);
  const top = useRef<number | null>(null);
  const formScrollY = useRef(0);

  const latest = useRef({ guard, page, onClose });
  latest.current = { guard, page, onClose };

  const trackLeaving = useCallback(() => {
    if (closed.current) return closed.current.promise;
    let resolve = () => {};
    const promise = new Promise<void>((r) => {
      resolve = r;
    });
    closed.current = { promise, resolve };
    leaving.add(promise);
    return promise;
  }, []);

  // Lets go of whoever waits for this sheet to be gone.
  const releaseLeaving = useCallback(() => {
    const done = closed.current;
    closed.current = null;
    if (!done) return;
    leaving.delete(done.promise);
    done.resolve();
  }, []);

  // Its screen can go away while it slides out (two quick presses on Android's
  // back button). The end of the slide is then never reported, and without this
  // no sheet of the app would open again.
  useEffect(() => releaseLeaving, [releaseLeaving]);

  const close = useCallback((): Promise<void> => {
    if (phase.current === "closed") return Promise.resolve();
    if (phase.current === "closing") return trackLeaving();
    phase.current = "closing";
    Keyboard.dismiss();
    const promise = trackLeaving();
    sheetRef.current?.dismiss().catch(() => {});
    return promise;
  }, [trackLeaving]);

  const present = useCallback(async () => {
    phase.current = "opening";
    await Promise.all(leaving);
    if (!wanted.current) {
      phase.current = "closed";
      return;
    }
    try {
      await sheetRef.current?.present();
    } catch (err) {
      console.warn("Opening a sheet failed", err);
      phase.current = "closed";
      latest.current.onClose();
      return;
    }
    if (phase.current === "opening") phase.current = "open";
    // Closed by its parent before it had finished opening.
    if (!wanted.current) close();
  }, [close]);

  useEffect(() => {
    wanted.current = open;
    if (open) {
      // Or a page would come back to where the previous opening was scrolled.
      formScrollY.current = 0;
      if (phase.current === "closed") present();
      else if (phase.current === "closing") reopen.current = true;
    } else {
      reopen.current = false;
      if (phase.current === "open") close();
    }
  }, [open, present, close]);

  const handleDidDismiss = () => {
    phase.current = "closed";
    top.current = null;
    setPresented(false);
    releaseLeaving();
    if (reopen.current) {
      reopen.current = false;
      present();
      return;
    }
    latest.current.onClose();
  };

  // Every way out of the sheet ends up here: the button at the top left, a
  // swipe down, a tap outside, Android's back button. Resolves to whether the
  // sheet is on its way out.
  const requestClose = useCallback(async (): Promise<boolean> => {
    if (cancelQuestion()) return false;
    const { guard: g } = latest.current;
    if (!g?.dirty) {
      close();
      return true;
    }
    const answer = await ask({
      title: t("sheet.unsaved_title"),
      buttons: [
        { key: "save", label: t("zone.save"), tone: "primary", disabled: !g.canSave },
        { key: "discard", label: t("sheet.unsaved_discard"), tone: "plainDanger" },
        { key: "stay", label: t("sheet.unsaved_stay"), tone: "plain" },
      ],
      cancelKey: "stay",
    });
    if (answer === "save") latest.current.guard?.onSave();
    else if (answer === "discard") close();
    return answer !== "stay";
  }, [close, t]);

  useEffect(() => (open ? countOpenSheet(requestClose) : undefined), [open, requestClose]);

  useImperativeHandle(ref, () => ({ close, requestClose }), [close, requestClose]);

  // A dismissal can't be refused while it is happening, so the sheet is locked
  // as soon as there is something to lose. The library then reports swipes and
  // the back button, but not taps outside: those are caught by a transparent
  // area drawn above the sheet (see OverlayHost).
  const dirty = !!guard?.dirty;
  const reportOutsideTap = useCallback(() => {
    if (top.current !== null) setOutsideTap({ top: top.current, onPress: requestClose });
  }, [requestClose]);
  const catchTaps = dirty && presented;
  useEffect(() => {
    if (!catchTaps) return;
    reportOutsideTap();
    return () => setOutsideTap(null);
  }, [catchTaps, reportOutsideTap]);

  const handlePosition = (position: number) => {
    const next = Math.round(position);
    if (top.current === next) return;
    top.current = next;
    if (catchTaps) reportOutsideTap();
  };

  // Android's back button leaves an inner page for the form. Registered after
  // the sheet's own listener, so it is asked first.
  const pageKey = page?.key ?? null;
  useEffect(() => {
    if (!pageKey) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      latest.current.page?.onBack();
      return true;
    });
    return () => sub.remove();
  }, [pageKey]);

  // A page starts at its top; the form comes back where it was left.
  const shownPage = useRef(pageKey);
  useEffect(() => {
    if (shownPage.current === pageKey) return;
    shownPage.current = pageKey;
    const y = pageKey ? 0 : formScrollY.current;
    const frame = requestAnimationFrame(() => scrollRef.current?.scrollTo({ y, animated: false }));
    return () => cancelAnimationFrame(frame);
  }, [pageKey, scrollRef]);

  const header: ReactElement = (
    // Left-handed mode swaps the two sides.
    <View style={[styles.header, leftHanded && styles.headerLeft]}>
      <View style={[styles.side, leftHanded && styles.end]}>
        {page ? (
          <LinkButton
            label={`‹ ${page.backLabel}`}
            accessibilityLabel={t("sheet.back_to", { name: page.backLabel })}
            onPress={page.onBack}
          />
        ) : leave === "none" ? null : (
          <LinkButton
            label={t(
              leave === "close" ? "expiration.close" : leave === "later" ? "tags.later" : "map.cancel"
            )}
            onPress={requestClose}
          />
        )}
      </View>
      <Text
        accessibilityRole="header"
        numberOfLines={2}
        style={[styles.title, { color: palette.onSurface }]}
      >
        {title}
      </Text>
      <View style={[styles.side, !leftHanded && styles.end]}>
        {action && !page && (
          <IconLink icon={action.icon} label={action.label} onPress={action.onPress} />
        )}
      </View>
    </View>
  );

  return (
    <TrueSheet
      ref={sheetRef as React.Ref<TrueSheet>}
      style={styles.body}
      detents={DETENTS}
      dismissible={!dirty}
      draggable={draggable}
      cornerRadius={24}
      backgroundColor={palette.sheetBackground}
      backgroundStyle={{ backgroundColor: palette.sheetBackground }}
      // iOS draws and translates its own handle as long as none is described.
      grabberOptions={
        Platform.OS === "ios"
          ? undefined
          : { width: 40, height: 5, topMargin: 8, color: palette.sheetGrabber, adaptive: false }
      }
      accessibilityOptions={{
        paneTitle: title,
        grabberLabel: t("sheet.handle"),
        expandActionLabel: t("sheet.expand"),
        collapseActionLabel: t("sheet.collapse"),
        expandedValue: t("sheet.expanded"),
        collapsedValue: t("sheet.collapsed"),
      }}
      header={header}
      headerStyle={{ backgroundColor: palette.sheetBackground }}
      footer={
        primary ? (
          <View style={[styles.footer, { borderTopColor: palette.sheetLine }]}>
            <BigButton label={primary.label} onPress={primary.onPress} disabled={primary.disabled} />
          </View>
        ) : undefined
      }
      footerStyle={{ backgroundColor: palette.sheetBackground }}
      // Only a floating footer rises above the keyboard; the room under it is
      // added to the scrolling content by the library.
      footerOptions={{ position: "absolute" }}
      scrollableRef={scrollRef}
      scrollableOptions={{ keyboardScrollOffset: 16 }}
      onWillPresent={(e) => {
        top.current = Math.round(e.nativeEvent.position);
        onWillOpen?.();
      }}
      onDidPresent={(e) => {
        top.current = Math.round(e.nativeEvent.position);
        setPresented(true);
      }}
      onWillDismiss={() => {
        phase.current = "closing";
        trackLeaving();
        setPresented(false);
      }}
      onDidDismiss={handleDidDismiss}
      onDismissAttempt={requestClose}
      onPositionChange={(e) => handlePosition(e.nativeEvent.position)}
      onDetentChange={(e) => handlePosition(e.nativeEvent.position)}
    >
      <ScrollView
        ref={scrollRef}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        {...scrollProps}
        onScroll={(e) => {
          if (!pageKey) formScrollY.current = e.nativeEvent.contentOffset.y;
          scrollProps?.onScroll?.(e);
        }}
        contentContainerStyle={[styles.content, scrollProps?.contentContainerStyle]}
      >
        {children}
      </ScrollView>
    </TrueSheet>
  );
}

const styles = StyleSheet.create({
  // Room for the handle, which is drawn over the top of the sheet.
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 16,
    paddingHorizontal: 8,
    paddingBottom: 6,
    minHeight: 66,
  },
  side: { minWidth: 96, alignItems: "flex-start" },
  headerLeft: { flexDirection: "row-reverse" },
  end: { alignItems: "flex-end" },
  title: { flex: 1, textAlign: "center", fontSize: 17, fontWeight: "600" },
  // Without it, a list taller than the sheet keeps the sheet's full height below
  // the header, and its end goes past the bottom of the screen by that much
  // (seen on Android; the library only does this by itself on the web).
  body: { flexShrink: 1, minHeight: 0 },
  content: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 16, gap: 14 },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
