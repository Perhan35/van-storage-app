import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import type { RandomBytes } from "./crypto";
import { LoanError } from "./link";

// The QR code the lender shows. It holds a secret and nothing else: whoever has
// it was looking at that screen. Both phones mix it into their keys, which
// replaces comparing the four digits, and the borrower's phone makes itself
// known with it (see knockUuid), which replaces picking a name. The location
// itself still goes over Bluetooth.

const QR_VERSION = 1;
const SECRET_LENGTH = 16;

export function createQrSecret(random: RandomBytes): Uint8Array {
  return random(SECRET_LENGTH);
}

// Capitals, digits and ":" only: QR codes store those in fewer, larger squares.
export function qrText(secret: Uint8Array): string {
  return `MYINV${QR_VERSION}:${bytesToHex(secret).toUpperCase()}`;
}

// Null for a QR code that isn't one of the app's.
export function readQr(text: string): Uint8Array | null {
  const match = /^MYINV(\d+):(.*)$/.exec(text);
  if (!match) return null;
  if (Number(match[1]) !== QR_VERSION) throw new LoanError("version");
  return new RegExp(`^[0-9A-F]{${SECRET_LENGTH * 2}}$`).test(match[2])
    ? hexToBytes(match[2].toLowerCase())
    : null;
}

// What the borrower's phone advertises once it has read the code. Everyone
// around can see it, and can't work the secret out from it.
export function knockUuid(secret: Uint8Array): string {
  const hex = bytesToHex(sha256(concatBytes(utf8ToBytes("my-inventory knock v1"), secret)));
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
}
