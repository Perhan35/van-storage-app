import { Platform } from "react-native";
import { getRandomBytes } from "expo-crypto";
import { strFromU8, strToU8 } from "fflate";
import * as BLE from "munim-bluetooth";
import { frame, Inbox, LoanError, LoanLink } from "./link";

// The only file that knows Bluetooth. Phones can't do it on the web: see
// transport.web.ts, which has the same exports.
//
// One phone waits: it is visible to the others, and answers. That is the one
// receiving: the borrower when lending, the owner when it comes back. The other
// one looks around, and connects.

export const LOANS_SUPPORTED: boolean = true;

export const randomBytes = (length: number): Uint8Array => getRandomBytes(length);

const SERVICE = "8d0f6a10-3c5e-4b7a-9d21-5a6e0c7b1f01";
// The waiting phone's answers. Never written to by the other phone: the library
// sends whatever is written to a characteristic that notifies straight back,
// which would land in the middle of the answers.
const ANSWERS = "8d0f6a11-3c5e-4b7a-9d21-5a6e0c7b1f01";
const DATA = "8d0f6a12-3c5e-4b7a-9d21-5a6e0c7b1f01";
// Who is waiting, for whom. Read without opening a conversation.
const INFO = "8d0f6a13-3c5e-4b7a-9d21-5a6e0c7b1f01";
// Written to once, to open a conversation.
const OPEN = "8d0f6a14-3c5e-4b7a-9d21-5a6e0c7b1f01";

// 2: conversations are opened on OPEN. Version 1 never worked between phones.
const INFO_VERSION = 2;
// Answers are a few dozen bytes: pieces this size go through whatever the two
// phones have negotiated.
const ANSWER_PIECE = 20;
// Between two reports of progress.
const DATA_BLOCK = 4096;
const STEP_MS = 10000;
const CONNECT_MS = 15000;
// Only to read who waits: that phone may be gone, and others wait their turn.
const PEEK_CONNECT_MS = 6000;
// Hanging up is reported within milliseconds. iOS says nothing when there was
// nothing to hang up.
const LEAVE_MS = 1500;
// Time left to Android to publish the services. See publishedServices.
const PUBLISH_MS = 1000;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new LoanError("disconnected", "No answer")), ms);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

// Asks for the permission, and for Bluetooth to be on. Throws a LoanError that
// says which one is missing.
export async function prepare(): Promise<void> {
  if (!(await BLE.requestBluetoothPermission(["scan", "connect", "advertise"]))) {
    throw new LoanError("permission");
  }
  if (await BLE.isBluetoothEnabled()) return;
  // Android offers to turn it on; iOS only says how it is.
  if (Platform.OS === "android" && (await BLE.requestEnable().catch(() => false))) {
    await wait(500);
    return;
  }
  throw new LoanError("bluetooth");
}

// borrow: ready to receive a location, under this name.
// return: ready to take back the loan with this tag.
export type Waiting = { mode: "borrow"; name: string } | { mode: "return"; tag: string };

function packInfo(waiting: Waiting): Uint8Array {
  return strToU8(
    JSON.stringify(
      waiting.mode === "borrow"
        ? { v: INFO_VERSION, n: waiting.name }
        : { v: INFO_VERSION, t: waiting.tag }
    )
  );
}

function unpackInfo(bytes: Uint8Array): Waiting | null {
  try {
    const raw = JSON.parse(strFromU8(bytes)) as Record<string, unknown>;
    if (raw.v !== INFO_VERSION) return null;
    if (typeof raw.n === "string") return { mode: "borrow", name: raw.n.slice(0, 60) };
    if (typeof raw.t === "string") return { mode: "return", tag: raw.t };
  } catch {
    // Something else that answers on the same service.
  }
  return null;
}

// --- The phone that waits ---

// Android publishes services in the background, and the library doesn't say when
// that is done. Asked to advertise before, it closes its server and opens
// another one. Android then keeps a trace of the closed one, under the same
// handles, and hands it every request: the phone is visible but never answers,
// until it is restarted: turning Bluetooth off and on is not enough. So nothing may touch the services while they
// are being published, not even the next call to waitVisibly.
let servicesSetAt = 0;
async function publishedServices(): Promise<void> {
  if (Platform.OS !== "android") return;
  // A clock set back must not make this wait forever.
  const left = Math.min(servicesSetAt + PUBLISH_MS - Date.now(), PUBLISH_MS);
  if (left > 0) await wait(left);
}

