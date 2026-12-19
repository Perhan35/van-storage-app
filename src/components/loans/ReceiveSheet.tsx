import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { saveBorrowedLoan } from "../../db/loans";
import { useDraft } from "../../hooks/useDraft";
import { LoanErrorReason, LoanLink, loanErrorReason } from "../../loan/link";
import { knockUuid, readQr } from "../../loan/qr";
import { borrow, LoanOffer } from "../../loan/session";
import { prepare, randomBytes, waitVisibly, Waiter } from "../../loan/transport";
import { useAppStore } from "../../store/useAppStore";
import { triggerSuccessHaptic } from "../../utils/haptics";
import { AppSheet, AppSheetHandle } from "../sheets/base/AppSheet";
import { BigButton, Card, FieldRow } from "../sheets/base/SheetUI";
import { useSheetAction } from "../sheets/base/useSheetAction";
import { QrScanner } from "./QrScanner";
import { CodeBoxes, Guide, LoanFailure, Outcome, PlaceCard, Rings } from "./LoanUI";
import { ExchangeRun, useExchange } from "./useExchange";

type Progress = {
  step: "wait" | "offer" | "receiving" | "done" | "error";
  // The secret of the QR code, once read.
  scanned: Uint8Array | null;
  // A QR code was read, but not one of the app's.
  wrongCode: boolean;
  // Null when the QR code replaces it.
  code: string | null;
  offer: LoanOffer | null;
  locationId: string;
  error: LoanErrorReason;
};

const START: Progress = {
  step: "wait",
  scanned: null,
  wrongCode: false,
  code: null,
  offer: null,
  locationId: "",
  error: "failed",
};

// Not visible under every letter typed.
const NAME_PAUSE_MS = 600;

