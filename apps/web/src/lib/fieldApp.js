/**
 * Features an administrator switches on under Operations settings: the offline Field app, Ask SikaDesk and Sikaba.
 * Each is off until the office has said otherwise. The answer is remembered on the device, so the menu and the page
 * still know with no signal.
 */
import { useEffect } from 'react';
import { useOpsSettings } from '../features/loans/LoanOps.jsx';

const KEYS = { fieldApp: 'mc.field.enabled', askSikaDesk: 'mc.ask.enabled', sikaba: 'mc.sikaba.enabled' };

/** [on, confirmed]: confirmed is true once the office's answer is in (not just what the device remembers). */
export function useSwitch(name) {
  const { data } = useOpsSettings();
  const on = data ? data[name]?.enabled === true : null;
  useEffect(() => {
    if (on == null) return;
    try { localStorage.setItem(KEYS[name], on ? '1' : '0'); } catch { /* storage blocked */ }
  }, [name, on]);
  if (on != null) return [on, true];
  try { return [localStorage.getItem(KEYS[name]) === '1', false]; } catch { return [false, false]; }
}

export const useFieldApp = () => useSwitch('fieldApp');
export const useFieldAppOn = () => useSwitch('fieldApp')[0];
export const useAskSikaDeskOn = () => useSwitch('askSikaDesk')[0];
export const useSikabaOn = () => useSwitch('sikaba')[0];
