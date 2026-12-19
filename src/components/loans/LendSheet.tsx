import React, { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import type { Location } from "../../db/database";
import { buildLoan, saveLentLoan } from "../../db/loans";
import { useDraft } from "../../hooks/useDraft";
import { createLoanId } from "../../loan/crypto";
import { LoanError, LoanErrorReason, loanErrorReason } from "../../loan/link";
import { createQrSecret, knockUuid, qrText } from "../../loan/qr";
import { lend } from "../../loan/session";
import { connectTo, lookAround, prepare, randomBytes } from "../../loan/transport";
import { useAppStore } from "../../store/useAppStore";
import { triggerSuccessHaptic } from "../../utils/haptics";
import { AppSheet, AppSheetHandle } from "../sheets/base/AppSheet";
import { BigButton, Card, FieldRow, Muted, PickRow, SectionTitle, SwitchRow } from "../sheets/base/SheetUI";
import { QrCode } from "./QrCode";
import { ActionRow, CodeBoxes, Guide, LoanFailure, LoanPlan, Outcome, ProgressBar, Rings } from "./LoanUI";
import { useExchange } from "./useExchange";

type Progress = {
  step: "choose" | "search" | "connecting" | "code" | "sending" | "done" | "error";
  found: { id: string; name: string }[];
  person: string;
  code: string;
  progress: number;
  error: LoanErrorReason;
  // It may have arrived all the same: the answer is what got lost.
  unsure: boolean;
};

const START: Progress = {
  step: "choose",
  found: [],
  person: "",
  code: "",
  progress: 0,
  error: "failed",
  unsure: false,
};

type Props = {
  open: boolean;
  location: Location | null;
  onClose: () => void;
};

// Lends a location to the phone next to this one.
export function LendSheet({ open, location, onClose }: Props) {
  const { t } = useTranslation();
  const sheet = useRef<AppSheetHandle>(null);
  const zones = useAppStore((s) => (location && s.zonesByLocation[location.id]) || NO_ZONES);
  const firstName = useAppStore((s) => s.firstName);
  const setFirstName = useAppStore((s) => s.setFirstName);
  const refreshAfterLoan = useAppStore((s) => s.refreshAfterLoan);
  const exchange = useExchange();

  const { draft, patch } = useDraft(open, () => ({
    // The same for every attempt: sent twice, it replaces itself over there.
    loanId: createLoanId(randomBytes),
    // Also the same: the phone that read it is found again without a new scan.
    secret: createQrSecret(randomBytes),
    zoneIds: zones.map((z) => z.id),
    notes: false,
    name: firstName,
  }));
  const { draft: view, patch: show } = useDraft<Progress>(open, () => START);
  const stopSearch = useRef<(() => Promise<void>) | null>(null);
  const answerCode = useRef<((same: boolean) => void) | null>(null);

  useEffect(() => {
    if (!open) exchange.end();
  }, [open, exchange]);

  const place = location?.name ?? "";
  const name = draft.name.trim();
  const picked = new Set(draft.zoneIds);
  const canContinue = picked.size > 0 && name.length > 0;

  const search = async () => {
    const run = exchange.begin();
    const found = new Map<string, string>();
    const fail = (e: unknown) => {
      if (!run.alive()) return;
      exchange.end();
      console.warn("Looking for a phone failed", e);
      show({ step: "error", error: loanErrorReason(e), unsure: false });
    };
    show({ step: "search", found: [] });
    try {
      await prepare();
      if (!run.alive()) return;
      const stop = lookAround(
        (id, waiting, knocked) => {
          if (!run.alive() || waiting.mode !== "borrow") return;
          if (knocked) {
            void send(id, waiting.name, draft.secret);
            return;
          }
          found.set(id, waiting.name);
          show({ found: [...found].map(([key, value]) => ({ id: key, name: value })) });
        },
        fail,
        knockUuid(draft.secret)
      );
      stopSearch.current = stop;
      run.onEnd(() => void stop());
    } catch (e) {
      fail(e);
    }
  };

  const start = () => {
    if (name !== firstName) setFirstName(name).catch((e) => console.warn("Saving the name failed", e));
    search();
  };

  // `scanned`: the other phone has read the QR code, no digits to compare.
  const send = async (id: string, person: string, scanned: Uint8Array | null) => {
    if (!location) return;
    const run = exchange.begin();
    let sending = false;
    show({ step: "connecting", person, progress: 0 });
    try {
      // Connecting while still scanning fails on many phones.
      await stopSearch.current?.();
      const draftLoan = await buildLoan(draft.loanId, location.id, draft.zoneIds, draft.notes, name);
      if (!run.alive()) return;
      const link = await connectTo(id);
      run.onEnd(() => link.close());
      if (!run.alive()) return;
      if (scanned) show({ step: "sending" });
      const { payload } = draftLoan;
      const key = await lend(link, randomBytes, {
        offer: {
          from: name,
          location: location.name,
          icon: location.icon,
          zones: payload.zones.length,
          items: payload.items.length,
        },
        payload,
        scanned,
        confirmCode: (code) =>
          new Promise<boolean>((resolve) => {
            answerCode.current = resolve;
            if (run.alive()) show({ step: "code", code });
          }),
        onSending: (progress) => {
          sending = true;
          if (run.alive()) show({ progress });
        },
      });
      // It is over there now: that has to be known here, sheet open or not.
      await saveLentLoan(location.id, person, key, draftLoan);
      await refreshAfterLoan();
      if (!run.alive()) return;
      triggerSuccessHaptic();
      show({ step: "done" });
      exchange.end();
    } catch (e) {
      if (!run.alive()) return;
      exchange.end();
      console.warn("Lending failed", e);
      const known = e instanceof LoanError && (e.reason === "refused" || e.reason === "mismatch");
      show({ step: "error", error: loanErrorReason(e), unsure: sending && !known });
    }
  };

  const answer = (same: boolean) => {
    answerCode.current?.(same);
    answerCode.current = null;
    if (same) show({ step: "sending" });
  };

  const back = () => {
    exchange.end();
    show(START);
  };

  const body = () => {
    switch (view.step) {
      case "choose":
        return (
          <>
            {!!location && (
              <View style={styles.plan}>
                <LoanPlan outline={location.outline} zones={zones} shown={picked} height={150} />
              </View>
            )}
            <SectionTitle>{t("loan.zones_title")}</SectionTitle>
            <Card>
              {zones.map((zone) => (
                <PickRow
                  key={zone.id}
                  checkbox
                  label={zone.name}
                  dot={zone.color}
                  selected={picked.has(zone.id)}
                  onPress={() =>
                    patch({
                      zoneIds: picked.has(zone.id)
                        ? draft.zoneIds.filter((id) => id !== zone.id)
                        : [...draft.zoneIds, zone.id],
                    })
                  }
                />
              ))}
            </Card>
            <Muted style={styles.hint}>
              {t(picked.size === 0 ? "loan.pick_zone" : "loan.zone_hint")}
            </Muted>
            <Card>
              <SwitchRow
                key="notes"
                label={t("loan.send_notes")}
                value={draft.notes}
                onChange={(notes) => patch({ notes })}
              />
              <FieldRow
                key="name"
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
          </>
        );
      case "search":
        return (
          <>
            <QrCode text={qrText(draft.secret)} />
            <Guide>{t("loan.show_code")}</Guide>
            <Guide muted>{t("loan.show_code_where")}</Guide>
            <SectionTitle>{t("loan.or_name")}</SectionTitle>
            {view.found.length > 0 ? (
              <Card>
                {view.found.map((phone) => (
                  <ActionRow
                    key={phone.id}
                    icon="cellphone"
                    title={phone.name}
                    onPress={() => send(phone.id, phone.name, null)}
                  />
                ))}
              </Card>
            ) : (
              <Guide muted>{t("loan.searching")}</Guide>
            )}
          </>
        );
      case "connecting":
        return (
          <>
            <Rings />
            <Guide muted>{t("loan.connecting")}</Guide>
          </>
        );
      case "code":
        return (
          <>
            <Guide>{t("loan.code_text")}</Guide>
            <CodeBoxes code={view.code} />
            <BigButton label={t("loan.code_same")} onPress={() => answer(true)} />
            <BigButton label={t("loan.code_other")} tone="plainDanger" onPress={() => answer(false)} />
          </>
        );
      case "sending":
        return (
          <>
            <Rings />
            <ProgressBar value={view.progress} />
            <Guide>
              {view.progress > 0
                ? t("loan.keep_close")
                : t("loan.waiting_accept", { name: view.person })}
            </Guide>
          </>
        );
      case "done":
        return (
          <Outcome title={t("loan.lent_done", { place, name: view.person })}>
            <Guide muted>{t("loan.lent_done_text", { place })}</Guide>
          </Outcome>
        );
      case "error":
        return (
          <LoanFailure
            reason={view.error}
            person={view.person}
            note={view.unsure ? t("loan.err_unsure", { place }) : undefined}
            onRetry={search}
          />
        );
    }
  };

  const title = {
    choose: t("loan.lend_title", { place }),
    search: t("loan.who_title"),
    connecting: t("loan.who_title"),
    code: t("loan.code_title"),
    sending: t("loan.sending_title", { name: view.person }),
    done: "",
    error: "",
  }[view.step];

  return (
    <AppSheet
      ref={sheet}
      open={open}
      onClose={onClose}
      title={title}
      leave={view.step === "done" ? "close" : "cancel"}
      page={
        view.step === "search"
          ? { key: "search", backLabel: t("loan.back"), onBack: back }
          : null
      }
      primary={
        view.step === "choose"
          ? { label: t("loan.continue"), onPress: start, disabled: !canContinue }
          : view.step === "done"
            ? { label: t("loan.finish"), onPress: () => void sheet.current?.close() }
            : undefined
      }
    >
      {body()}
    </AppSheet>
  );
}

const NO_ZONES: never[] = [];
const NAME_LABEL_WIDTH = 116;

const styles = StyleSheet.create({
  plan: { alignItems: "center", paddingVertical: 4 },
  hint: { fontSize: 14, lineHeight: 19, paddingHorizontal: 16, marginTop: -4 },
});
