import React from "react";
import { useAppStore } from "../../store/useAppStore";
import { LendSheet } from "./LendSheet";
import { LoanReviewSheet } from "./LoanReviewSheet";
import { LoanSheet } from "./LoanSheet";
import { closeLoanSheet, useLoanSheets } from "./loanSheetStore";
import { ReceiveSheet } from "./ReceiveSheet";

// Every loan sheet, drawn once. See loanSheetStore.ts for opening them.
export function LoanSheets() {
  const sheet = useLoanSheets((s) => s.sheet);
  const lent = useAppStore((s) =>
    sheet?.kind === "lend" ? s.locations.find((l) => l.id === sheet.locationId) : undefined
  );
  return (
    <>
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
