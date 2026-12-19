/**
 * App-wide messages for the bottom-right corner, next to the transaction toasts: an error from an action, or a short
 * note. Any component calls notify(); the shell's toast stack shows it. No React context needed.
 */
export type MessageKind = "error" | "info" | "success";
export type Message = { id: number; kind: MessageKind; text: string; title?: string };

type Listener = (m: Message) => void;
const listeners = new Set<Listener>();
let next = 1;
/** The same text again within a moment is one toast, not a pile (a retry loop, two components reporting it). */
const recent = new Map<string, number>();

export function notify(kind: MessageKind, text: string, title?: string): void {
  const key = `${kind}:${text}`;
  const now = Date.now();
  if ((recent.get(key) ?? 0) > now - 2_000) return;
  recent.set(key, now);
  const m = { id: next++, kind, text, title };
  listeners.forEach((l) => l(m));
}

export const notifyError = (e: unknown, title?: string) => notify("error", e instanceof Error ? e.message : String(e), title);

export function onMessage(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
