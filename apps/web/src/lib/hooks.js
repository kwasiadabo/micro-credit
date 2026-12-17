import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, newIdempotencyKey, withIdempotencyKey } from './api.js';
import { askRecordAgain } from './confirmDuplicate.js';

export const useApi = (key, path, params, options = {}) =>
  useQuery({ queryKey: [key, path, params], queryFn: () => api.get(path, params), ...options });

export const useList = (key, path, params, options = {}) =>
  useQuery({ queryKey: [key, path, params], queryFn: () => api.list(path, params), placeholderData: (prev) => prev, ...options });

/**
 * Mutation that toasts success/failure and refreshes what is on screen.
 *
 * Every save carries an idempotency key, so pressing the button twice or a slow network never does it twice (the
 * server answers the repeat with the first result). The key is kept only when the request never got an answer (no
 * signal), so trying again is the same save; after any answer the next try is a new one.
 *
 * After a save every query on screen is refreshed (`invalidate` names the ones to mark stale first), so a paid loan
 * leaves the arrears list, a receipt shows at once, and nothing stale invites a second payment.
 */
export function useAction(fn, { success, invalidate = [], onSuccess, onError } = {}) {
  const qc = useQueryClient();
  const key = useRef(null);
  const confirm = useRef(false);
  const self = useRef(null);
  const inflight = useRef(null); // a second click while saving waits for the same save
  const handled = useRef(null); // ...and its answer is shown once
  self.current = useMutation({
    mutationFn: (vars) => {
      if (inflight.current) return inflight.current;
      key.current ??= newIdempotencyKey();
      const confirmDuplicate = confirm.current;
      confirm.current = false;
      const p = withIdempotencyKey(key.current, () => fn(vars), { confirmDuplicate });
      inflight.current = p;
      const done = () => { if (inflight.current === p) inflight.current = null; };
      p.then(done, done);
      return p;
    },
    onSettled: (_data, err) => {
      if (!err || err.status) key.current = null; // answered: the next save is a new one
    },
    onSuccess: (data, vars) => {
      if (data !== undefined && data !== null && handled.current === data) return; // the same save, clicked twice
      handled.current = data;
      if (success) toast.success(typeof success === 'function' ? success(data) : success);
      invalidate.forEach((k) => qc.invalidateQueries({ queryKey: [k], refetchType: 'none' }));
      qc.invalidateQueries(); // refetches the queries on screen; the rest when next shown
      onSuccess?.(data, vars);
    },
    onError: (err, vars) => {
      if (handled.current === err) return; // the same save, clicked twice
      handled.current = err;
      if (err.code === 'ALREADY_PROCESSING') return; // the first one is still being saved and will answer
      if (err.code === 'POSSIBLE_DUPLICATE') {
        // Looks like money already recorded: say so, and record it only if the person confirms it is another payment.
        const dialog = err.details?.dialog; // the server may word the question for what it is (e.g. a customer's phone)
        askRecordAgain(err.message, dialog).then((yes) => {
          if (!yes) return toast.info(dialog?.declined ?? 'Not recorded again.');
          confirm.current = true;
          self.current.mutate(vars);
        });
      } else {
        toast.error(err.message, { description: Array.isArray(err.details) ? err.details.map((d) => `${d.field.replace(/^body\./, '')}: ${d.message}`).join('\n') : undefined });
      }
      onError?.(err, vars);
    },
  });
  return self.current;
}
