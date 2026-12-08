import { useState } from 'react';
import { CheckCircle2, CloudUpload, DatabaseBackup, HardDrive, TriangleAlert } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { dateTime } from '../../lib/format.js';
import { Badge, Button, Card, Loading, PageHeader, Table } from '../../components/ui.jsx';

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
            { key: 'detail', label: 'Detail', className: 'max-w-md text-xs text-slate-600', render: (b) => b.error ?? (b.offsite === 'FAILED' ? b.offsiteDetail : b.dbFile ? `${b.dbFile}, ${b.uploadsFile}` : '') },
          ]}
        />
      </Card>
      <p className="mt-3 text-xs text-slate-500">Restoring a backup replaces all current data, so it is done on the server by whoever runs it (deployment guide → Restore). Backups cannot be downloaded from this page.</p>
    </>
  );
}
