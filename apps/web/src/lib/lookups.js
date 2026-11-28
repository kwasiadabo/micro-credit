import { useApi } from './hooks.js';

export const useBranches = () => useApi('branches', '/branches', undefined, { staleTime: 300_000 });
export const useOfficers = (branchId) => useApi('users', '/users', { role: 'LOAN_OFFICER', active: 'true', branchId }, { staleTime: 60_000 });
export const useProducts = (active = 'true') => useApi('products', '/products', { active }, { staleTime: 60_000 });

export const toOptions = (rows, label = (r) => r.name) => (rows ?? []).map((r) => ({ value: r.id, label: label(r) }));
export const useBankAccounts = (active = 'true') => useApi('bank-accounts', '/bank-accounts', { active }, { staleTime: 60_000 });
export const bankLabel = (b) => `${b.bankName} — ${b.accountNumber}${b.accountName ? ` (${b.accountName})` : ''}`;
