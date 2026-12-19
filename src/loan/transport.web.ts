import type { LoanError, LoanLink } from "./link";

// Browsers can't be seen by other phones over Bluetooth: no lending there.

export const LOANS_SUPPORTED: boolean = false;

export const randomBytes = (length: number): Uint8Array =>
  globalThis.crypto.getRandomValues(new Uint8Array(length));

export type Waiting = { mode: "borrow"; name: string } | { mode: "return"; tag: string };

export async function prepare(): Promise<void> {
  throw new Error("Not available on the web");
}

export type Waiter = { knock: (uuid: string | null) => void; stop: () => void };

export function waitVisibly(
  _waiting: Waiting,
  _onLink: (link: LoanLink) => void,
  _onError: (e: LoanError) => void
): Waiter {
  return { knock: () => {}, stop: () => {} };
}

export function lookAround(
  _onFound: (id: string, waiting: Waiting, knocked: boolean) => void,
  _onError: (e: LoanError) => void,
  _knock?: string
): () => Promise<void> {
  return async () => {};
}

export async function connectTo(_id: string): Promise<LoanLink> {
  throw new Error("Not available on the web");
}
