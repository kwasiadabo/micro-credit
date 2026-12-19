/**
 * Whether the offline Field app is switched on (Operations settings → Field app). Remembered on the phone so the
 * menu and the page still know with no signal; off until the office has said otherwise.
 */
import { useEffect } from 'react';
import { useOpsSettings } from '../features/loans/LoanOps.jsx';

const KEY = 'mc.field.enabled';

/** [on, confirmed]: confirmed is true once the office's answer is in (not just what the phone remembers). */
export function useFieldApp() {
  const { data } = useOpsSettings();
  const on = data ? data.fieldApp?.enabled === true : null;
  useEffect(() => {
    if (on == null) return;
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* storage blocked */ }
  }, [on]);
  if (on != null) return [on, true];
  try { return [localStorage.getItem(KEY) === '1', false]; } catch { return [false, false]; }
}

export const useFieldAppOn = () => useFieldApp()[0];
