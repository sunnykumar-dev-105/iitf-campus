import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { Accessibility, Search, Trash2 } from 'lucide-react';
import { useAction, useData, useNames, useTable } from '../data/context';
import type { Booking, BookingKind, Site } from '../data/types';
import { Chip, Empty, ErrorState, Field, Loading, PageHeader, Section } from '../ui/ui';

const HOURS = Array.from({ length: 10 }, (_, i) => 8 + i);
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const KIND_CLASS: Record<BookingKind, string> = { teaching: 'bg-sky text-forest', lab: 'bg-ok-soft text-ok', exam: 'bg-amber-soft text-amber', event: 'bg-paper-2 text-ink', maintenance: 'bg-bad-soft text-bad', closure: 'bg-bad-soft text-bad' };

function monday(d = new Date()) { const m = new Date(d); m.setHours(0, 0, 0, 0); m.setDate(m.getDate() - ((m.getDay() + 6) % 7)); return m; }
const overlaps = (b: Booking, a: number, z: number) => Date.parse(b.starts_at) < z && Date.parse(b.ends_at) > a;
function localInput(d: Date) { const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:00`; }

export default function Spaces() {
  const { can } = useData();
  const sites = useTable('sites');
  const bookings = useTable('space_bookings');
  const spaces = useMemo(() => sites.rows.filter((s) => s.bookable).sort((a, b) => a.path.localeCompare(b.path)), [sites.rows]);
  const [spaceId, setSpaceId] = useState<string>('');
  const space = spaces.find((s) => s.id === spaceId) ?? spaces[0];

  if (sites.loading || bookings.loading) return <Loading />;
  if (sites.error || bookings.error) return <ErrorState message={(sites.error || bookings.error)!} onRetry={() => { sites.reload(); bookings.reload(); }} />;
  if (!spaces.length) return <Empty title="No bookable spaces">Mark classrooms, labs or the library as bookable in the campus model.</Empty>;
  return (
    <div className="fade-in">
      <PageHeader kicker="Learning spaces" title="Classrooms, labs and library — who is using what">
        Double bookings are refused by the database. Closing a space for maintenance is reserved for facility management.
      </PageHeader>
      <FreeFinder spaces={spaces} bookings={bookings.rows} onPick={setSpaceId} />
      <div className="mt-4 grid gap-4 lg:grid-cols-[260px_1fr]">
        <nav aria-label="Spaces" className="card max-h-[560px] overflow-auto p-2">
          {spaces.map((s) => (
            <button key={s.id} onClick={() => setSpaceId(s.id)} aria-current={space?.id === s.id}
              className={clsx('flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm', space?.id === s.id ? 'bg-forest text-white' : 'hover:bg-paper-2')}>
              <span>{s.name}</span>
              <span className="flex gap-1 text-[11px] opacity-80">{s.capacity && `${s.capacity}`}{s.accessible === false && ' · steps'}</span>
            </button>
          ))}
        </nav>
        {space && <Week space={space} bookings={bookings.rows.filter((b) => b.site_id === space.id)} canBook={can('space.book')} canClose={can('site.manage')} />}
      </div>
    </div>
  );
}

function FreeFinder({ spaces, bookings, onPick }: { spaces: Site[]; bookings: Booking[]; onPick: (id: string) => void }) {
  const next = new Date(); next.setMinutes(0, 0, 0); next.setHours(next.getHours() + 1);
  const [at, setAt] = useState(localInput(next));
  const [hours, setHours] = useState(1);
  const [size, setSize] = useState(30);
  const [stepFree, setStepFree] = useState(false);
  const a = Date.parse(at), z = a + hours * 3600e3;
  const free = spaces.filter((s) => (s.capacity ?? 0) >= size && (!stepFree || s.accessible) && !bookings.some((b) => b.site_id === s.id && overlaps(b, a, z)));
  return (
    <Section title="Find a free space">
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="From" htmlFor="ff-at"><input id="ff-at" type="datetime-local" className="input" value={at} onChange={(e) => setAt(e.target.value)} /></Field>
        <Field label="For" htmlFor="ff-h"><select id="ff-h" className="input" value={hours} onChange={(e) => setHours(Number(e.target.value))}>{[1, 2, 3].map((h) => <option key={h} value={h}>{h} hour{h > 1 ? 's' : ''}</option>)}</select></Field>
        <Field label="People" htmlFor="ff-n"><input id="ff-n" type="number" min={1} className="input" value={size} onChange={(e) => setSize(Number(e.target.value))} /></Field>
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={stepFree} onChange={(e) => setStepFree(e.target.checked)} /><Accessibility className="size-4" aria-hidden />Step-free access needed</label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2" aria-live="polite">
        {Number.isNaN(a) ? <span className="text-sm text-muted">Choose a time.</span> : free.length ? free.map((s) => <button key={s.id} className="btn btn-ghost btn-sm" onClick={() => onPick(s.id)}><Search className="size-3.5" aria-hidden />{s.name} · {s.capacity}</button>)
          : <span className="text-sm text-bad">No space fits. Try another time{stepFree ? ' — and note how few step-free rooms there are' : ''}.</span>}
      </div>
    </Section>
  );
}

function Week({ space, bookings, canBook, canClose }: { space: Site; bookings: Booking[]; canBook: boolean; canClose: boolean }) {
  const { backend, identity } = useData();
  const names = useNames();
  const { run, busy } = useAction();
  const [offset, setOffset] = useState(0);
  const start = monday(); start.setDate(start.getDate() + offset * 7);
  const slot = (d: number, h: number) => { const s = new Date(start); s.setDate(start.getDate() + d); s.setHours(h, 0, 0, 0); return s; };
  const at = (d: number, h: number) => { const s = slot(d, h).getTime(); return bookings.find((b) => overlaps(b, s, s + 3600e3)); };
  const [form, setForm] = useState<{ d: number; h: number } | null>(null);
  const [purpose, setPurpose] = useState('');
  const [len, setLen] = useState(1);
  const [kind, setKind] = useState<BookingKind>('teaching');
  const book = () => run(async () => {
    const s = slot(form!.d, form!.h);
    const e = new Date(s); e.setHours(s.getHours() + len);
    await backend.insert('space_bookings', { org_id: identity.orgId, site_id: space.id, starts_at: s.toISOString(), ends_at: e.toISOString(), purpose, kind });
    setForm(null); setPurpose('');
  }, kind === 'closure' ? 'Space closed for that time.' : 'Booked.');
  const affected = form && kind === 'closure' && space.essential;
  return (
    <Section title={space.name} aside={
      <div className="flex items-center gap-1">
        <button className="btn btn-ghost btn-sm" onClick={() => setOffset(offset - 1)} aria-label="Previous week">←</button>
        <span className="text-xs text-muted">Week of {start.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
        <button className="btn btn-ghost btn-sm" onClick={() => setOffset(offset + 1)} aria-label="Next week">→</button>
      </div>}>
      <div className="mb-2 flex flex-wrap gap-2 text-xs">{space.essential && <Chip tone="clay">essential for teaching</Chip>}{space.accessible === false ? <Chip tone="warn">not step-free</Chip> : space.accessible && <Chip tone="ok">step-free</Chip>}{space.capacity && <Chip>{space.capacity} seats</Chip>}</div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={`Timetable for ${space.name}`}>
        <table className="w-full min-w-[620px] border-separate border-spacing-1 text-xs">
          <thead><tr><th className="w-12" />{DAYS.map((d, i) => <th key={d} scope="col" className="font-semibold">{d} {slot(i, 8).getDate()}</th>)}</tr></thead>
          <tbody>
            {HOURS.map((h) => (
              <tr key={h}>
                <th scope="row" className="text-right font-normal text-muted num">{h}:00</th>
                {DAYS.map((_, d) => {
                  const b = at(d, h);
                  const past = slot(d, h).getTime() < Date.now();
                  if (b) {
                    const first = Date.parse(b.starts_at) >= slot(d, h).getTime();
                    return <td key={d} className={clsx('h-9 rounded-md px-1.5 align-top', KIND_CLASS[b.kind])} title={`${b.purpose} — ${names(b.booked_by)}`}>
                      {first && <div className="flex items-start justify-between gap-1"><span className="line-clamp-2 leading-tight">{b.purpose}</span>
                        {(b.booked_by === identity.userId || canClose) && !past && <button className="shrink-0" aria-label={`Cancel ${b.purpose}`} disabled={busy} onClick={() => run(() => backend.remove('space_bookings', b.id), 'Cancelled.')}><Trash2 className="size-3.5" aria-hidden /></button>}</div>}
                    </td>;
                  }
                  return <td key={d} className={clsx('h-9 rounded-md', past ? 'bg-paper-2/40' : 'bg-paper-2')}>
                    {canBook && !past && <button className="size-full rounded-md text-muted opacity-0 hover:bg-sky hover:opacity-100 focus:opacity-100" aria-label={`Book ${DAYS[d]} ${h}:00`} onClick={() => { setForm({ d, h }); setKind('teaching'); }}>+</button>}
                  </td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!canBook && <p className="mt-2 text-xs text-muted">Your role can see availability but not book. Teachers and facility management book spaces.</p>}
      {form && (
        <div className="mt-3 rounded-lg border border-line bg-paper p-3">
          <div className="mb-2 text-sm font-semibold">{DAYS[form.d]} {slot(form.d, form.h).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, {form.h}:00</div>
          <div className="grid gap-2 sm:grid-cols-[1fr_120px_160px_auto] sm:items-end">
            <Field label="Purpose" htmlFor="bk-p"><input id="bk-p" className="input" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="e.g. Practical: titration" /></Field>
            <Field label="Length" htmlFor="bk-l"><select id="bk-l" className="input" value={len} onChange={(e) => setLen(Number(e.target.value))}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} h</option>)}</select></Field>
            <Field label="Type" htmlFor="bk-k"><select id="bk-k" className="input" value={kind} onChange={(e) => setKind(e.target.value as BookingKind)}>
              <option value="teaching">Teaching</option><option value="lab">Lab session</option><option value="exam">Exam</option><option value="event">Event</option>
              {canClose && <><option value="maintenance">Maintenance</option><option value="closure">Closure</option></>}
            </select></Field>
            <div className="flex gap-2"><button className="btn btn-ghost" onClick={() => setForm(null)}>Cancel</button><button className="btn btn-primary" disabled={busy || purpose.trim().length < 2} onClick={book}>Save</button></div>
          </div>
          {affected && <p className="mt-2 text-xs text-bad">This space is essential for teaching. Check the protected-service floors before closing it, and record an alternative space for affected classes.</p>}
        </div>
      )}
    </Section>
  );
}
