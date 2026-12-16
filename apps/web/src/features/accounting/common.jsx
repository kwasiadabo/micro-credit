import { toMinor as sharedToMinor } from '@mc/shared';
import { useApi } from '../../lib/hooks.js';
import { Select } from '../../components/ui.jsx';

/** Kept by the loan and savings records; can't be posted to by hand (mirrors the API). */
export const CONTROL_KEYS = ['LOAN_PORTFOLIO', 'SAVINGS', 'COLLATERAL_HELD', 'DISBURSEMENT_PAYABLE', 'ACCOUNTS_PAYABLE'];

export const SOURCE_LABEL = {
  PAYMENT: 'Payment voucher',
  RECEIPT: 'Receipt voucher',
  TRANSFER: 'Transfer',
  JOURNAL: 'Manual journal',
  OPENING: 'Opening balances',
  CASH_COUNT: 'Cash count',
  PROVISION: 'Loan loss provision',
  YEAR_END: 'Year-end close',
  DISBURSEMENT: 'Loan disbursement',
  REPAYMENT: 'Loan repayment',
  REPAYMENT_REVERSAL: 'Repayment reversal',
  REALLOCATION: 'Repayment re-allocation',
  UPFRONT: 'Fee & collateral',
  COLLATERAL: 'Collateral release / lock',
  WRITE_OFF: 'Write-off',
  SAVINGS: 'Savings deposit / withdrawal',
  CHEQUE: 'Cheque cancelled / replaced',
  ASSET: 'Fixed asset',
  DEPRECIATION: 'Depreciation',
  BILL: 'Supplier bill',
  SUPPLIER_PAYMENT: 'Supplier payment',
  PAYROLL: 'Payroll',
  PAYROLL_PAYMENT: 'Salaries paid',
  MIGRATION: 'Brought over from old system',
};
export const ENTERED = ['PAYMENT', 'RECEIPT', 'TRANSFER', 'JOURNAL'];
/** Postings made by loan and savings operations point back at the loan. */
export const LOAN_SOURCES = ['DISBURSEMENT', 'UPFRONT', 'COLLATERAL', 'WRITE_OFF', 'REALLOCATION'];

export const TYPE_LABEL = { ASSET: 'Assets', LIABILITY: 'Liabilities', EQUITY: 'Equity', INCOME: 'Income', EXPENSE: 'Expenses' };
export const accountLabel = (a) => (a ? `${a.code} ${a.name}` : '');

export const useGlAccounts = (params) => useApi('gl-accounts', '/accounting/accounts', params, { staleTime: 30_000 });
export const useFinanceSettings = () => useApi('finance-settings', '/finance/settings', undefined, { staleTime: 60_000 });
export const useBookStatus = () => useApi('book-status', '/accounting/status', undefined, { staleTime: 15_000 });

/** Account picker; `filter(a)` narrows the list. */
export function AccountSelect({ accounts, filter = () => true, value, onChange, placeholder = 'Choose an account', ...props }) {
  const list = (accounts ?? []).filter(filter);
  const groups = Object.keys(TYPE_LABEL).map((t) => [t, list.filter((a) => a.type === t)]).filter(([, xs]) => xs.length);
  return (
    <Select value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : '')} {...props}>
      <option value="">{placeholder}</option>
      {groups.map(([t, xs]) => (
        <optgroup key={t} label={TYPE_LABEL[t]}>
          {xs.map((a) => <option key={a.id} value={a.id}>{accountLabel(a)}</option>)}
        </optgroup>
      ))}
    </Select>
  );
}

/** "1,234.50", "GH₵ 1 234.50" → 123450 (minor units), read the same way as the server; 0 when it isn't an amount. */
export const toMinor = (v) => {
  try {
    return sharedToMinor(v ?? '');
  } catch {
    return 0;
  }
};