// Waits for the phone next to this one to lend a location.
export function ReceiveSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const sheet = useRef<AppSheetHandle>(null);
  const runAction = useSheetAction(sheet);
  const router = useRouter();
  const pathname = usePathname();
  const firstName = useAppStore((s) => s.firstName);
  const setFirstName = useAppStore((s) => s.setFirstName);
  const setActiveLocation = useAppStore((s) => s.setActiveLocation);
  const refreshAfterLoan = useAppStore((s) => s.refreshAfterLoan);
  const exchange = useExchange();

  const { draft, patch } = useDraft(open, () => ({ name: firstName }));
  const { draft: view, patch: show } = useDraft<Progress>(open, () => START);
  const [attempt, setAttempt] = useState(0);
  const answer = useRef<((yes: boolean) => void) | null>(null);
  const waiter = useRef<Waiter | null>(null);
  // Read by conversations that began before the screen was drawn again.
  const scanned = useRef<Uint8Array | null>(null);
  const setScanned = (secret: Uint8Array | null) => {
    scanned.current = secret;
    waiter.current?.knock(secret && knockUuid(secret));
    show({ ...START, scanned: secret });
  };
  const startOver = useRef(() => {});
  startOver.current = () => setScanned(null);
  useEffect(() => {
    if (open) scanned.current = null;
  }, [open]);
  // The newest conversation is the one shown.
  const newest = useRef(0);

  const name = draft.name.trim();
  const [visibleName, setVisibleName] = useState("");
  const showName = useCallback(() => {
    setVisibleName(name);
    if (name && name !== useAppStore.getState().firstName) {
      setFirstName(name).catch((e) => console.warn("Saving the name failed", e));
    }
  }, [name, setFirstName]);
  useEffect(() => {
    if (!open) {
      setVisibleName("");
      return;
    }
    const timer = setTimeout(
      () => {
        // The lender is already waiting for it: a pause between two letters
        // must not send half a name. A button does, see namePending.
        if (!scanned.current) showName();
      },
      name === useAppStore.getState().firstName ? 0 : NAME_PAUSE_MS
    );
    return () => clearTimeout(timer);
  }, [open, name, showName]);
  // The code was read before there was a name to show.
  const namePending = view.step === "wait" && !!view.scanned && !visibleName;

  // Stays visible until the sheet closes, even once everything has arrived: if
  // the lender never heard so, they can send it again.
  useEffect(() => {
    if (!open || !visibleName) return;
    const run = exchange.begin();
    const fail = (e: unknown) => {
      if (!run.alive()) return;
      console.warn("Waiting for a phone failed", e);
      show({ step: "error", error: loanErrorReason(e) });
    };
    const wait = async () => {
      try {
        await prepare();
        if (!run.alive()) return;
        const visible = waitVisibly(
          { mode: "borrow", name: visibleName },
          (link) => void receive(link, run),
          fail
        );
        waiter.current = visible;
        // Read before there was a name to show.
        if (scanned.current) visible.knock(knockUuid(scanned.current));
        run.onEnd(() => {
          if (waiter.current === visible) waiter.current = null;
          visible.stop();
        });
      } catch (e) {
        fail(e);
      }
    };

    const receive = async (link: LoanLink, current: ExchangeRun) => {
      const turn = ++newest.current;
      const shown = () => current.alive() && newest.current === turn;
      // Before that, nobody has seen anything: a phone that only passed by.
      let started = false;
      let locationId = "";
      let refused = false;
      try {
        await borrow(link, randomBytes, {
          scanned: scanned.current,
          confirmOffer: (code, offer) =>
            new Promise<boolean>((resolve) => {
              if (!shown()) {
                resolve(false);
                return;
              }
              started = true;
              answer.current = (yes) => {
                refused = !yes;
                resolve(yes);
              };
              show({ step: "offer", code, offer });
            }),
          onReceiving: () => {
            if (shown()) show({ step: "receiving" });
          },
          save: async (payload, key) => {
            locationId = await saveBorrowedLoan(payload, key);
          },
        });
      } catch (e) {
        if (!locationId) {
          if (!shown() || !started) return;
          if (refused) startOver.current();
          else fail(e);
          return;
        }
        // Saved here, but the lender may not know: they can send it again.
        console.warn("Confirming the loan failed", e);
      } finally {
        link.close();
      }
      try {
        await refreshAfterLoan();
      } catch (e) {
        console.warn("Refreshing after a loan failed", e);
      }
      if (!shown()) return;
      triggerSuccessHaptic();
      show({ step: "done", locationId });
    };

    void wait();
    return () => exchange.end();
  }, [open, visibleName, attempt, exchange, show, refreshAfterLoan]);

  const reply = (yes: boolean) => {
    answer.current?.(yes);
    answer.current = null;
  };

  const place = view.offer?.location ?? "";
  const person = view.offer?.from ?? "";

  const openPlace = () =>
    runAction(async () => {
      const { locationId } = view;
      return async () => {
        await setActiveLocation(locationId);
        // Received from the settings: the map is the screen underneath.
        if (pathname !== "/") router.dismissTo("/");
      };
    });

  const readCode = (text: string) => {
    try {
      const secret = readQr(text);
      if (!secret) {
        show({ wrongCode: true });
        return;
      }
      triggerSuccessHaptic();
      setScanned(secret);
    } catch (e) {
      show({ step: "error", error: loanErrorReason(e) });
    }
  };

  const body = () => {
    switch (view.step) {
      case "wait":
        if (view.scanned && !namePending) {
          return (
            <>
              <Rings />
              <Guide>{t("loan.connecting")}</Guide>
              <Guide muted>{t("loan.keep_close")}</Guide>
              <BigButton label={t("loan.scan_again")} tone="plain" onPress={() => setScanned(null)} />
            </>
          );
        }
        return (
          <>
            {view.scanned ? (
              <Guide>{t("loan.scan_name_first")}</Guide>
            ) : (
              <>
                {open && <QrScanner onRead={readCode} />}
                <Guide>{t(view.wrongCode ? "loan.scan_wrong" : "loan.scan_it")}</Guide>
                <Guide muted>{t("loan.scan_it_where")}</Guide>
              </>
            )}
            <Card>
              <FieldRow
                label={t("loan.first_name")}
                labelWidth={NAME_LABEL_WIDTH}
                value={draft.name}
                onChangeText={(value) => patch({ name: value })}
                placeholder={t("loan.first_name_example")}
                autoCapitalize="words"
                autoCorrect={false}
                maxLength={30}
                returnKeyType="done"
              />
            </Card>
            {!view.scanned && (
              <Guide muted>{t(name ? "loan.scan_or_name" : "loan.receive_name_first")}</Guide>
            )}
          </>
        );
      case "offer":
        return (
          <>
            {view.code !== null && (
              <>
                <Guide>{t("loan.code_text")}</Guide>
                <CodeBoxes code={view.code} />
              </>
            )}
            <PlaceCard
              icon={view.offer?.icon ?? ""}
              title={t("loan.offer", { name: person, place })}
              subtitle={[
                t("nav.zone_count", { count: view.offer?.zones ?? 0 }),
                t("map.objects_count", { count: view.offer?.items ?? 0 }),
              ].join(", ")}
            />
            <Guide muted>{t("loan.offer_text")}</Guide>
            <BigButton label={t("loan.accept")} onPress={() => reply(true)} />
            <BigButton label={t("loan.refuse")} tone="plainDanger" onPress={() => reply(false)} />
          </>
        );
      case "receiving":
        return (
          <>
            <Rings />
            <Guide>{t("loan.keep_close")}</Guide>
          </>
        );
      case "done":
        return (
          <Outcome title={t("loan.received_done", { place })}>
            <Guide muted>{t("loan.received_text", { name: person })}</Guide>
          </Outcome>
        );
      case "error":
        return (
          <LoanFailure
            reason={view.error}
            person={person}
            onRetry={() => {
              setScanned(null);
              setAttempt((n) => n + 1);
            }}
          />
        );
    }
  };

  return (
    <AppSheet
      ref={sheet}
      open={open}
      onClose={onClose}
      title={
        view.step === "wait"
          ? t("loan.receive")
          : view.step === "offer"
            ? t(view.code === null ? "loan.offer_title" : "loan.code_title")
            : view.step === "receiving"
              ? t("loan.receiving")
              : ""
      }
      leave={view.step === "done" ? "close" : "cancel"}
      primary={
        view.step === "done"
          ? { label: t("loan.open_place", { place }), onPress: openPlace }
          : namePending
            ? { label: t("loan.continue"), onPress: showName, disabled: !name }
            : undefined
      }
    >
      {body()}
    </AppSheet>
  );
}

const NAME_LABEL_WIDTH = 116;
