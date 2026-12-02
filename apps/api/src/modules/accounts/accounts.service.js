import { nextNumber } from '../../lib/numbering.js';
import { Account } from '../../models/index.js';

export async function openAccount({ customer, type, userId, openedDate }, transaction) {
  const accountNo = await nextNumber(`account.${type}`, { prefix: { LOAN: 'LA', SAVINGS: 'SA', SUSU: 'SU' }[type], width: 8, transaction });
  return Account.create(
    { accountNo, customerId: customer.id, branchId: customer.branchId, type, status: 'ACTIVE', balance: 0, openedDate, openedBy: userId },
    { transaction },
  );
}
