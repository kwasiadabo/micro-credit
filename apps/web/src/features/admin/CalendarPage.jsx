import { useEffect, useState } from 'react';
import { MessageSquareText, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { displayDayMonth } from '@mc/shared';
import { date, todayIso } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select, Table, Textarea } from '../../components/ui.jsx';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default function CalendarPage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const settings = useApi('settings', '/calendar/settings');
  const holidays = useApi('holidays', '/calendar/holidays', { year });
  const [s, setS] = useState(null);
  const [h, setH] = useState({ date: '', name: '', recurring: false });
  const [check, setCheck] = useState({ date: todayIso(), frequency: 'MONTHLY', count: 6 });
  const preview = useApi('cal-check', '/calendar/check', check, { enabled: !!check.date });

  useEffect(() => {
    if (settings.data) setS({ ...settings.data, weekendDays: settings.data.weekendDays.split(',').filter(Boolean).map(Number) });
  }, [settings.data]);

  const saveSettings = useAction((b) => api.put('/calendar/settings', b), { success: 'Settings saved', invalidate: ['settings', 'cal-check'] });
  const addHoliday = useAction((b) => api.post('/calendar/holidays', b), { success: 'Holiday added', invalidate: ['holidays', 'cal-check'], onSuccess: () => setH({ date: '', name: '', recurring: false }) });
  const delHoliday = useAction((id) => api.del(`/calendar/holidays/${id}`), { success: 'Holiday removed', invalidate: ['holidays', 'cal-check'] });
  const [greet, setGreet] = useState(null); // holiday whose greeting is being edited
  const saveGreet = useAction(() => api.put(`/calendar/holidays/${greet.id}`, { greet: greet.greet, greeting: greet.greeting || null }), { success: 'Greeting saved', invalidate: ['holidays', 'holiday-next'], onSuccess: () => setGreet(null) });

  if (!s) return <Loading />;
  const toggleDay = (d) => setS({ ...s, weekendDays: s.weekendDays.includes(d) ? s.weekendDays.filter((x) => x !== d) : [...s.weekendDays, d] });

  return (
    <>
      <PageHeader title="Calendar & holidays" subtitle="Due dates that fall on a non-working day are moved according to these rules. Changes apply to schedules generated from now on." />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <Card title="Working days" actions={<Button size="sm" loading={saveSettings.isPending} onClick={() => saveSettings.mutate({ weekendDays: s.weekendDays, shiftRule: s.shiftRule, daysInYear: Number(s.daysInYear) })}>Save</Button>}>
            <div className="space-y-3">
              <fieldset>
                <legend className="label">Non-working days</legend>
                <div className="flex flex-wrap gap-1.5">
                  {DAYS.map((d, i) => (
                    <button key={d} type="button" onClick={() => toggleDay(i)} className={`rounded-md px-2 py-1 text-xs font-medium ring-1 ring-inset ${s.weekendDays.includes(i) ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-300'}`}>
                      {d.slice(0, 3)}
                    </button>
                  ))}
                </div>
              </fieldset>
              <Field label="When a due date is not a working day">
                <Select value={s.shiftRule} onChange={(e) => setS({ ...s, shiftRule: e.target.value })} options={[{ value: 'NEXT', label: 'Move to the next working day' }, { value: 'PREVIOUS', label: 'Move to the previous working day' }]} />
              </Field>
              <Field label="Day count for annual rates"><Select value={s.daysInYear} onChange={(e) => setS({ ...s, daysInYear: e.target.value })} options={[{ value: 365, label: '365 days' }, { value: 360, label: '360 days' }]} /></Field>
            </div>
          </Card>
          <Card title="Due-date checker">
            <div className="grid grid-cols-3 gap-2">
              <Field label="First due"><Input type="date" value={check.date} onChange={(e) => setCheck({ ...check, date: e.target.value })} /></Field>
              <Field label="Frequency"><Select value={check.frequency} onChange={(e) => setCheck({ ...check, frequency: e.target.value })} options={['DAILY', 'WEEKLY', 'BIWEEKLY', 'MONTHLY'].map((v) => ({ value: v, label: v[0] + v.slice(1).toLowerCase() }))} /></Field>
              <Field label="Count"><Input type="number" min={1} max={60} value={check.count} onChange={(e) => setCheck({ ...check, count: e.target.value })} /></Field>
            </div>
            <ol className="mt-3 grid grid-cols-2 gap-1 text-sm">
              {preview.data?.dates?.map((d, i) => (
                <li key={d} className="tabular-nums text-slate-700">
                  <span className="mr-1 text-xs text-slate-400">{i + 1}.</span>
                  {date(d)} <span className="text-xs text-slate-400">{new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })}</span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <Card
          title="Public holidays"
          className="lg:col-span-2"
          bodyClassName="p-0"
          actions={<Select className="w-28 py-1" value={year} onChange={(e) => setYear(Number(e.target.value))} options={[-1, 0, 1, 2].map((d) => ({ value: new Date().getFullYear() + d, label: String(new Date().getFullYear() + d) }))} />}
        >
          <div className="filter-bar flex flex-wrap items-end gap-2 border-b border-slate-100 p-3">
            <Field label="Date"><Input type="date" value={h.date} onChange={(e) => setH({ ...h, date: e.target.value })} /></Field>
            <Field label="Name" className="min-w-48 flex-1"><Input value={h.name} onChange={(e) => setH({ ...h, name: e.target.value })} placeholder="e.g. Eid al-Fitr" /></Field>
            <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={h.recurring} onChange={(e) => setH({ ...h, recurring: e.target.checked })} className="size-4 rounded border-slate-300" /> Every year</label>
            <Button icon={Plus} loading={addHoliday.isPending} onClick={() => addHoliday.mutate(h)}>Add</Button>
          </div>
          <Table
            dense
            rows={holidays.data}
            columns={[
              { key: 'date', label: 'Date', render: (x) => (x.recurring ? `${displayDayMonth(x.date)} (every year)` : date(x.date)) },
              { key: 'name', label: 'Holiday', render: (x) => <span className="font-medium">{x.name}</span> },
              { key: 'recurring', label: 'Type', render: (x) => <Badge tone={x.recurring ? 'violet' : 'slate'}>{x.recurring ? 'Fixed date' : 'This year only'}</Badge> },
              { key: 'greeting', label: 'Greeting', render: (x) => (x.greet === false ? <Badge>None</Badge> : x.greeting ? <Badge tone="blue">Own message</Badge> : <Badge tone="green">Default</Badge>) },
              {
                key: 'a', label: '', align: 'right',
                render: (x) => (
                  <span className="inline-flex gap-1">
                    <Button size="sm" variant="ghost" icon={MessageSquareText} onClick={() => setGreet({ id: x.id, name: x.name, greet: x.greet !== false, greeting: x.greeting ?? '' })} aria-label={`Greeting for ${x.name}`} />
                    <Button size="sm" variant="ghost" icon={Trash2} onClick={() => confirm(`Remove ${x.name}?`) && delHoliday.mutate(x.id)} aria-label="Remove" />
                  </span>
                ),
              },
            ]}
            empty={<p className="py-8 text-center text-sm text-slate-500">No holidays for {year}.</p>}
          />
          <Modal
            open={!!greet}
            onClose={() => setGreet(null)}
            title={greet ? `Greeting for ${greet.name}` : ''}
            footer={<><Button variant="secondary" onClick={() => setGreet(null)}>Cancel</Button><Button loading={saveGreet.isPending} onClick={() => saveGreet.mutate()}>Save</Button></>}
          >
            {greet && (
              <div className="space-y-3">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-700" checked={greet.greet} onChange={(e) => setGreet({ ...greet, greet: e.target.checked })} />Text customers a greeting on this day (08:00)</label>
                {greet.greet && (
                  <Field label="Own message (optional)" hint="Blank: the default greeting from Operations settings → Text messages. Placeholders: {holiday} {name} {company}.">
                    <Textarea rows={3} maxLength={480} value={greet.greeting} onChange={(e) => setGreet({ ...greet, greeting: e.target.value })} placeholder="e.g. Eid Mubarak, {name}! Wishing you peace and blessings. {company}" />
                  </Field>
                )}
              </div>
            )}
          </Modal>
          <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">Movable holidays (Easter, Eid, Farmers&apos; Day) must be added each year once the dates are gazetted.</p>
        </Card>
      </div>
    </>
  );
}
