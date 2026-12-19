import { create } from "zustand";

// Which of the loan sheets is open. They are reached from several places, and
// one often leads to another: <LoanSheets/> draws them all, once.

export type LoanSheet =
  // pick: straight to choosing the location to lend.
  | { kind: "loans"; pick?: boolean }
  | { kind: "lend"; locationId: string }
  | { kind: "receive" }
  | { kind: "loan"; loanId: string }
  | { kind: "review"; loanId: string };

export const useLoanSheets = create<{ sheet: LoanSheet | null }>(() => ({ sheet: null }));

export function openLoanSheet(sheet: LoanSheet): void {
  useLoanSheets.setState({ sheet });
}

// For a sheet that has left the screen. Says which one, in case another has
// been asked for since.
export function closeLoanSheet(kind: LoanSheet["kind"]): void {
  if (useLoanSheets.getState().sheet?.kind === kind) useLoanSheets.setState({ sheet: null });
}
