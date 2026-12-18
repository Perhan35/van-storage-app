import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { saveBorrowedLoan } from "../../db/loans";
import { useDraft } from "../../hooks/useDraft";
import { LoanErrorReason, LoanLink, loanErrorReason } from "../../loan/link";
import { borrow, LoanOffer } from "../../loan/session";
import { prepare, randomBytes, waitVisibly } from "../../loan/transport";
import { useAppStore } from "../../store/useAppStore";
import { triggerSuccessHaptic } from "../../utils/haptics";
import { AppSheet, AppSheetHandle } from "../sheets/base/AppSheet";
import { BigButton, Card, FieldRow } from "../sheets/base/SheetUI";
import { useSheetAction } from "../sheets/base/useSheetAction";
import { CodeBoxes, Guide, LoanFailure, Outcome, PlaceCard, Rings } from "./LoanUI";
import { ExchangeRun, useExchange } from "./useExchange";

type Progress = {
  step: "wait" | "offer" | "receiving" | "done" | "error";
  code: string;
  offer: LoanOffer | null;
  locationId: string;
  error: LoanErrorReason;
};

const START: Progress = { step: "wait", code: "", offer: null, locationId: "", error: "failed" };

// Not visible under every letter typed.
const NAME_PAUSE_MS = 600;

// Waits for the phone next to this one to lend a location.
export function ReceiveSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const sheet = useRef<AppSheetHandle>(null);
  const runAction = useSheetAction(sheet);
  const firstName = useAppStore((s) => s.firstName);
  const setFirstName = useAppStore((s) => s.setFirstName);
  const setActiveLocation = useAppStore((s) => s.setActiveLocation);
  const refreshAfterLoan = useAppStore((s) => s.refreshAfterLoan);
  const exchange = useExchange();

  const { draft, patch } = useDraft(open, () => ({ name: firstName }));
  const { draft: view, patch: show } = useDraft<Progress>(open, () => START);
  const [attempt, setAttempt] = useState(0);
  const answer = useRef<((yes: boolean) => void) | null>(null);
  // The newest conversation is the one shown.
  const newest = useRef(0);

  const name = draft.name.trim();
  const [visibleName, setVisibleName] = useState("");
  useEffect(() => {
    if (!open) {
      setVisibleName("");
      return;
    }
    const timer = setTimeout(
      () => {
        setVisibleName(name);
        if (name && name !== useAppStore.getState().firstName) {
          setFirstName(name).catch((e) => console.warn("Saving the name failed", e));
        }
      },
      name === useAppStore.getState().firstName ? 0 : NAME_PAUSE_MS
    );
    return () => clearTimeout(timer);
  }, [open, name, setFirstName]);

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
        run.onEnd(
          waitVisibly({ mode: "borrow", name: visibleName }, (link) => void receive(link, run), fail)
        );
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
          if (refused) show(START);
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
      return () => void setActiveLocation(locationId);
    });

  const body = () => {
    switch (view.step) {
      case "wait":
        return (
          <>
            <Rings />
            <Guide>{t("loan.receive_text")}</Guide>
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
            <Guide muted>{t(name ? "loan.waiting" : "loan.receive_name_first")}</Guide>
          </>
        );
      case "offer":
        return (
          <>
            <Guide>{t("loan.code_text")}</Guide>
            <CodeBoxes code={view.code} />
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
              show(START);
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
            ? t("loan.code_title")
            : view.step === "receiving"
              ? t("loan.receiving")
              : ""
      }
      leave={view.step === "done" ? "close" : "cancel"}
      primary={
        view.step === "done"
          ? { label: t("loan.open_place", { place }), onPress: openPlace }
          : undefined
      }
    >
      {body()}
    </AppSheet>
  );
}

const NAME_LABEL_WIDTH = 116;
