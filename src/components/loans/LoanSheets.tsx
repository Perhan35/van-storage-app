import React from "react";
import { useAppStore } from "../../store/useAppStore";
import { LendSheet } from "./LendSheet";
import { LoanReviewSheet } from "./LoanReviewSheet";
import { LoanSheet } from "./LoanSheet";
import { LoansSheet } from "./LoansSheet";
import { closeLoanSheet, useLoanSheets } from "./loanSheetStore";
import { ReceiveSheet } from "./ReceiveSheet";

// Every loan sheet, drawn once on each screen that opens them. Only the screen
// in front (`active`) shows any. See loanSheetStore.ts for opening them.
export function LoanSheets({ active }: { active: boolean }) {
  const asked = useLoanSheets((s) => s.sheet);
  const sheet = active ? asked : null;
  const lent = useAppStore((s) =>
    sheet?.kind === "lend" ? s.locations.find((l) => l.id === sheet.locationId) : undefined
  );
  return (
    <>
      <LoansSheet
        open={sheet?.kind === "loans"}
        pick={sheet?.kind === "loans" && !!sheet.pick}
        onClose={() => closeLoanSheet("loans")}
      />
      <LendSheet
        open={sheet?.kind === "lend"}
        location={lent ?? null}
        onClose={() => closeLoanSheet("lend")}
      />
      <ReceiveSheet open={sheet?.kind === "receive"} onClose={() => closeLoanSheet("receive")} />
      <LoanSheet
        open={sheet?.kind === "loan"}
        loanId={sheet?.kind === "loan" ? sheet.loanId : null}
        onClose={() => closeLoanSheet("loan")}
      />
      <LoanReviewSheet
        open={sheet?.kind === "review"}
        loanId={sheet?.kind === "review" ? sheet.loanId : null}
        onClose={() => closeLoanSheet("review")}
      />
    </>
  );
}
