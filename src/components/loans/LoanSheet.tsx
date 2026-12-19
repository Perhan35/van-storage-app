import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Location } from "../../db/database";
import {
  buildReturn,
  countBorrowedChanges,
  eraseBorrowedLoan,
  getLoanKey,
  listLoans,
  Loan,
  saveReturn,
} from "../../db/loans";
import { useDraft } from "../../hooks/useDraft";
import { loanTag } from "../../loan/crypto";
import { LoanErrorReason, LoanLink, loanErrorReason } from "../../loan/link";
import { giveBack, takeBack } from "../../loan/session";
import { connectTo, lookAround, prepare, randomBytes, waitVisibly } from "../../loan/transport";
import { useAppStore } from "../../store/useAppStore";
import { formatLongIso, toIsoDate } from "../../utils/date";
import { triggerSuccessHaptic } from "../../utils/haptics";
import { AppSheet, AppSheetHandle } from "../sheets/base/AppSheet";
import { askConfirm } from "../sheets/base/overlayStore";
import { BigButton, Card, Muted } from "../sheets/base/SheetUI";
import { useSheetAction } from "../sheets/base/useSheetAction";
import { openLoanSheet } from "./loanSheetStore";
import {
  Guide,
  InfoRow,
  LoanFailure,
  LoanPlan,
  Outcome,
  PlaceCard,
  ProgressBar,
  Rings,
} from "./LoanUI";
import { useExchange } from "./useExchange";

type Progress = {
  step: "loan" | "near" | "moving" | "done" | "error";
  progress: number;
  error: LoanErrorReason;
  // Lent: how many changes came back.
  changes: number;
};

const START: Progress = { step: "loan", progress: 0, error: "failed", changes: 0 };

type Props = { open: boolean; loanId: string | null; onClose: () => void };

