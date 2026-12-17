import { create } from "zustand";
import { Keyboard } from "react-native";

// What is drawn above everything else, sheets included: a question, the
// "Annuler" message after a deletion, and the area that catches taps outside a
// sheet with unsaved changes. OverlayHost draws it; anything can ask for it
// from here, components or plain functions alike.

export type QuestionTone = "primary" | "danger" | "plain" | "plainDanger";

export type QuestionButton<K extends string = string> = {
  key: K;
  label: string;
  // "danger" is a red button, "plainDanger" red text on a card.
  tone: QuestionTone;
  disabled?: boolean;
};

export type Question<K extends string = string> = {
  title: string;
  message?: string;
  buttons: QuestionButton<K>[];
  // The answer when the question is closed without pressing a button.
  cancelKey: K;
};

type OpenQuestion = Question & { id: number; answer: (key: string) => void };

type Toast = { id: number; text: string; onUndo?: () => void };

// The sheet with unsaved changes: its top edge, and what a tap above it does.
type OutsideTap = { top: number; onPress: () => void };

type OverlayState = {
  question: OpenQuestion | null;
  toast: Toast | null;
  outsideTap: OutsideTap | null;
  // How many sheets are open. A message moves up to leave their button free.
  openSheets: number;
};

export const useOverlayStore = create<OverlayState>(() => ({
  question: null,
  toast: null,
  outsideTap: null,
  openSheets: 0,
}));

// How long a message with "Annuler" stays. Long enough to notice a wrong tap.
const TOAST_MS = 6000;

let nextId = 1;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

// Asks a question with large buttons and resolves to the key of the one
// pressed. A question already open is cancelled.
export function ask<K extends string>(question: Question<K>): Promise<K> {
  cancelQuestion();
  // The keyboard draws above overlays and would cover the buttons.
  Keyboard.dismiss();
  return new Promise((resolve) => {
    const id = nextId++;
    const answer = (key: string) => {
      if (useOverlayStore.getState().question?.id !== id) return;
      useOverlayStore.setState({ question: null });
      resolve(key as K);
    };
    useOverlayStore.setState({ question: { ...question, id, answer } });
  });
}

// Closes the open question as if the user had backed out of it. Returns false
// when there was none.
export function cancelQuestion(): boolean {
  const { question } = useOverlayStore.getState();
  if (!question) return false;
  question.answer(question.cancelKey);
  return true;
}

// Yes / no version of `ask`.
export async function askConfirm(options: {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
}): Promise<boolean> {
  const answer = await ask({
    title: options.title,
    message: options.message,
    buttons: [
      { key: "yes", label: options.confirmLabel, tone: options.danger ? "danger" : "primary" },
      { key: "no", label: options.cancelLabel, tone: "plain" },
    ],
    cancelKey: "no",
  });
  return answer === "yes";
}

// Shows a short message at the bottom of the screen, with "Annuler" when
// `onUndo` is given. Replaces the one already there.
export function showToast(text: string, onUndo?: () => void): void {
  if (toastTimer) clearTimeout(toastTimer);
  const id = nextId++;
  useOverlayStore.setState({ toast: { id, text, onUndo } });
  toastTimer = setTimeout(() => hideToast(id), TOAST_MS);
}

export function hideToast(id: number): void {
  if (useOverlayStore.getState().toast?.id === id) useOverlayStore.setState({ toast: null });
}

export function setOutsideTap(outsideTap: OutsideTap | null): void {
  useOverlayStore.setState({ outsideTap });
}

// Counts a sheet as open until the function it returns is called.
export function countOpenSheet(): () => void {
  useOverlayStore.setState((s) => ({ openSheets: s.openSheets + 1 }));
  return () => useOverlayStore.setState((s) => ({ openSheets: s.openSheets - 1 }));
}
