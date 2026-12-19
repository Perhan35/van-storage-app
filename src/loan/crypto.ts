import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";

// The secret two phones agree on to lend a location, and everything encrypted
// with it. Uses only known building blocks: X25519, HKDF, ChaCha20-Poly1305.
//
// A phone sitting in between could hand each side its own key. The four digits
// both people compare depend on both keys, and the lender commits to its key
// before seeing the other one, so that phone gets one blind guess in 10,000.
// With the QR code there is nothing to guess: its secret is part of the keys.

export type RandomBytes = (length: number) => Uint8Array;

export const KEY_LENGTH = 32;
export const NONCE_LENGTH = 16;

export type LoanKeyPair = { secret: Uint8Array; public: Uint8Array; nonce: Uint8Array };

export function createKeyPair(random: RandomBytes): LoanKeyPair {
  const secret = random(KEY_LENGTH);
  return { secret, public: x25519.getPublicKey(secret), nonce: random(NONCE_LENGTH) };
}

export function commitTo(publicKey: Uint8Array, nonce: Uint8Array): Uint8Array {
  return sha256(concatBytes(utf8ToBytes("my-inventory commit v1"), publicKey, nonce));
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// One direction of an encrypted exchange. Messages are numbered, so one that
// is lost, repeated or out of order fails to open.
export class SealedStream {
  private count = 0;
  constructor(private key: Uint8Array) {}

  private nextNonce(): Uint8Array {
    const nonce = new Uint8Array(12);
    new DataView(nonce.buffer).setUint32(8, this.count++);
    return nonce;
  }
  seal(plain: Uint8Array): Uint8Array {
    return chacha20poly1305(this.key, this.nextNonce()).encrypt(plain);
  }
  // Throws when the message was altered or isn't from the other phone.
  open(sealed: Uint8Array): Uint8Array {
    return chacha20poly1305(this.key, this.nextNonce()).decrypt(sealed);
  }
}

export type LendKeys = {
  // Shown on both screens, unless the QR code was read.
  code: string;
  fromLender: SealedStream;
  fromBorrower: SealedStream;
  // Kept on both phones until the return.
  loanKey: string;
};

export function lendKeys(
  own: LoanKeyPair,
  lender: { public: Uint8Array; nonce: Uint8Array },
  borrower: { public: Uint8Array; nonce: Uint8Array },
  // The secret of the QR code, when that is how the phones found each other.
  scanned: Uint8Array | null
): LendKeys {
  const other = sameBytes(own.public, lender.public) ? borrower.public : lender.public;
  // Throws on a key made to give a secret known in advance.
  const shared = x25519.getSharedSecret(own.secret, other);
  const salt = sha256(
    concatBytes(lender.public, lender.nonce, borrower.public, borrower.nonce)
  );
  const out = scanned
    ? hkdf(sha256, concatBytes(shared, scanned), salt, utf8ToBytes("my-inventory scan v1"), 104)
    : hkdf(sha256, shared, salt, utf8ToBytes("my-inventory lend v1"), 104);
  const digits = new DataView(out.buffer, out.byteOffset + 96, 8).getBigUint64(0) % 10000n;
  return {
    code: digits.toString().padStart(4, "0"),
    fromLender: new SealedStream(out.slice(0, 32)),
    fromBorrower: new SealedStream(out.slice(32, 64)),
    loanKey: bytesToHex(out.slice(64, 96)),
  };
}

// The return needs no code: only the two phones of the loan hold its key.
export function returnKeys(
  loanKey: string,
  ownerNonce: Uint8Array,
  borrowerNonce: Uint8Array
): { fromOwner: SealedStream; fromBorrower: SealedStream } {
  const out = hkdf(
    sha256,
    hexToBytes(loanKey),
    concatBytes(ownerNonce, borrowerNonce),
    utf8ToBytes("my-inventory return v1"),
    64
  );
  return {
    fromOwner: new SealedStream(out.slice(0, 32)),
    fromBorrower: new SealedStream(out.slice(32, 64)),
  };
}

export function createLoanId(random: RandomBytes): string {
  return bytesToHex(random(16));
}

// Lets the borrower's phone recognize the owner's without saying which loan
// it is to everyone around.
export function loanTag(loanId: string): string {
  return bytesToHex(sha256(utf8ToBytes(`my-inventory loan ${loanId}`))).slice(0, 16);
}
