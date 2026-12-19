import { strFromU8, strToU8 } from "fflate";
import {
  commitTo,
  createKeyPair,
  KEY_LENGTH,
  lendKeys,
  LendKeys,
  NONCE_LENGTH,
  RandomBytes,
  returnKeys,
  sameBytes,
  SealedStream,
} from "./crypto";
import { LoanError, LoanLink } from "./link";
import { LoanPayload, packPayload, unpackPayload } from "./payload";

// The conversation between the two phones, over any LoanLink.
//
// Lending:                             Returning:
//   lender   → hello (commitment)        borrower → hello (nonce)
//   borrower → its key                   owner    → its nonce
//   lender   → its key                   borrower → the location  [sealed]
//   (both show the code, unless the      owner    → saved         [sealed]
//    borrower read the lender's QR code)
//   lender   → the offer      [sealed]
//   borrower → yes or no      [sealed]
//   lender   → the location   [sealed]
//   borrower → saved          [sealed]

const PROTOCOL = 1;
const HELLO_LEND = 1;
const HELLO_RETURN = 2;
// Like HELLO_LEND, with the secret of the QR code in the keys.
const HELLO_SCANNED = 3;

// A phone answers by itself within this; a person gets much longer.
const PHONE_MS = 15000;
const PERSON_MS = 5 * 60 * 1000;
// Saving a large location on a slow phone.
const SAVE_MS = 60000;

type Kind = "offer" | "accept" | "refuse" | "mismatch" | "payload" | "saved" | "failed";
const KINDS: Kind[] = ["offer", "accept", "refuse", "mismatch", "payload", "saved", "failed"];

function seal(stream: SealedStream, kind: Kind, body: Uint8Array = new Uint8Array()): Uint8Array {
  const plain = new Uint8Array(body.length + 1);
  plain[0] = KINDS.indexOf(kind);
  plain.set(body, 1);
  return stream.seal(plain);
}

function open(stream: SealedStream, message: Uint8Array): { kind: Kind; body: Uint8Array } {
  let plain: Uint8Array;
  try {
    plain = stream.open(message);
  } catch {
    throw new LoanError("failed", "Message could not be decrypted");
  }
  return { kind: KINDS[plain[0]], body: plain.slice(1) };
}

// Opens a message that can only be one kind, or a reason to stop.
function expectKind(stream: SealedStream, message: Uint8Array, wanted: Kind): Uint8Array {
  const { kind, body } = open(stream, message);
  if (kind === wanted) return body;
  if (kind === "refuse") throw new LoanError("refused");
  if (kind === "mismatch") throw new LoanError("mismatch");
  throw new LoanError("failed", `Expected ${wanted}, got ${kind}`);
}

function bytes(...parts: (number | Uint8Array)[]): Uint8Array {
  const arrays = parts.map((p) => (typeof p === "number" ? new Uint8Array([p]) : p));
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of arrays) {
    out.set(a, at);
    at += a.length;
  }
  return out;
}

export type LoanOffer = {
  from: string;
  location: string;
  icon: string;
  zones: number;
  items: number;
};

function parseOffer(body: Uint8Array): LoanOffer {
  const raw = JSON.parse(strFromU8(body)) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : "");
  const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return {
    from: text(raw.from),
    location: text(raw.location),
    icon: text(raw.icon),
    zones: count(raw.zones),
    items: count(raw.items),
  };
}

export type LendSteps = {
  offer: LoanOffer;
  // Built once the other person has agreed. Resolves to what to send.
  payload: LoanPayload;
  // The secret of the QR code the borrower read. Null: the codes are compared.
  scanned: Uint8Array | null;
  // Shows the code; resolves to whether it is the same on the other phone.
  confirmCode: (code: string) => Promise<boolean>;
  onSending: (progress: number) => void;
};

// Resolves to the key of the loan once the other phone has saved everything.
export async function lend(link: LoanLink, random: RandomBytes, steps: LendSteps): Promise<string> {
  const own = createKeyPair(random);
  const { scanned } = steps;
  await link.send(
    bytes(PROTOCOL, scanned ? HELLO_SCANNED : HELLO_LEND, commitTo(own.public, own.nonce))
  );
  const answer = await link.receive(PHONE_MS);
  if (answer.length !== KEY_LENGTH + NONCE_LENGTH) throw new LoanError("failed", "Bad key");
  const borrower = { public: answer.slice(0, KEY_LENGTH), nonce: answer.slice(KEY_LENGTH) };
  await link.send(bytes(own.public, own.nonce));
  const keys = lendKeys(own, own, borrower, scanned);
  await link.send(seal(keys.fromLender, "offer", strToU8(JSON.stringify(steps.offer))));

  // Both people look at their phones at once: either may answer first, and
  // the other one's no must not wait for this one's yes.
  const accepted = link.receive(PERSON_MS).then((m) => expectKind(keys.fromBorrower, m, "accept"));
  accepted.catch(() => {});
  if (!scanned) {
    const same = await Promise.race([
      steps.confirmCode(keys.code),
      accepted.then(() => new Promise<never>(() => {})),
    ]);
    if (!same) {
      await link.send(seal(keys.fromLender, "mismatch")).catch(() => {});
      throw new LoanError("mismatch");
    }
  }
  await accepted;

  const packed = packPayload(steps.payload);
  const message = seal(keys.fromLender, "payload", packed);
  await link.send(message, (done) => steps.onSending(done / message.length));
  expectKind(keys.fromBorrower, await link.receive(SAVE_MS), "saved");
  return keys.loanKey;
}

