import type { Loan } from "../../db/loans";

// lent / borrowed: locations still on the other phone, or from it.
// toReview: changes that came back and wait for an answer.
export function loanCounts(loans: Loan[]): { lent: number; borrowed: number; toReview: number } {
  return {
    lent: loans.filter((l) => l.role === "lent" && !l.returned).length,
    borrowed: loans.filter((l) => l.role === "borrowed").length,
    toReview: loans.reduce((sum, l) => sum + (l.returned ? l.toReview : 0), 0),
  };
}
