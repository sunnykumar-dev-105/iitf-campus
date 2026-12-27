import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { Accessibility, CalendarDays, Wrench, Zap } from 'lucide-react';
import { useTable } from '../data/context';
import type { Booking, Issue, Reading, ServiceRequirement, Site } from '../data/types';
import { Chip, Empty, ErrorState, Loading, PageHeader, Section, num } from '../ui/ui';
import { FloorMeter, MonthlyBars } from '../ui/charts';

type Layer = 'availability' | 'issues' | 'energy' | 'access';
const LAYERS: { id: Layer; label: string; icon: typeof Zap }[] = [
  { id: 'availability', label: 'Free spaces now', icon: CalendarDays },
  { id: 'issues', label: 'Open problems', icon: Wrench },
  { id: 'energy', label: 'Energy intensity', icon: Zap },
  { id: 'access', label: 'Access & protected services', icon: Accessibility },
];
const OPEN = ['reported', 'assigned', 'reopened'];

export function descendants(sites: Site[], root: Site) { return sites.filter((s) => s.path.startsWith(root.path) && s.id !== root.id); }
export function busyNow(bookings: Booking[], siteId: string, at = Date.now()) {
  return bookings.find((b) => b.site_id === siteId && Date.parse(b.starts_at) <= at && Date.parse(b.ends_at) > at) ?? null;
}
function lastMonthKwh(readings: Reading[], siteId: string) {
  const r = readings.filter((x) => x.site_id === siteId && x.resource === 'electricity_kwh' && x.value !== null).sort((a, b) => a.period_start.localeCompare(b.period_start));
  return r.length ? r[r.length - 1].value! : null;
}

interface Metrics { free: number; bookable: number; open: number; kwhPerM2: number | null; failing: number; accessible: boolean | null }

