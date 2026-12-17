/**
 * The same person registered twice (customer due diligence, BoG framework 4.1 and 4.9):
 *   - Ghana Card (or other ID) number already on another customer: refused (DUPLICATE_ID). Open that customer instead.
 *   - Phone number already on another customer (as their phone or alternative phone): asked first
 *     (POSSIBLE_DUPLICATE), since family members often share a phone; saved if the person confirms
 *     (`confirmDuplicate: true`).
 * Phones match however they were typed: 0244 118 823, 233244118823 and +233 24 411 8823 are the same number.
 */
import { Op, fn, col, where as sqlWhere } from 'sequelize';
import { conflict } from '../../lib/errors.js';
import { Branch, Customer } from '../../models/index.js';

const name = (c) => [c.firstName, c.otherNames, c.lastName].filter(Boolean).join(' ');
const who = (c) => `${name(c)} (${c.customerNo}${c.branch ? `, ${c.branch.name}` : ''}${c.status !== 'ACTIVE' ? `, ${c.status.toLowerCase()}` : ''})`;

/** The digits of a Ghana number in every form it may be stored in: local (0…), international (233…), as typed. */
export function phoneForms(phone) {
  const d = String(phone ?? '').replace(/\D/g, '');
  if (d.length < 7) return [];
  const local = d.startsWith('233') && d.length === 12 ? `0${d.slice(3)}` : d.length === 9 ? `0${d}` : d;
  const intl = /^0\d{9}$/.test(local) ? `233${local.slice(1)}` : null;
  return [...new Set([d, local, intl].filter(Boolean))];
}
/** A phone column with spaces, dashes, brackets and + taken out, to compare with phoneForms. */
const digitsOf = (column) => ['+', '-', '(', ')', '.'].reduce((expr, ch) => fn('REPLACE', expr, ch, ''), fn('REPLACE', col(column), ' ', ''));

/** Another customer with this ID number, or null. */
export async function customerWithId(idType, idNumber, exceptId, transaction) {
  if (!idNumber?.trim()) return null;
  return Customer.findOne({
    where: { idNumber: idNumber.trim(), idType: idType ?? 'GHANA_CARD', ...(exceptId && { id: { [Op.ne]: exceptId } }) },
    include: [{ model: Branch, as: 'branch', attributes: ['name'] }],
    attributes: ['id', 'customerNo', 'firstName', 'otherNames', 'lastName', 'status'],
    transaction,
  });
}

/** Other customers whose phone or alternative phone is one of these numbers. */
export async function customersWithPhone(phones, exceptId, transaction) {
  const forms = [...new Set(phones.flatMap(phoneForms))];
  if (!forms.length) return [];
  return Customer.findAll({
    where: {
      [Op.and]: [
        { [Op.or]: [sqlWhere(digitsOf('Customer.phone'), { [Op.in]: forms }), sqlWhere(digitsOf('Customer.altPhone'), { [Op.in]: forms })] },
        ...(exceptId ? [{ id: { [Op.ne]: exceptId } }] : []),
      ],
    },
    include: [{ model: Branch, as: 'branch', attributes: ['name'] }],
    attributes: ['id', 'customerNo', 'firstName', 'otherNames', 'lastName', 'status', 'phone', 'altPhone'],
    order: [['id', 'ASC']],
    limit: 3,
    transaction,
  });
}

/**
 * Before a customer is created (existing = null) or edited: only an ID number or phone that is new or changed is
 * checked, so an old duplicate never stops other edits.
 */
export async function assertNotDuplicate(data, existing, { confirm = false, transaction } = {}) {
  const changed = (k) => data[k] !== undefined && data[k] !== null && data[k] !== '' && data[k] !== existing?.[k];
  if (changed('idNumber') || (existing && changed('idType') && existing.idNumber)) {
    const idType = data.idType ?? existing?.idType ?? 'GHANA_CARD';
    const idNumber = data.idNumber ?? existing?.idNumber;
    const other = await customerWithId(idType, idNumber, existing?.id, transaction);
    if (other) {
      throw conflict(
        `${idType === 'GHANA_CARD' ? 'Ghana Card' : 'ID number'} ${idNumber} is already registered to ${who(other)}. One person has one customer record: open that customer instead.`,
        'DUPLICATE_ID',
        { customer: { id: other.id, customerNo: other.customerNo, name: name(other) } },
      );
    }
  }
  if (confirm) return;
  const phones = ['phone', 'altPhone'].filter(changed).map((k) => data[k]);
  if (!phones.length) return;
  const same = await customersWithPhone(phones, existing?.id, transaction);
  if (same.length) {
    const list = same.map(who).join('; ');
    throw conflict(
      `${same.length === 1 ? 'This phone number is already on' : 'This phone number is already on these customers:'} ${list}. If it is the same person, open their record instead. Family members sometimes share a phone: if this is a different person, save anyway.`,
      'POSSIBLE_DUPLICATE',
      {
        customers: same.map((c) => ({ id: c.id, customerNo: c.customerNo, name: name(c) })),
        dialog: { title: 'This phone number is already registered', yes: 'Save anyway', no: "Don't save", declined: 'Not saved.' },
      },
    );
  }
}