export type Waiter = {
  // Shows up under this id instead of the app's, for the one phone that knows
  // it (see loan/qr.ts). Null goes back to being visible to everyone.
  knock: (uuid: string | null) => void;
  stop: () => void;
};

// Visible until stopped. `onLink` is given each conversation another phone
// opens; a new one ends the one before.
export function waitVisibly(
  waiting: Waiting,
  onLink: (link: LoanLink) => void,
  onError: (e: LoanError) => void
): Waiter {
  let stopped = false;
  let published = false;
  let shownAs = SERVICE;
  let current: { central: string; inbox: Inbox } | null = null;
  const drop = () => {
    current?.inbox.fail(new LoanError("disconnected"));
    current = null;
  };

  const openLink = (central: string) => {
    drop();
    const inbox = new Inbox();
    current = { central, inbox };
    onLink({
      send: async (message) => {
        const bytes = frame(message);
        for (let i = 0; i < bytes.length; i += ANSWER_PIECE) {
          await BLE.updateCharacteristicValueBytes(
            SERVICE,
            ANSWERS,
            bytes.slice(i, i + ANSWER_PIECE),
            true
          );
        }
      },
      receive: (timeoutMs) => inbox.next(timeoutMs),
      close: () => {
        inbox.fail(new LoanError("disconnected"));
        if (current?.inbox === inbox) current = null;
      },
    });
  };

  const subscriptions = [
    BLE.addEventListener("peripheralWriteRequest", (e) => {
      if (same(e.characteristicUUID, OPEN)) openLink(e.centralId);
      else if (same(e.characteristicUUID, DATA) && current?.central === e.centralId) {
        current.inbox.push(BLE.hexToBytes(e.value));
      }
    }),
    BLE.addEventListener("peripheralUnsubscribed", (e) => {
      if (current?.central === e.centralId) drop();
    }),
    BLE.addEventListener("advertisingStartFailed", (e) =>
      onError(new LoanError("failed", e.message ?? e.error ?? "Advertising failed"))
    ),
  ];

  const start = async () => {
    await publishedServices();
    if (stopped) return;
    BLE.setServices([
      {
        uuid: SERVICE,
        characteristics: [
          {
            uuid: INFO,
            properties: ["read"],
            permissions: ["read"],
            value: BLE.bytesToHex(packInfo(waiting)),
          },
          { uuid: ANSWERS, properties: ["notify"], permissions: [] },
          { uuid: OPEN, properties: ["write"], permissions: ["write"] },
          { uuid: DATA, properties: ["write", "writeWithoutResponse"], permissions: ["write"] },
        ],
      },
    ]);
    servicesSetAt = Date.now();
    published = true;
    await advertise();
  };
  // Asked again, it replaces what was advertised and leaves the services alone.
  // Stopping first would not: iOS then removes them.
  const advertise = async () => {
    await publishedServices();
    if (stopped) return;
    // One id at a time: two don't fit. Never a localName: on Android it renames
    // the phone's Bluetooth itself.
    BLE.startAdvertising({ serviceUUIDs: [shownAs] });
  };
  const failed = (e: unknown) => {
    if (!stopped) onError(new LoanError("failed", String(e)));
  };
  start().catch(failed);

  return {
    knock: (uuid) => {
      const next = uuid ?? SERVICE;
      if (stopped || shownAs === next) return;
      shownAs = next;
      // Before that, start() picks it up by itself.
      if (published) advertise().catch(failed);
    },
    stop: () => {
      stopped = true;
      subscriptions.forEach((off) => off());
      drop();
      BLE.stopAdvertising();
    },
  };
}

// --- The phone that looks around ---

// The end of a connection is reported a moment later, on both systems, with
// nothing but the phone's id. Connected to again before that, the end of the old
// connection passes for the end of the new one.
const leaving = new Map<string, Promise<void>>();

function leave(id: string): Promise<void> {
  const gone = new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      off();
      resolve();
    };
    const timer = setTimeout(done, LEAVE_MS);
    const off = BLE.addEventListener("deviceDisconnected", (e) => {
      if (e.deviceId === id) done();
    });
  });
  leaving.set(id, gone);
  BLE.disconnect(id);
  return gone;
}

