import { LogOut, MonitorSmartphone } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { dateTime } from '../../lib/format.js';
import { Badge, Button, Card } from '../../components/ui.jsx';

/**
 * Where someone is signed in: each device, when it signed in and was last used, with a button to end it.
 * `userId`: an administrator looking at a user; otherwise the signed-in person's own sessions.
 */
export default function SessionsCard({ userId, onSignedOutEverywhere }) {
  const base = userId ? `/users/${userId}/sessions` : '/auth/sessions';
  const { data, isLoading } = useApi('sessions', base);
  const end = useAction((id) => api.del(userId ? `${base}/${id}` : `/auth/sessions/${id}`), { success: 'Session ended', invalidate: ['sessions'] });
  const all = useAction(() => (userId ? api.del(base) : api.post('/auth/logout-all')), { success: 'Signed out everywhere', invalidate: ['sessions'], onSuccess: onSignedOutEverywhere });
  return (
    <Card
      title="Where signed in"
      actions={(data?.length ?? 0) > 0 && <Button size="sm" variant="secondary" icon={LogOut} loading={all.isPending} onClick={() => window.confirm(userId ? 'Sign this user out on every device?' : 'Sign out on every device, this one included?') && all.mutate()}>Sign out everywhere</Button>}
    >
      {isLoading ? <p className="text-sm text-slate-500">Loading…</p> : !data?.length ? <p className="text-sm text-slate-500">Not signed in anywhere.</p> : (
        <ul className="divide-y divide-slate-100">
          {data.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-2.5">
              <MonitorSmartphone className="size-5 shrink-0 text-slate-400" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" title={s.userAgent ?? ''}>{s.device || 'Unknown device'} {s.current && <Badge tone="green">This device</Badge>}</p>
                <p className="text-xs text-slate-500">Signed in {dateTime(s.createdAt)} · last used {dateTime(s.lastSeenAt)}{s.ip ? ` · ${s.ip}` : ''}</p>
              </div>
              {!s.current && <Button size="sm" variant="ghost" loading={end.isPending && end.variables === s.id} onClick={() => end.mutate(s.id)}>End</Button>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
