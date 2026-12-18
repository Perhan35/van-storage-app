import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { scryptAsync } from "@noble/hashes/scrypt.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";

// A backup protected by a password: scrypt turns the password into a key, and
// XChaCha20-Poly1305 encrypts the backup with it. The file stays JSON, so it is
// shared and picked like any other backup. No React Native in here.

const FORMAT = "my-inventory-protected-backup";
const VERSION = 1;

// How much work one try at a password takes: about 32 MB of memory, and a few
// seconds on a phone, where this runs without a JIT. Written in every file, so
// it can be raised later without losing the older ones.
const KDF_N = 2 ** 15;
// A file asking for more than this would freeze the phone or run it out of memory.
const MAX_KDF_N = 2 ** 18;
const KDF_R = 8;
const KDF_P = 1;

const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
const NONCE_LENGTH = 24;

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_HINT_LENGTH = 80;

// What a phone keeps instead of the password. Every backup it makes uses the
// same key, with a new nonce each time.
export type BackupKey = {
  key: string;
  salt: string;
  n: number;
  // Can be read by anyone who has the file. Empty when there is none.
  hint: string;
};

export type ProtectedBackup = {
  format: typeof FORMAT;
  version: number;
  n: number;
  salt: string;
  nonce: string;
  hint: string;
  data: string;
};

// The same accented letter can be typed as one character or as two, depending
// on the keyboard.
const normalize = (password: string) => password.normalize("NFKC");

export function passwordLength(password: string): number {
  return [...normalize(password)].length;
}

export function hintGivesPassword(hint: string, password: string): boolean {
  return (
    password.length > 0 &&
    normalize(hint).toLowerCase().includes(normalize(password).toLowerCase())
  );
}

// `isCancelled` is asked all along: the work stops, with an error, once it
// returns true.
async function deriveKey(
  password: string,
  salt: string,
  n: number,
  isCancelled?: () => boolean
): Promise<string> {
  const key = await scryptAsync(utf8ToBytes(normalize(password)), hexToBytes(salt), {
    N: n,
    r: KDF_R,
    p: KDF_P,
    dkLen: KEY_LENGTH,
    // Longer slices than the default: each pause lasts until the next frame.
    asyncTick: 40,
    onProgress: () => {
      if (isCancelled?.()) throw new Error("Cancelled");
    },
  });
  return bytesToHex(key);
}

export async function createBackupKey(
  password: string,
  hint: string,
  random: (length: number) => Uint8Array,
  isCancelled?: () => boolean
): Promise<BackupKey> {
  const salt = bytesToHex(random(SALT_LENGTH));
  return { key: await deriveKey(password, salt, KDF_N, isCancelled), salt, n: KDF_N, hint };
}

export async function keyFromPassword(
  backup: ProtectedBackup,
  password: string,
  isCancelled?: () => boolean
): Promise<BackupKey> {
  const { salt, n, hint } = backup;
  return { key: await deriveKey(password, salt, n, isCancelled), salt, n, hint };
}

// Covers what isn't encrypted, so a file whose hint was changed doesn't open.
function header(b: Omit<ProtectedBackup, "data">): Uint8Array {
  return utf8ToBytes(JSON.stringify([b.format, b.version, b.n, b.salt, b.nonce, b.hint]));
}

export function protectBackup(
  text: string,
  key: BackupKey,
  random: (length: number) => Uint8Array
): ProtectedBackup {
  const nonce = random(NONCE_LENGTH);
  const head = {
    format: FORMAT,
    version: VERSION,
    n: key.n,
    salt: key.salt,
    nonce: bytesToHex(nonce),
    hint: key.hint,
  } as const;
  const sealed = xchacha20poly1305(hexToBytes(key.key), nonce, header(head)).encrypt(
    deflateSync(strToU8(text))
  );
  return { ...head, data: bytesToHex(sealed) };
}

// null when the key is wrong or the file damaged: the two look the same.
export function openBackup(backup: ProtectedBackup, key: BackupKey): string | null {
  try {
    const sealed = xchacha20poly1305(
      hexToBytes(key.key),
      hexToBytes(backup.nonce),
      header(backup)
    ).decrypt(hexToBytes(backup.data));
    return strFromU8(inflateSync(sealed));
  } catch {
    return null;
  }
}

export function isProtectedBackup(raw: unknown): boolean {
  return (
    typeof raw === "object" && raw !== null && (raw as Record<string, unknown>).format === FORMAT
  );
}

// "newer" when only a later version of the app can open it.
export function readProtectedBackup(raw: unknown): ProtectedBackup | "newer" | "invalid" {
  const b = raw as Record<string, unknown>;
  if (typeof b.version === "number" && b.version > VERSION) return "newer";
  const isHex = (value: unknown, length: number) =>
    typeof value === "string" && value.length === length * 2 && /^[0-9a-f]+$/.test(value);
  const n = b.n;
  const valid =
    b.version === VERSION &&
    typeof n === "number" &&
    Number.isInteger(Math.log2(n)) &&
    n >= 2 &&
    n <= MAX_KDF_N &&
    isHex(b.salt, SALT_LENGTH) &&
    isHex(b.nonce, NONCE_LENGTH) &&
    typeof b.hint === "string" &&
    // Too long to check here: openBackup refuses what isn't valid.
    typeof b.data === "string";
  return valid ? (b as ProtectedBackup) : "invalid";
}