export type BorrowSteps = {
  // The secret of the QR code, once read. Null before that.
  scanned: Uint8Array | null;
  // Shows what is offered, with the code to compare unless the QR code was
  // used; resolves to the person's answer.
  confirmOffer: (code: string | null, offer: LoanOffer) => Promise<boolean>;
  onReceiving: () => void;
  // Saves the location. Only then does the lender hear it has arrived.
  save: (payload: LoanPayload, loanKey: string) => Promise<void>;
};

export async function borrow(
  link: LoanLink,
  random: RandomBytes,
  steps: BorrowSteps
): Promise<LoanPayload> {
  const hello = await link.receive(PHONE_MS);
  if (hello[0] !== PROTOCOL) throw new LoanError("version");
  if ((hello[1] !== HELLO_LEND && hello[1] !== HELLO_SCANNED) || hello.length !== 34) {
    throw new LoanError("failed", "Bad hello");
  }
  // Picked by name, even after reading a code: then the digits are compared.
  const scanned = hello[1] === HELLO_SCANNED ? steps.scanned : null;
  if (hello[1] === HELLO_SCANNED && !scanned) throw new LoanError("failed", "No code was read");
  const own = createKeyPair(random);
  await link.send(bytes(own.public, own.nonce));
  const reveal = await link.receive(PHONE_MS);
  if (reveal.length !== KEY_LENGTH + NONCE_LENGTH) throw new LoanError("failed", "Bad key");
  const lender = { public: reveal.slice(0, KEY_LENGTH), nonce: reveal.slice(KEY_LENGTH) };
  if (!sameBytes(commitTo(lender.public, lender.nonce), hello.slice(2))) {
    throw new LoanError("failed", "The key is not the one announced");
  }
  const keys: LendKeys = lendKeys(own, lender, own, scanned);
  const offer = parseOffer(expectKind(keys.fromLender, await link.receive(PHONE_MS), "offer"));

  const incoming = link.receive(PERSON_MS).then((m) => expectKind(keys.fromLender, m, "payload"));
  incoming.catch(() => {});
  const yes = await Promise.race([
    steps.confirmOffer(scanned ? null : keys.code, offer),
    // Only ever ends this wait by failing: the lender left, or said no.
    incoming.then(() => new Promise<never>(() => {})),
  ]);
  if (!yes) {
    await link.send(seal(keys.fromBorrower, "refuse")).catch(() => {});
    throw new LoanError("refused");
  }
  await link.send(seal(keys.fromBorrower, "accept"));
  steps.onReceiving();
  const payload = unpackPayload(await incoming);
  try {
    await steps.save(payload, keys.loanKey);
  } catch (e) {
    await link.send(seal(keys.fromBorrower, "failed")).catch(() => {});
    throw e;
  }
  await link.send(seal(keys.fromBorrower, "saved"));
  return payload;
}

// Resolves once the owner's phone has saved the location: only then may the
// borrower's copy be erased.
export async function giveBack(
  link: LoanLink,
  random: RandomBytes,
  loanKey: string,
  payload: LoanPayload,
  onSending: (progress: number) => void
): Promise<void> {
  const nonce = random(NONCE_LENGTH);
  await link.send(bytes(PROTOCOL, HELLO_RETURN, nonce));
  const ownerNonce = await link.receive(PHONE_MS);
  if (ownerNonce.length !== NONCE_LENGTH) throw new LoanError("failed", "Bad nonce");
  const keys = returnKeys(loanKey, ownerNonce, nonce);
  const message = seal(keys.fromBorrower, "payload", packPayload(payload));
  await link.send(message, (done) => onSending(done / message.length));
  expectKind(keys.fromOwner, await link.receive(SAVE_MS), "saved");
}

export async function takeBack(
  link: LoanLink,
  random: RandomBytes,
  loanId: string,
  loanKey: string,
  onReceiving: () => void,
  save: (payload: LoanPayload) => Promise<void>
): Promise<void> {
  const hello = await link.receive(PHONE_MS);
  if (hello[0] !== PROTOCOL) throw new LoanError("version");
  if (hello[1] !== HELLO_RETURN || hello.length !== 2 + NONCE_LENGTH) {
    throw new LoanError("failed", "Bad hello");
  }
  const nonce = random(NONCE_LENGTH);
  await link.send(nonce);
  onReceiving();
  const keys = returnKeys(loanKey, nonce, hello.slice(2));
  const payload = unpackPayload(
    expectKind(keys.fromBorrower, await link.receive(PHONE_MS), "payload")
  );
  if (payload.loanId !== loanId) throw new LoanError("failed", "Another loan");
  try {
    await save(payload);
  } catch (e) {
    await link.send(seal(keys.fromOwner, "failed")).catch(() => {});
    throw e;
  }
  await link.send(seal(keys.fromOwner, "saved"));
}
