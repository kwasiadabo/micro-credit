import { Op } from 'sequelize';

/** LIKE pattern for `text` anywhere, with SQL Server's wildcards (% _ [) taken literally. */
export const contains = (text) => ({ [Op.like]: `%${text.replace(/[%_[]/g, (m) => `[${m}]`)}%` });

/**
 * Search box condition: every word typed must appear in one of `fields`, so "Selina Tettedzie",
 * "Tettedzie Selina" and "Selina CUS000028" all find her. Fields may be included columns ('$customer.lastName$').
 */
export function wordsWhere(q, fields) {
  const words = String(q ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 6);
  if (!words.length) return null;
  return { [Op.and]: words.map((w) => ({ [Op.or]: fields.map((f) => ({ [f]: contains(w) })) })) };
}

/** Loan searches: loan number, the old system's reference and the customer's names, number and phone. */
export const LOAN_CUSTOMER_FIELDS = ['loanNo', 'externalRef', '$customer.firstName$', '$customer.otherNames$', '$customer.lastName$', '$customer.customerNo$', '$customer.phone$'];