// A loan under way, on either phone: what it is, and its end.
export function LoanSheet({ open, loanId, onClose }: Props) {
  const { t, i18n } = useTranslation();
  const sheet = useRef<AppSheetHandle>(null);
  const runAction = useSheetAction(sheet);
  const exchange = useExchange();
  const firstName = useAppStore((s) => s.firstName);
  const refreshAfterLoan = useAppStore((s) => s.refreshAfterLoan);
  const endLoan = useAppStore((s) => s.endLoan);
  const zonesByLocation = useAppStore((s) => s.zonesByLocation);
  const currentLoan = useAppStore((s) => s.loans.find((l) => l.id === loanId));
  const currentLocation = useAppStore((s) =>
    s.locations.find((l) => l.id === currentLoan?.locationId)
  );
  // Both are gone once it has ended, while the sheet still says so.
  const last = useRef<{ loan: Loan; location: Location } | null>(null);
  if (currentLoan && currentLocation) last.current = { loan: currentLoan, location: currentLocation };
  const loan = last.current?.loan;
  const location = last.current?.location;

  const { draft: view, patch: show } = useDraft<Progress>(open, () => START);
  const [changed, setChanged] = useState<number | null>(null);
  // The return is saved, but the rest of the app hasn't been told yet.
  const received = useRef(false);

  useEffect(() => {
    if (!open) exchange.end();
  }, [open, exchange]);

  const borrowed = loan?.role === "borrowed";
  useEffect(() => {
    setChanged(null);
    if (!open || !loanId || !borrowed) return;
    let current = true;
    countBorrowedChanges(loanId)
      .then((count) => current && setChanged(count))
      .catch((e) => console.warn("Counting the changes failed", e));
    return () => {
      current = false;
    };
  }, [open, loanId, borrowed]);

  // Already in place, closed, when the first loan is opened.
  if (!loan || !location) {
    return (
      <AppSheet ref={sheet} open={false} onClose={onClose} title="">
        {null}
      </AppSheet>
    );
  }

  const place = location.name;
  const { person } = loan;

  const fail = (e: unknown) => {
    exchange.end();
    console.warn("Returning a loan failed", e);
    show({ step: "error", error: loanErrorReason(e) });
  };

  // --- Owner ---

  const receive = async () => {
    const run = exchange.begin();
    show({ step: "near" });
    const takeOne = async (link: LoanLink, key: string) => {
      let started = false;
      try {
        await takeBack(
          link,
          randomBytes,
          loan.id,
          key,
          () => {
            started = true;
            if (run.alive()) show({ step: "moving" });
          },
          async (payload) => {
            await saveReturn(payload);
            received.current = true;
          }
        );
      } catch (e) {
        if (!received.current) {
          if (run.alive() && started) fail(e);
          return;
        }
        console.warn("Confirming the return failed", e);
      } finally {
        link.close();
      }
      if (!run.alive()) return;
      // Counted without ending the loan: if the borrower never heard it had
      // arrived, they send it again for as long as this sheet is open.
      const loans = await listLoans().catch(() => []);
      if (!run.alive()) return;
      triggerSuccessHaptic();
      show({ step: "done", changes: loans.find((l) => l.id === loan.id)?.toReview ?? 0 });
    };
    try {
      await prepare();
      const key = await getLoanKey(loan.id);
      if (!run.alive()) return;
      const waiter = waitVisibly(
        { mode: "return", tag: loanTag(loan.id) },
        (link) => void takeOne(link, key),
        (e) => run.alive() && fail(e)
      );
      run.onEnd(waiter.stop);
    } catch (e) {
      if (run.alive()) fail(e);
    }
  };

  const close = async () => {
    onClose();
    if (!received.current) return;
    received.current = false;
    try {
      await refreshAfterLoan();
    } catch (e) {
      console.warn("Refreshing after a loan failed", e);
    }
  };

  const review = () => runAction(async () => () => openLoanSheet({ kind: "review", loanId: loan.id }));

  const endWithoutReceiving = async () => {
    const confirmed = await askConfirm({
      title: t("loan.end_title"),
      message: t("loan.end_without_text", { place }),
      confirmLabel: t("loan.end_confirm"),
      cancelLabel: t("map.cancel"),
      danger: true,
    });
    if (confirmed) runAction(async () => () => endLoan(loan));
  };

  // --- Borrower ---

  const give = async () => {
    const run = exchange.begin();
    show({ step: "near", progress: 0 });
    const failed = (e: unknown) => run.alive() && fail(e);
    try {
      await prepare();
      const { payload, key } = await buildReturn(loan.id, firstName);
      if (!run.alive()) return;
      const tag = loanTag(loan.id);
      let found = false;
      const send = async (id: string) => {
        try {
          await stop();
          if (!run.alive()) return;
          show({ step: "moving" });
          const link = await connectTo(id);
          run.onEnd(() => link.close());
          if (!run.alive()) return;
          await giveBack(link, randomBytes, key, payload, (progress) => {
            if (run.alive()) show({ progress });
          });
          // The owner has it all: the copy goes, sheet open or not.
          await eraseBorrowedLoan(loan.id);
          await refreshAfterLoan();
          if (!run.alive()) return;
          triggerSuccessHaptic();
          show({ step: "done" });
          exchange.end();
        } catch (e) {
          failed(e);
        }
      };
      const stop = lookAround((id, waiting) => {
        if (found || !run.alive() || waiting.mode !== "return" || waiting.tag !== tag) return;
        found = true;
        void send(id);
      }, failed);
      run.onEnd(() => void stop());
    } catch (e) {
      failed(e);
    }
  };

  const eraseWithoutReturning = async () => {
    const confirmed = await askConfirm({
      title: t("loan.erase_title", { place }),
      message:
        changed === 0
          ? t("loan.erase_text_none", { place })
          : t("loan.erase_text", { name: person, count: changed ?? 2 }),
      confirmLabel: t("loan.erase_confirm"),
      cancelLabel: t("map.cancel"),
      danger: true,
    });
    if (confirmed) runAction(async () => () => endLoan(loan));
  };

  const retry = borrowed ? give : receive;
  const me = firstName;

  const body = () => {
    switch (view.step) {
      case "loan":
        return (
          <>
            <PlaceCard
              icon={location.icon}
              plan={
                <LoanPlan
                  outline={location.outline}
                  zones={zonesByLocation[location.id] ?? []}
                  height={110}
                />
              }
              title={place}
              subtitle={t(borrowed ? "loan.lent_by" : "loan.lent_to", { name: person })}
            />
            <Card>
              <InfoRow
                key="since"
                label={t("loan.since")}
                value={formatLongIso(localDay(loan.since), i18n.language)}
              />
              {!borrowed && (
                <InfoRow
                  key="sent"
                  label={t("loan.sent")}
                  value={[
                    t("nav.zone_count", { count: loan.zones }),
                    t("map.objects_count", { count: loan.items }),
                  ].join(", ")}
                />
              )}
              {!borrowed && (
                <InfoRow
                  key="notes"
                  label={t("loan.field_notes")}
                  value={t(loan.notes ? "loan.notes_sent" : "loan.notes_not_sent")}
                />
              )}
              {borrowed && changed !== null && (
                <InfoRow key="changes" label={t("loan.changes")} value={String(changed)} />
              )}
            </Card>
            {borrowed ? (
              <>
                <Muted style={styles.text}>{t("loan.borrower_text")}</Muted>
                <BigButton label={t("loan.give_back", { name: person })} onPress={give} />
                <BigButton label={t("loan.erase")} tone="plainDanger" onPress={eraseWithoutReturning} />
              </>
            ) : loan.returned ? (
              <>
                <BigButton
                  label={`${t("loan.review_start")} (${loan.toReview})`}
                  onPress={review}
                />
                <BigButton label={t("loan.take_back_again")} tone="plain" onPress={receive} />
              </>
            ) : (
              <>
                <Muted style={styles.text}>{t("loan.owner_text")}</Muted>
                <BigButton label={t("loan.take_back")} onPress={receive} />
                <BigButton
                  label={t("loan.end_without")}
                  tone="plainDanger"
                  onPress={endWithoutReceiving}
                />
              </>
            )}
          </>
        );
      case "near":
        return (
          <>
            <Rings />
            <Guide>{t(borrowed ? "loan.give_back_text" : "loan.take_back_text", { me })}</Guide>
            <Guide muted>{t(borrowed ? "loan.searching" : "loan.waiting")}</Guide>
          </>
        );
      case "moving":
        return (
          <>
            <Rings />
            {borrowed && <ProgressBar value={view.progress} />}
            <Guide>{t("loan.keep_close")}</Guide>
          </>
        );
      case "done":
        return borrowed ? (
          <Outcome title={t("loan.returned_title")}>
            <Guide muted>{t("loan.returned_text", { name: person, place })}</Guide>
          </Outcome>
        ) : (
          <Outcome title={t("loan.back_title", { place })}>
            <Guide muted>
              {view.changes === 0
                ? t("loan.back_none")
                : t("loan.back_count", { count: view.changes })}
            </Guide>
          </Outcome>
        );
      case "error":
        return (
          <LoanFailure
            reason={view.error}
            person={person}
            note={borrowed ? t("loan.err_kept", { place }) : undefined}
            onRetry={retry}
          />
        );
    }
  };

  const toReview = !borrowed && view.changes > 0;

  return (
    <AppSheet
      ref={sheet}
      open={open}
      onClose={close}
      title={
        view.step === "done" || view.step === "error"
          ? ""
          : view.step === "loan"
            ? t(borrowed ? "loan.loan_title_borrowed" : "loan.loan_title")
            : t(borrowed ? "loan.give_back" : "loan.take_back", { name: person })
      }
      leave={view.step === "done" && toReview ? "later" : "close"}
      page={
        view.step === "near"
          ? {
              key: "near",
              backLabel: t("loan.back"),
              onBack: () => {
                exchange.end();
                show(START);
              },
            }
          : null
      }
      primary={
        view.step !== "done"
          ? undefined
          : toReview
            ? { label: t("loan.review_start"), onPress: review }
            : { label: t("loan.finish"), onPress: () => void sheet.current?.close() }
      }
    >
      {body()}
    </AppSheet>
  );
}

// "2026-12-18 22:30:00", in UTC, as the day it was here.
function localDay(timestamp: string): string {
  return toIsoDate(new Date(`${timestamp.replace(" ", "T")}Z`));
}

const styles = { text: { paddingHorizontal: 12, textAlign: "center" } } as const;
