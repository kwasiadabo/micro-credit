/**
 * Credit bureau submissions log (BoG credit reporting): each monthly loan data file sent to each bureau, its
 * acknowledgement, the records the bureau rejected and why, and the resubmission that fixed them. The overview
 * shows, for recent months, which bureaus have the month's data and which are still owed or have errors.
 */
import { BUREAU_LABELS, BUREAUS } from '@mc/shared';
import { audit } from '../../lib/audit.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { today } from '../../lib/time.js';
import { BureauSubmission, User } from '../../models/index.js';
import { bureauFile } from './compliance.service.js';

const include = [{ model: User, as: 'recorder', attributes: ['id', 'name'] }];

/** Months from `from` back, newest first (YYYY-MM). */
function monthsBack(n) {
  const out = [];
  const d = new Date(`${today().slice(0, 7)}-01T00:00:00Z`);
  for (let i = 1; i <= n; i += 1) {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    out.push(m.toISOString().slice(0, 7));
  }
  return out;
}

/** Recent months × bureaus in use: the latest submission of each, and whether it is done. */
export async function submissionsOverview({ months = 6 } = {}) {
  const list = monthsBack(months);
  const rows = await BureauSubmission.findAll({ where: { month: list }, include, order: [['id', 'DESC']] });
  const used = [...new Set(rows.map((r) => r.bureau))];
  const bureaus = used.length ? BUREAUS.filter((b) => used.includes(b)) : ['XDS'];
  return {
    bureaus: bureaus.map((b) => ({ code: b, label: BUREAU_LABELS[b] })),
    months: list.map((month) => ({
      month,
      byBureau: Object.fromEntries(bureaus.map((b) => {
        const latest = rows.find((r) => r.month === month && r.bureau === b);
        return [b, latest ? { id: latest.id, status: latest.status, sentDate: latest.sentDate, rejectedRecords: latest.rejectedRecords } : null];
      })),
    })),
    submissions: rows,
  };
}

export async function recordSubmission(req, { month, bureau, sentDate = today(), fileName, notes, resubmissionOfId }) {
  if (month >= today().slice(0, 7)) throw badRequest('Send a month\'s data once the month has ended');
  if (sentDate > today()) throw badRequest('The date sent can\'t be in the future');
  if (resubmissionOfId) {
    const prev = await BureauSubmission.findByPk(resubmissionOfId);
    if (!prev || prev.month !== month || prev.bureau !== bureau) throw badRequest('A resubmission is for the same month and bureau');
  }
  const records = (await bureauFile({ month })).rows.length;
  const s = await BureauSubmission.create({ month, bureau, sentDate, records, fileName: fileName ?? null, notes: notes ?? null, resubmissionOfId: resubmissionOfId ?? null, recordedBy: req.user.id });
  await audit(req, 'bureau.submit', 'BureauSubmission', s.id, { month, bureau, sentDate, records, resubmissionOfId });
  return BureauSubmission.findByPk(s.id, { include });
}

/** The bureau's answer: accepted, or records rejected with the errors. */
export async function recordAcknowledgement(req, id, { status, acknowledgedDate = today(), acknowledgementRef, rejectedRecords = 0, errors }) {
  const s = await BureauSubmission.findByPk(id);
  if (!s) throw notFound('Submission');
  if (acknowledgedDate < s.sentDate) throw badRequest('The acknowledgement can\'t be before the file was sent');
  if (status !== 'ACCEPTED' && !errors) throw badRequest('Record the errors the bureau gave');
  if (status === 'PARTLY_REJECTED' && !(rejectedRecords > 0)) throw badRequest('How many records were rejected?');
  await s.update({ status, acknowledgedDate, acknowledgementRef: acknowledgementRef ?? null, rejectedRecords: status === 'ACCEPTED' ? 0 : status === 'REJECTED' ? s.records : rejectedRecords, errors: status === 'ACCEPTED' ? null : errors });
  await audit(req, 'bureau.acknowledge', 'BureauSubmission', s.id, { status, acknowledgedDate, acknowledgementRef, rejectedRecords, errors });
  return BureauSubmission.findByPk(s.id, { include });
}
