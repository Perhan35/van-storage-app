// The two ends of a connection between two phones, whatever carries it.
// Bluetooth hands over small pieces: these are put back into whole messages.

export interface LoanLink {
  send(message: Uint8Array, onProgress?: (done: number) => void): Promise<void>;
  // Resolves with the next message. Rejects when the other phone is gone, or
  // when nothing at all arrives for `timeoutMs`.
  receive(timeoutMs: number): Promise<Uint8Array>;
  close(): void;
}

// disconnected: the other phone is out of reach, or stopped.
// refused: the other person said no. mismatch: the codes were different.
// bluetooth / permission: nothing can work until the user acts.
// version: the two apps can't understand each other.
export type LoanErrorReason =
  | "disconnected"
  | "refused"
  | "mismatch"
  | "bluetooth"
  | "permission"
  | "version"
  | "failed";

export class LoanError extends Error {
  constructor(
    public reason: LoanErrorReason,
    message: string = reason
  ) {
    super(message);
  }
}

export function loanErrorReason(e: unknown): LoanErrorReason {
  return e instanceof LoanError ? e.reason : "failed";
}

// A location of 20,000 items stays well under this once compressed.
const MAX_MESSAGE = 8 * 1024 * 1024;
// A message that began to arrive and stops for this long was cut. Not every
// phone reports that the other one left.
const STALL_MS = 8000;

export function frame(message: Uint8Array): Uint8Array {
  const out = new Uint8Array(message.length + 4);
  new DataView(out.buffer).setUint32(0, message.length);
  out.set(message, 4);
  return out;
}

// Collects the pieces that arrive and hands out whole messages in order.
export class Inbox {
  private parts: Uint8Array[] = [];
  private size = 0;
  private messages: Uint8Array[] = [];
  private waiting: {
    resolve: (m: Uint8Array) => void;
    reject: (e: Error) => void;
    timeoutMs: number;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;
  private error: Error | null = null;

  push(part: Uint8Array): void {
    if (this.error) return;
    this.parts.push(part);
    this.size += part.length;
    this.drain();
    if (this.waiting) this.arm(Math.min(this.waiting.timeoutMs, STALL_MS));
  }

  fail(error: Error): void {
    if (this.error) return;
    this.error = error;
    const waiting = this.waiting;
    this.waiting = null;
    if (waiting) {
      clearTimeout(waiting.timer);
      waiting.reject(error);
    }
  }

  next(timeoutMs: number): Promise<Uint8Array> {
    const ready = this.messages.shift();
    if (ready) return Promise.resolve(ready);
    if (this.error) return Promise.reject(this.error);
    return new Promise((resolve, reject) => {
      this.waiting = { resolve, reject, timeoutMs, timer: setTimeout(() => {}, 0) };
      this.arm(timeoutMs);
    });
  }

  private arm(timeoutMs: number): void {
    if (!this.waiting) return;
    clearTimeout(this.waiting.timer);
    this.waiting.timer = setTimeout(
      () => this.fail(new LoanError("disconnected", "Nothing received in time")),
      timeoutMs
    );
  }

  private drain(): void {
    while (this.size >= 4) {
      // Joined only when a message may be complete: a large one arrives in
      // hundreds of pieces.
      const head = this.peek(4);
      const length = new DataView(head.buffer, head.byteOffset, 4).getUint32(0);
      if (length > MAX_MESSAGE) {
        this.fail(new LoanError("failed", "Message too large"));
        return;
      }
      if (this.size < length + 4) return;
      const all = new Uint8Array(this.size);
      let at = 0;
      for (const part of this.parts) {
        all.set(part, at);
        at += part.length;
      }
      const rest = all.slice(length + 4);
      this.parts = rest.length > 0 ? [rest] : [];
      this.size = rest.length;
      const message = all.slice(4, length + 4);
      const waiting = this.waiting;
      if (waiting) {
        this.waiting = null;
        clearTimeout(waiting.timer);
        waiting.resolve(message);
      } else {
        this.messages.push(message);
      }
    }
  }

  private peek(count: number): Uint8Array {
    if (this.parts[0].length >= count) return this.parts[0].subarray(0, count);
    const out = new Uint8Array(count);
    let at = 0;
    for (const part of this.parts) {
      for (let i = 0; i < part.length && at < count; i++) out[at++] = part[i];
      if (at === count) break;
    }
    return out;
  }
}
