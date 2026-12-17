import { useState } from 'react';
import { CheckCircle2, CloudUpload, DatabaseBackup, FlaskConical, HardDrive, Lock, TriangleAlert } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { date, dateTime } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select, Table } from '../../components/ui.jsx';

/** 15.1 MB, 820 KB */
export const fileSize = (n) => {
  if (n == null) return '—';
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
};
const duration = (b) => {
  if (!b.finishedAt) return '—';
  const s = Math.max(1, Math.round((new Date(b.finishedAt) - new Date(b.startedAt)) / 1000));
  return s < 90 ? `${s} s` : `${Math.round(s / 60)} min`;
};
const ago = (iso) => {
  const h = (Date.now() - new Date(iso).getTime()) / 3_600_000;
  if (h < 1) { const m = Math.max(1, Math.round(h * 60)); return `${m} minute${m === 1 ? '' : 's'} ago`; }
  if (h < 48) return `${Math.round(h)} hour${Math.round(h) === 1 ? '' : 's'} ago`;
  return `${Math.round(h / 24)} days ago`;
};
const STATUS = { OK: ['green', 'Succeeded'], FAILED: ['red', 'Failed'], RUNNING: ['blue', 'Running'] };
const OFFSITE = { OK: ['green', 'Copied'], FAILED: ['red', 'Copy failed'], PENDING: ['blue', 'Copying'], OFF: ['slate', 'Not set up'] };

/**
 * Administration → Backups: whether backups are working, the last good one, Back up now, and the last 30 runs.
 * The storage keys never leave the server; only the bucket name and host are shown.
 */
