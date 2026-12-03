import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from './api.js';

export const useApi = (key, path, params, options = {}) =>
  useQuery({ queryKey: [key, path, params], queryFn: () => api.get(path, params), ...options });

export const useList = (key, path, params, options = {}) =>
  useQuery({ queryKey: [key, path, params], queryFn: () => api.list(path, params), placeholderData: (prev) => prev, ...options });

/** Mutation that toasts success/failure and invalidates the given query keys. */
export function useAction(fn, { success, invalidate = [], onSuccess, onError } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (data, vars) => {
      if (success) toast.success(typeof success === 'function' ? success(data) : success);
      invalidate.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onSuccess?.(data, vars);
    },
    onError: (err, vars) => {
      toast.error(err.message, { description: err.details?.map((d) => `${d.field.replace(/^body\./, '')}: ${d.message}`).join('\n') });
      onError?.(err, vars);
    },
  });
}