export default function Atlas() {
  const sites = useTable('sites');
  const bookings = useTable('space_bookings');
  const issues = useTable('issue_board');
  const readings = useTable('readings');
  const services = useTable('service_requirements');
  const [layer, setLayer] = useState<Layer>('availability');
  const [selected, setSelected] = useState<string | null>(null);

  const buildings = useMemo(() => sites.rows.filter((s) => s.geom && typeof s.geom.x === 'number'), [sites.rows]);
  const metrics = useMemo(() => {
    const m = new Map<string, Metrics>();
    for (const b of buildings) {
      const inside = [b, ...descendants(sites.rows, b)];
      const ids = new Set(inside.map((s) => s.id));
      const bookable = inside.filter((s) => s.bookable);
      const kwh = lastMonthKwh(readings.rows, b.id);
      m.set(b.id, {
        bookable: bookable.length,
        free: bookable.filter((s) => !busyNow(bookings.rows, s.id)).length,
        open: issues.rows.filter((i) => ids.has(i.site_id) && OPEN.includes(i.status)).length,
        kwhPerM2: kwh !== null && b.area_m2 ? kwh / Number(b.area_m2) : null,
        failing: services.rows.filter((r) => r.site_id && ids.has(r.site_id) && r.protected && (r.current_value ?? r.baseline ?? 0) < r.floor).length,
        accessible: b.accessible,
      });
    }
    return m;
  }, [buildings, sites.rows, bookings.rows, issues.rows, readings.rows, services.rows]);

  if (sites.loading) return <Loading label="Loading the campus plan…" />;
  if (sites.error) return <ErrorState message={sites.error} onRetry={sites.reload} />;
  if (!buildings.length) return <Empty title="No campus plan yet">Add buildings with plan positions in the workspace settings to see them here.</Empty>;

  const maxIntensity = Math.max(0.0001, ...[...metrics.values()].map((x) => x.kwhPerM2 ?? 0));
  const fill = (b: Site) => {
    const x = metrics.get(b.id)!;
    switch (layer) {
      case 'availability': return x.bookable === 0 ? '#efe9dc' : x.free === 0 ? '#f6e2d6' : x.free / x.bookable > 0.5 ? '#cfe7d6' : '#e9f1df';
      case 'issues': return x.open === 0 ? '#e9f1df' : x.open === 1 ? '#fbefd0' : '#f8dcd8';
      case 'energy': return x.kwhPerM2 === null ? '#efe9dc' : `rgba(149,63,28,${0.12 + 0.6 * (x.kwhPerM2 / maxIntensity)})`;
      case 'access': return x.failing > 0 ? '#f8dcd8' : x.accessible === false ? '#fbefd0' : x.accessible ? '#cfe7d6' : '#efe9dc';
    }
  };
  const badge = (b: Site) => {
    const x = metrics.get(b.id)!;
    switch (layer) {
      case 'availability': return x.bookable ? `${x.free}/${x.bookable} free` : '';
      case 'issues': return x.open ? `${x.open} open` : 'no open problems';
      case 'energy': return x.kwhPerM2 === null ? 'no meter' : `${x.kwhPerM2.toFixed(2)} kWh/m²`;
      case 'access': return x.failing ? `${x.failing} service below floor` : x.accessible === false ? 'not step-free' : x.accessible ? 'step-free' : '';
    }
  };
  const sel = buildings.find((b) => b.id === selected) ?? null;

  return (
    <div className="fade-in">
      <PageHeader kicker="Campus atlas" title="Where things stand, building by building">
        Choose a layer, then a building. Availability uses today's bookings; energy intensity uses the last month with a reading.
      </PageHeader>
      <div className="mb-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Map layer">
        {LAYERS.map(({ id, label, icon: Icon }) => (
          <button key={id} role="radio" aria-checked={layer === id} onClick={() => setLayer(id)}
            className={clsx('btn btn-sm', layer === id ? 'btn-primary' : 'btn-ghost')}><Icon className="size-4" aria-hidden />{label}</button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <div className="card overflow-hidden p-2">
          <svg viewBox="0 0 980 700" className="h-auto w-full" role="group" aria-label={`Campus plan, layer: ${LAYERS.find((l) => l.id === layer)!.label}`}>
            <rect width="980" height="700" fill="#e6efe7" rx="12" />
            <path d="M20 300 H960 M340 20 V690" stroke="#fffdf8" strokeWidth="26" />
            <path d="M20 300 H960 M340 20 V690" stroke="#ddd5c4" strokeWidth="2" strokeDasharray="8 10" />
            <text x="28" y="290" fontSize="12" fill="#56655b">Main walkway</text>
            {buildings.map((b) => {
              const g = b.geom as { x: number; y: number; w: number; h: number };
              const isSel = b.id === selected;
              return (
                <g key={b.id} className={clsx('plan-building', isSel && 'is-selected')} tabIndex={0} role="button" aria-pressed={isSel}
                  aria-label={`${b.name}: ${badge(b) || 'no data for this layer'}`}
                  onClick={() => setSelected(isSel ? null : b.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(isSel ? null : b.id); } }}>
                  <rect className="body" x={g.x} y={g.y} width={g.w} height={g.h} rx="10" fill={fill(b)} stroke="#1f4d3a" strokeWidth="1.5" />
                  <text x={g.x + 12} y={g.y + 24} fontSize={g.w < 80 ? 11 : 15} fontWeight="600" fill="#1d2a22">{g.w < 80 ? b.code : b.name}</text>
                  {g.w >= 80 && <text x={g.x + 12} y={g.y + 44} fontSize="13" fill="#56655b">{badge(b)}</text>}
                  {metrics.get(b.id)!.open > 0 && layer === 'issues' && <circle className="pulse-dot" cx={g.x + g.w - 16} cy={g.y + 16} r="7" fill="#a3261b" />}
                </g>
              );
            })}
          </svg>
          <Legend layer={layer} />
        </div>
        <div>{sel ? <BuildingPanel site={sel} sites={sites.rows} bookings={bookings.rows} issues={issues.rows} readings={readings.rows} services={services.rows} /> : <Empty title="Select a building">Tap a building on the plan (or focus it with Tab and press Enter) to see its rooms, problems, protected services and meters.</Empty>}</div>
      </div>
    </div>
  );
}

function Legend({ layer }: { layer: Layer }) {
  const items: Record<Layer, [string, string][]> = {
    availability: [['#cfe7d6', 'most spaces free'], ['#e9f1df', 'some free'], ['#f6e2d6', 'all in use'], ['#efe9dc', 'nothing bookable']],
    issues: [['#e9f1df', 'none open'], ['#fbefd0', 'one open'], ['#f8dcd8', 'several open']],
    energy: [['rgba(149,63,28,.15)', 'lower kWh/m²'], ['rgba(149,63,28,.7)', 'higher kWh/m²'], ['#efe9dc', 'no meter']],
    access: [['#cfe7d6', 'step-free'], ['#fbefd0', 'not step-free'], ['#f8dcd8', 'protected service below floor']],
  };
  return (
    <ul className="flex flex-wrap gap-3 px-2 py-2 text-xs text-muted" aria-label="Legend">
      {items[layer].map(([c, t]) => <li key={t} className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-sm border border-line" style={{ background: c }} />{t}</li>)}
    </ul>
  );
}

function BuildingPanel({ site, sites, bookings, issues, readings, services }: { site: Site; sites: Site[]; bookings: Booking[]; issues: Issue[]; readings: Reading[]; services: ServiceRequirement[] }) {
  const inside = [site, ...descendants(sites, site)];
  const ids = new Set(inside.map((s) => s.id));
  const rooms = inside.filter((s) => s.bookable);
  const open = issues.filter((i) => ids.has(i.site_id) && OPEN.includes(i.status));
  const svc = services.filter((r) => r.site_id && ids.has(r.site_id));
  const kwh = readings.filter((r) => r.site_id === site.id && r.resource === 'electricity_kwh').sort((a, b) => a.period_start.localeCompare(b.period_start));
  return (
    <div className="space-y-3 fade-in">
      <Section title={site.name} aside={site.accessible === false ? <Chip tone="warn">not step-free</Chip> : site.accessible ? <Chip tone="ok">step-free</Chip> : null}>
        <div className="text-sm text-muted">{[site.area_m2 && `${num(Number(site.area_m2))} m²`, site.capacity && `${site.capacity} people`].filter(Boolean).join(' · ') || 'No size recorded'}</div>
      </Section>
      {rooms.length > 0 && (
        <Section title="Spaces right now" aside={<Link to="/spaces" className="text-sm underline">Timetable</Link>}>
          <ul className="divide-y divide-line text-sm">
            {rooms.map((r) => {
              const b = busyNow(bookings, r.id);
              const next = bookings.filter((x) => x.site_id === r.id && Date.parse(x.starts_at) > Date.now()).sort((a, c) => a.starts_at.localeCompare(c.starts_at))[0];
              return (
                <li key={r.id} className="flex items-center justify-between gap-2 py-2">
                  <span>{r.name}{r.essential && <span className="ml-1 text-xs text-clay">· essential</span>}{r.accessible === false && <span className="ml-1 text-xs text-amber">· steps</span>}</span>
                  {b ? <Chip tone={b.kind === 'closure' || b.kind === 'maintenance' ? 'bad' : 'warn'}>{b.kind === 'closure' ? 'closed' : 'in use'} until {new Date(b.ends_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</Chip>
                    : <Chip tone="ok">free{next ? ` until ${new Date(next.starts_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : ''}</Chip>}
                </li>
              );
            })}
          </ul>
        </Section>
      )}
      {svc.length > 0 && (
        <Section title="Protected services">
          <ul className="space-y-3 text-sm">
            {svc.map((r) => {
              const v = Number(r.current_value ?? r.baseline ?? 0);
              return <li key={r.id}><div className="mb-1 flex justify-between gap-2"><span>{r.name}</span><span className={clsx('num', v < r.floor ? 'text-bad font-semibold' : 'text-muted')}>{num(v)} / floor {num(r.floor)} {r.unit}</span></div><FloorMeter value={v} floor={Number(r.floor)} max={Number(r.floor) * 1.5} label={r.name} /></li>;
            })}
          </ul>
        </Section>
      )}
      <Section title="Open problems" aside={<Link to="/care" className="text-sm underline">Campus Care</Link>}>
        {open.length ? <ul className="space-y-1.5 text-sm">{open.map((i) => <li key={i.id} className="flex justify-between gap-2"><span>{i.title}</span>{i.overdue ? <Chip tone="bad">overdue</Chip> : <Chip>{i.status}</Chip>}</li>)}</ul> : <p className="text-sm text-muted">None open.</p>}
      </Section>
      {kwh.length > 0 && <Section title="Electricity, last 12 months"><MonthlyBars title={`${site.name} electricity`} unit="kWh" points={kwh.slice(-12).map((r) => ({ label: new Date(r.period_start).toLocaleDateString('en-IN', { month: 'short' }), value: r.value === null ? null : Number(r.value), note: r.status }))} /></Section>}
    </div>
  );
}