export default function BackupsPage() {
  // Every few seconds while a backup runs, or for a while after "Back up now" until the worker picks it up.
  const [watchUntil, setWatchUntil] = useState(0);
  const [testing, setTesting] = useState(false);
  const status = useApi('backups', '/backups', undefined, { refetchInterval: (q) => (q.state.data?.running || Date.now() < watchUntil ? 3_000 : 60_000) });
  const run = useAction(() => api.post('/backups/run'), {
    success: (r) => (r.queued ? 'Backup started. It appears below when it finishes.' : r.backup?.status === 'OK' ? 'Backup complete' : 'The backup failed: see below'),
    invalidate: ['backups', 'backup-health'],
    onSuccess: () => setWatchUntil(Date.now() + 5 * 60_000),
  });
  if (status.isLoading) return <Loading />;
  const s = status.data;
  if (!s) return null;
  const last = s.lastOk;
  return (
    <>
      <PageHeader
        title="Backups"
        subtitle="A full copy of the database and the uploaded files (customer documents, photos, vouchers, logo), taken automatically and copied off the server."
        actions={<Button icon={DatabaseBackup} loading={run.isPending} disabled={!s.enabled || !!s.running} onClick={() => run.mutate()}>{s.running ? 'Backing up…' : 'Back up now'}</Button>}
      />

      {s.problems.length > 0 ? (
        <div className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-900 ring-1 ring-rose-200" role="alert">
          <p className="flex items-center gap-2 font-semibold"><TriangleAlert className="size-4" /> Backups need attention</p>
          <ul className="mt-1 list-disc pl-6">{s.problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      ) : (
        <div className="mb-4 flex items-center gap-2 rounded-lg bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900 ring-1 ring-emerald-200">
          <CheckCircle2 className="size-4" /> Backups are working: the last one succeeded {ago(last.finishedAt)} and was copied off the server.
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <Card title="Last good backup">
          {last ? (
            <div className="space-y-1 text-sm">
              <p className="text-lg font-semibold text-slate-900">{dateTime(last.finishedAt)}</p>
              <p className="text-slate-600">{ago(last.finishedAt)} · database {fileSize(last.dbBytes)}, files {fileSize(last.uploadsBytes)}</p>
              <p className="text-slate-600">Off the server: <Badge tone={OFFSITE[last.offsite][0]}>{OFFSITE[last.offsite][1]}</Badge></p>
            </div>
          ) : (
            <p className="text-sm text-slate-600">None yet.</p>
          )}
        </Card>
        <Card title="On this server">
          <div className="space-y-1 text-sm text-slate-700">
            <p className="flex items-center gap-2"><HardDrive className="size-4 text-slate-400" /> {s.enabled ? s.schedule : <b className="text-rose-700">Switched off</b>}</p>
            <p>Kept for {s.keepDays} days, then removed.</p>
            {s.running && <p className="text-brand-700">Running now, started {dateTime(s.running.startedAt)}.</p>}
          </div>
        </Card>
        <Card title="Off the server">
          <div className="space-y-1 text-sm text-slate-700">
            {s.offsite.configured ? (
              <>
                <p className="flex items-center gap-2"><CloudUpload className="size-4 text-slate-400" /> Bucket <b>{s.offsite.bucket}</b> on {s.offsite.endpoint}</p>
                <p>Folder {s.offsite.prefix || '(top level)'} · kept {s.offsite.keepDays ? `for ${s.offsite.keepDays} days` : 'until you delete them'}.</p>
                <p className="flex items-center gap-2"><Lock className={`size-4 ${s.encryption ? 'text-emerald-600' : 'text-rose-600'}`} /> {s.encryption ? 'Encrypted before leaving the server (AES-256).' : <span className="text-rose-700">Not encrypted: set BACKUP_ENCRYPTION_KEY on the server.</span>}</p>
              </>
            ) : (
              <p className="text-rose-700">Not set up. Without it, losing the server loses the backups too. Whoever runs the server adds the storage details (BACKUP_S3_…, see the deployment guide).</p>
            )}
          </div>
        </Card>
      </div>

      <Card className="mt-4" title="Recent backups" bodyClassName="p-0">
        <Table
          rows={s.recent}
          empty="No backups yet"
          columns={[
            { key: 'startedAt', label: 'Started', render: (b) => dateTime(b.startedAt) },
            { key: 'trigger', label: 'How', render: (b) => (b.trigger === 'MANUAL' ? `By ${b.requester?.name ?? 'an administrator'}` : 'Scheduled') },
            { key: 'status', label: 'Result', render: (b) => <Badge tone={STATUS[b.status][0]}>{STATUS[b.status][1]}</Badge> },
            { key: 'db', label: 'Database', align: 'right', render: (b) => fileSize(b.dbBytes) },
            { key: 'files', label: 'Files', align: 'right', render: (b) => fileSize(b.uploadsBytes) },
            { key: 'offsite', label: 'Off the server', render: (b) => (b.status === 'OK' || b.offsite === 'FAILED' ? <Badge tone={OFFSITE[b.offsite][0]}>{OFFSITE[b.offsite][1]}</Badge> : '—') },
            { key: 'time', label: 'Took', align: 'right', render: duration },
            { key: 'detail', label: 'Detail', className: 'max-w-md text-xs text-slate-600', render: (b) => b.error ?? (b.offsite === 'FAILED' ? b.offsiteDetail : b.dbFile ? <span title={b.dbSha256 ? `SHA-256 database ${b.dbSha256}\nfiles ${b.uploadsSha256}` : ''}>{b.dbFile}, {b.uploadsFile}{b.encrypted ? ' · encrypted copy' : ''}</span> : '') },
          ]}
        />
      </Card>
      <Card
        className="mt-4"
        title="Restore tests"
        hint={`Restore a backup on a test server at least every ${s.restoreTestDays} days, check it, and record it here.`}
        actions={<Button size="sm" variant="secondary" icon={FlaskConical} onClick={() => setTesting(true)}>Record a restore test</Button>}
        bodyClassName="p-0"
      >
        <Table
          rows={s.restoreTests}
          empty="No restore test recorded yet"
          columns={[
            { key: 'testedOn', label: 'Tested', render: (t) => date(t.testedOn) },
            { key: 'backup', label: 'Backup', render: (t) => t.backupStamp ?? s.recent.find((b) => b.id === t.backupId)?.stamp ?? `#${t.backupId}` },
            { key: 'result', label: 'Result', render: (t) => <Badge tone={t.result === 'PASSED' ? 'green' : 'red'}>{t.result === 'PASSED' ? 'Passed' : 'Failed'}</Badge> },
            { key: 'environment', label: 'Where' },
            { key: 'minutes', label: 'Took', align: 'right', render: (t) => (t.minutes != null ? `${t.minutes} min` : '—') },
            { key: 'checks', label: 'Checked', className: 'max-w-md text-xs text-slate-600' },
            { key: 'by', label: 'Recorded by', render: (t) => t.recorder?.name ?? '' },
          ]}
        />
      </Card>
      {testing && <RestoreTestModal backups={s.recent.filter((b) => b.status === 'OK')} onClose={() => setTesting(false)} />}
      <p className="mt-3 text-xs text-slate-500">Restoring a backup replaces all current data, so it is done on the server by whoever runs it (deployment guide → Restore). Backups cannot be downloaded from this page.</p>
    </>
  );
}

function RestoreTestModal({ backups, onClose }) {
  const [f, setF] = useState({ backupId: backups[0] ? String(backups[0].id) : '', backupStamp: '', testedOn: new Date().toISOString().slice(0, 10), result: 'PASSED', environment: '', minutes: '', checks: '', notes: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = useAction(() => api.post('/backups/restore-tests', { ...f, backupId: f.backupId ? Number(f.backupId) : null, backupStamp: f.backupId ? null : f.backupStamp || null, minutes: f.minutes === '' ? null : Number(f.minutes), notes: f.notes || null }), { success: 'Restore test recorded', invalidate: ['backups'], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="Record a restore test" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!f.environment || f.checks.length < 5 || (!f.backupId && !f.backupStamp)} onClick={() => save.mutate()}>Record</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Backup restored"><Select value={f.backupId} onChange={set('backupId')} placeholder="An older one (type its stamp)" options={backups.map((b) => ({ value: String(b.id), label: `${dateTime(b.startedAt)} (${b.stamp})` }))} /></Field>
        {!f.backupId && <Field label="Backup stamp"><Input value={f.backupStamp} onChange={set('backupStamp')} placeholder="20270101-011500" /></Field>}
        <Field label="Tested on"><Input type="date" value={f.testedOn} onChange={set('testedOn')} /></Field>
        <Field label="Result"><Select value={f.result} onChange={set('result')} options={[{ value: 'PASSED', label: 'Passed: everything checked out' }, { value: 'FAILED', label: 'Failed' }]} /></Field>
        <Field label="Where it was restored"><Input value={f.environment} onChange={set('environment')} placeholder="e.g. Test VM at head office" /></Field>
        <Field label="Minutes it took"><Input type="number" min="0" value={f.minutes} onChange={set('minutes')} /></Field>
        <Field label="What was checked" className="sm:col-span-2"><Input value={f.checks} onChange={set('checks')} placeholder="e.g. Customer and loan counts match; trial balance agrees; 5 documents open" /></Field>
        <Field label="Notes" className="sm:col-span-2"><Input value={f.notes} onChange={set('notes')} /></Field>
      </div>
    </Modal>
  );
}
