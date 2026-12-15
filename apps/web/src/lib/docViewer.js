/**
 * In-app document viewer: PDFs open in the app instead of a new browser tab, which phones often block or
 * cannot display. Receipts, schedules and other single documents open in a window over the page; reports
 * (`inline: true`) open in the page itself, above its content, so they cover nothing.
 */
import { useSyncExternalStore } from 'react';

let current = null; // { blob, name, title, inline, path, openedAt }
const listeners = new Set();
const notify = () => listeners.forEach((l) => l());

export function showDocument(doc) {
  current = { ...doc, path: window.location.pathname, openedAt: Date.now() }; // an in-page one belongs to this screen
  notify();
}
export function closeDocument() {
  current = null;
  notify();
}
export function useDocument() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => current);
}
