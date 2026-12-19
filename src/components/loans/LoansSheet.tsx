import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "react-native-paper";
import { useTranslation } from "react-i18next";
import type { Location } from "../../db/database";
import type { Loan } from "../../db/loans";
import { ownLocations, useAppStore } from "../../store/useAppStore";
import { useAppTheme } from "../../theme/useAppTheme";
import { AppSheet, AppSheetHandle } from "../sheets/base/AppSheet";
import { Card, Muted, SectionTitle } from "../sheets/base/SheetUI";
import { useSheetAction } from "../sheets/base/useSheetAction";
import { LoanSheet, openLoanSheet } from "./loanSheetStore";
import { ActionRow, BORROWED_ICON, LENT_ICON, LoanPlan, TO_REVIEW_ICON, LoanPill } from "./LoanUI";

type Props = {
  open: boolean;
  // Goes straight to choosing the location to lend.
  pick: boolean;
  onClose: () => void;
};

// Everything about loans in one place: starting one, from either side, and
// those under way.
export function LoansSheet({ open, pick, onClose }: Props) {
  const { t } = useTranslation();
  const sheet = useRef<AppSheetHandle>(null);
  const run = useSheetAction(sheet);
  const locations = useAppStore((s) => s.locations);
  const loans = useAppStore((s) => s.loans);
  const zonesByLocation = useAppStore((s) => s.zonesByLocation);
  const [picking, setPicking] = useState(pick);
  useEffect(() => {
    if (open) setPicking(pick);
  }, [open, pick]);

  // One sheet leaves before the next one comes.
  const go = (next: LoanSheet) => run(async () => () => openLoanSheet(next));
  const openLoan = (loan: Loan) =>
    go(loan.returned ? { kind: "review", loanId: loan.id } : { kind: "loan", loanId: loan.id });

  const zonesOf = (location: Location) => zonesByLocation[location.id] ?? [];
  const loanText = (loan: Loan) =>
    t(
      loan.returned ? "loan.returned_by" : loan.role === "borrowed" ? "loan.lent_by" : "loan.lent_to",
      { name: loan.person }
    );

  const loanRows = (shown: Loan[]) =>
    shown.flatMap((loan) => {
      const location = locations.find((l) => l.id === loan.locationId);
      return location
        ? [
            <PlaceRow
              key={loan.id}
              location={location}
              subtitle={loanText(loan)}
              toReview={loan.returned ? loan.toReview : 0}
              onPress={() => openLoan(loan)}
            />,
          ]
        : [];
    });
  const returned = loanRows(loans.filter((l) => l.returned));
  const current = loanRows(loans.filter((l) => !l.returned));

  const hub = () => (
    <>
      <Card>
        <ActionRow
          key="lend"
          icon={LENT_ICON}
          title={t("loan.lend_one")}
          hint={t("loan.lend_hint")}
          onPress={() => setPicking(true)}
        />
        <ActionRow
          key="receive"
          icon={BORROWED_ICON}
          title={t("loan.receive")}
          hint={t("loan.receive_hint")}
          onPress={() => go({ kind: "receive" })}
        />
      </Card>
      {returned.length > 0 && (
        <>
          <SectionTitle>{t("loan.returns")}</SectionTitle>
          <Card>{returned}</Card>
        </>
      )}
      {current.length > 0 && (
        <>
          <SectionTitle>{t("loan.current")}</SectionTitle>
          <Card>{current}</Card>
        </>
      )}
      {returned.length + current.length === 0 && (
        <Muted style={styles.note}>{t("loan.side_by_side")}</Muted>
      )}
    </>
  );

  const choices = () => (
    <Card>
      {ownLocations({ locations, loans }).map((location) => {
        const loan = loans.find((l) => l.locationId === location.id);
        const zones = zonesOf(location).length;
        return (
          <PlaceRow
            key={location.id}
            location={location}
            subtitle={
              loan ? loanText(loan) : zones > 0 ? t("nav.zone_count", { count: zones }) : t("loan.no_zone")
            }
            // Nothing to send without a zone. Lent already: opens that loan.
            disabled={!loan && zones === 0}
            onPress={() => (loan ? openLoan(loan) : go({ kind: "lend", locationId: location.id }))}
          />
        );
      })}
    </Card>
  );

  return (
    <AppSheet
      ref={sheet}
      open={open}
      onClose={onClose}
      title={t(picking ? "loan.pick_title" : "loan.settings_title")}
      leave={picking ? "cancel" : "close"}
      page={
        picking && !pick
          ? { key: "pick", backLabel: t("loan.back"), onBack: () => setPicking(false) }
          : null
      }
    >
      {picking ? choices() : hub()}
    </AppSheet>
  );
}

function PlaceRow({
  location,
  subtitle,
  toReview = 0,
  disabled = false,
  onPress,
}: {
  location: Location;
  subtitle: string;
  toReview?: number;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const zones = useAppStore((s) => s.zonesByLocation[location.id]) ?? NO_ZONES;
  const { outline } = location;
  // As large as fits in a square, whatever its shape.
  const height = Math.min(PLAN_SIZE, (PLAN_SIZE * outline.h) / outline.w);
  const review = toReview > 0 ? t("loan.to_review", { count: toReview }) : "";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[location.name, subtitle, review].filter(Boolean).join(", ")}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        disabled && styles.disabled,
        pressed && { backgroundColor: palette.sheetSoft },
      ]}
    >
      <View style={styles.plan}>
        <LoanPlan outline={outline} zones={zones} height={height} />
      </View>
      <View style={styles.texts}>
        <Text style={[styles.name, { color: palette.onSurface }]}>{location.name}</Text>
        <Text style={[styles.subtitle, { color: palette.sheetMuted }]}>{subtitle}</Text>
      </View>
      {!!review && <LoanPill urgent icon={TO_REVIEW_ICON} label={review} />}
      <Icon source="chevron-right" size={22} color={palette.sheetMuted} />
    </Pressable>
  );
}

const PLAN_SIZE = 56;
const NO_ZONES: never[] = [];

const styles = StyleSheet.create({
  note: { textAlign: "center", paddingHorizontal: 12 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 76,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  disabled: { opacity: 0.5 },
  plan: { width: PLAN_SIZE, alignItems: "center" },
  texts: { flex: 1 },
  name: { fontSize: 17, lineHeight: 23 },
  subtitle: { fontSize: 14, lineHeight: 19, marginTop: 2 },
});
