/**
 * The people named in the Bank of Ghana return: management and staff, and the advisory committee. Staff are typed in
 * (the return asks for qualifications, which payroll doesn't hold) and completed from payroll, so a new employee is
 * never missing and one who has left drops out.
 */
import { can } from '@mc/shared';
import { Employee } from '../../models/index.js';
import { bookSettings } from '../accounting/gl.service.js';
import { financeSettings } from './settings.js';

const MANAGEMENT = /manager|director|chief|head|proprietor|managing|\b(ceo|coo|cfo)\b/i;
const personName = (p) => [p.firstName, p.otherNames, p.lastName].filter(Boolean).join(' ');
const localPhone = (p) => (p ? String(p).replace(/^\+?233/, '0') : '');
const plain = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Staff are confidential, as in payroll. */
export const seesStaff = (user) => can(user, 'payroll.view');

/** The same person: by Ghana Card when both have one, else by name. */
const samePerson = (a, b) => (plain(a.card) && plain(b.card) ? plain(a.card) === plain(b.card) : plain(a.name) === plain(b.name));

/**
 * Everyone for the staff sheet on `asOf`: those typed in (`entry` is their place in the settings), then employees
 * not typed in. Once any key manager is typed in, only those ticked are management; until then positions decide.
 */
export function staffList(entered, employees, asOf) {
  const payroll = employees.map((e) => ({
    name: personName(e), designation: e.position ?? '', qualification: '', appointed: e.startDate ?? null, phone: localPhone(e.phone), card: e.ghanaCard ?? '', branchId: e.branchId ?? null,
    left: e.endDate ? e.endDate <= asOf : !e.active,
  }));
  const own = entered.map((p, entry) => {
    const matches = payroll.filter((e) => samePerson(p, e));
    return { ...p, entry, left: matches.length > 0 && matches.every((e) => e.left) };
  });
  const chosen = entered.some((p) => p.management);
  const rest = payroll
    .filter((e) => !e.left && !own.some((p) => samePerson(p, e)))
    .map((e) => ({ ...e, entry: null, management: !chosen && MANAGEMENT.test(e.designation) }));
  return [...own, ...rest];
}

const allEmployees = () => Employee.findAll({ order: [['staffNo', 'ASC']] });

/** The staff sheet's people for the return; a branch's return lists that branch's employees and everyone typed in. */
export async function staffForReturn(entered, asOf, branchId) {
  return staffList(entered, await allEmployees(), asOf).filter((p) => !p.left && !(p.appointed && p.appointed > asOf) && (p.entry != null || !branchId || p.branchId === branchId));
}

/** For the page: the company (name and contacts from the company settings), the committee, and staff for those who may see them. */
export async function bogProfile(user, asOf) {
  const { staff, ...company } = (await financeSettings()).bog;
  const { companyName: name, address, phone, email } = await bookSettings();
  return { ...company, company: { name, address: address ?? '', phone: localPhone(phone), email: email ?? '' }, staff: seesStaff(user) ? staffList(staff, await allEmployees(), asOf) : null };
}
