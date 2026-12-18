import { Platform } from "react-native";
import { BACKUP_PROTECTED_KEY } from "../db/repository";
import { getPreference, setPreference } from "../db/preferences";
import type { BackupKey } from "./backupCrypto";

// Whether this phone protects its backups, and the key it does it with. The key
// is in the phone's own safe (Keychain, Keystore), never in the database: it
// would end up in the backups. Browsers have no such safe, so there a protected
// backup can be opened but not made.
export const BACKUP_PROTECTION_SUPPORTED = Platform.OS !== "web";

const STORE_KEY = "backupKey";

export type BackupProtection =
  | { state: "off" }
  | { state: "on"; key: BackupKey }
  // Turned on, but the key is gone: the app's data was moved to another phone
  // without it. Backups must not go out unprotected without a word.
  | { state: "lost" };

// Loaded when needed: the home screen leads here, and an app built before this
// module was added would fail to open.
const loadStore = () => import("expo-secure-store");

async function readKey(): Promise<BackupKey | null> {
  try {
    const stored = await (await loadStore()).getItemAsync(STORE_KEY);
    return stored ? (JSON.parse(stored) as BackupKey) : null;
  } catch (e) {
    console.warn("Reading the backup key failed", e);
    return null;
  }
}

export async function getBackupProtection(): Promise<BackupProtection> {
  if (!BACKUP_PROTECTION_SUPPORTED) return { state: "off" };
  const stored = await getPreference(BACKUP_PROTECTED_KEY);
  // Turned off on purpose. Without any answer stored the key decides: an iPhone
  // keeps it when the app is removed and installed again.
  if (stored === "off") return { state: "off" };
  const key = await readKey();
  if (key) return { state: "on", key };
  return { state: stored === "on" ? "lost" : "off" };
}

export async function turnOnBackupProtection(key: BackupKey): Promise<void> {
  await (await loadStore()).setItemAsync(STORE_KEY, JSON.stringify(key));
  await setPreference(BACKUP_PROTECTED_KEY, "on");
}

export async function turnOffBackupProtection(): Promise<void> {
  await setPreference(BACKUP_PROTECTED_KEY, "off");
  await (await loadStore()).deleteItemAsync(STORE_KEY);
}
