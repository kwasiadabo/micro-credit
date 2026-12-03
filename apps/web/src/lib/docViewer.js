/**
 * In-app document viewer: PDFs (receipts, schedules, reports) open in a modal over the page instead of a new
 * browser tab, which phones often block or cannot display. One viewer for the whole app.
 */
import { useSyncExternalStore } from 'react';

let current = null; // { blob, name, title }
const listeners = new Set();
const notify = () => listeners.forEach((l) => l());

export function showDocument(doc) {
  current = doc;
  notify();
}
export function closeDocument() {
  current = null;
  notify();
}
export function useDocument() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => current);
}