async function openDevice(id: string, timeoutMs: number): Promise<void> {
  await BLE.connect(id, { timeoutMs });
  if (Platform.OS === "android") {
    // Larger pieces, sent faster. It works without, only slower.
    await BLE.requestMTU(id, 517).catch(() => {});
    await BLE.requestConnectionPriority(id, "high").catch(() => {});
  }
  await within(BLE.discoverServices(id), STEP_MS);
}

async function readInfo(id: string): Promise<Waiting | null> {
  await leaving.get(id);
  try {
    await openDevice(id, PEEK_CONNECT_MS);
    const bytes = await within(BLE.readCharacteristicBytes(id, SERVICE, INFO), STEP_MS);
    return unpackInfo(new Uint8Array(bytes));
  } finally {
    await leave(id);
  }
}

// Reports each phone that waits, once it has said who it is. Stop before
// connecting to one: the function it returns resolves when nothing is going on
// any more.
//
// `knock` is the id a phone takes once it has read this one's QR code. It is
// then reported with `knocked`, again if it had been already.
export function lookAround(
  onFound: (id: string, waiting: Waiting, knocked: boolean) => void,
  onError: (e: LoanError) => void,
  knock?: string
): () => Promise<void> {
  let stopped = false;
  const seen = new Set<string>();
  const known = new Map<string, Waiting>();
  // One phone at a time.
  let queue: Promise<void> = Promise.resolve();

  const ask = async (id: string, knocked: boolean, key: string) => {
    try {
      const waiting = known.get(id) ?? (await readInfo(id));
      if (waiting) known.set(id, waiting);
      if (waiting && !stopped) onFound(id, waiting, knocked);
    } catch (e) {
      console.warn("Reading a nearby phone failed", e);
      // Asked again if it still shows up, after the others: a phone changes
      // address each time it becomes visible, and the old one never answers.
      seen.delete(key);
    }
  };

  const subscriptions = [
    BLE.addDeviceFoundListener((device) => {
      const knocked = !!knock && !!device.serviceUUIDs?.some((uuid) => same(uuid, knock));
      const key = knocked ? `${device.id} knocked` : device.id;
      if (stopped || seen.has(key)) return;
      seen.add(key);
      queue = queue.then(() => (stopped ? undefined : ask(device.id, knocked, key)));
    }),
    BLE.addEventListener("scanFailed", (e) => onError(new LoanError("failed", e.message))),
  ];
  try {
    BLE.startScan({
      serviceUUIDs: knock ? [SERVICE, knock] : [SERVICE],
      allowDuplicates: true,
      scanMode: "lowLatency",
    });
  } catch (e) {
    onError(new LoanError("failed", String(e)));
  }

  return async () => {
    if (!stopped) {
      stopped = true;
      subscriptions.forEach((off) => off());
      BLE.stopScan();
    }
    await queue;
  };
}

export async function connectTo(id: string): Promise<LoanLink> {
  // Before listening: the end of the last connection is not the end of this one.
  await leaving.get(id);
  const inbox = new Inbox();
  const subscriptions = [
    BLE.addCharacteristicNotificationListener((list) => {
      for (const n of list) {
        if (n.deviceId === id && same(n.characteristicUUID, ANSWERS)) {
          inbox.push(new Uint8Array(n.value));
        }
      }
    }),
    BLE.addEventListener("deviceDisconnected", (e) => {
      if (e.deviceId === id) inbox.fail(new LoanError("disconnected"));
    }),
  ];
  const close = () => {
    subscriptions.forEach((off) => off());
    inbox.fail(new LoanError("disconnected"));
    void leave(id);
  };
  try {
    await openDevice(id, CONNECT_MS);
    await within(BLE.subscribeToCharacteristic(id, SERVICE, ANSWERS), STEP_MS);
    await within(
      BLE.writeCharacteristicBytes(id, SERVICE, OPEN, new Uint8Array([1]), "write"),
      STEP_MS
    );
  } catch (e) {
    close();
    throw new LoanError("disconnected", String(e));
  }
  return {
    send: async (message, onProgress) => {
      const bytes = frame(message);
      try {
        for (let i = 0; i < bytes.length; i += DATA_BLOCK) {
          const block = bytes.slice(i, i + DATA_BLOCK);
          await within(BLE.writeCharacteristicChunks(id, SERVICE, DATA, block), STEP_MS * 2);
          onProgress?.(Math.min(i + DATA_BLOCK, message.length));
        }
      } catch (e) {
        throw new LoanError("disconnected", String(e));
      }
    },
    receive: (timeoutMs) => inbox.next(timeoutMs),
    close,
  };
}
