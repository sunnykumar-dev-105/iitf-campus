import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import {
  CalendarDays, ChartGantt, CloudUpload, FileCheck, Flag, FlaskConical, Leaf, Map, Menu, Scale, Settings, ShieldCheck, Stamp, Sun, Wifi, WifiOff, Wrench,
} from 'lucide-react';
import { useData } from '../data/context';
import { ROLE_LABEL, type Role } from '../data/types';
import { LocalBackend } from '../data/local/localBackend';
import { SupabaseBackend } from '../data/cloud/supabaseBackend';
import { listQueue } from '../data/offlineQueue';
import { Sheet } from './ui';
import { InstallLinks } from './install';

export const NAV = {
  today: { to: '/', label: 'Today', icon: Sun },
  atlas: { to: '/atlas', label: 'Campus atlas', icon: Map },
  spaces: { to: '/spaces', label: 'Spaces', icon: CalendarDays },
  care: { to: '/care', label: 'Campus Care', icon: Wrench },
  evidence: { to: '/evidence', label: 'Evidence', icon: FileCheck },
  plan: { to: '/plan', label: 'Decision studio', icon: Scale },
  roadmap: { to: '/roadmap', label: 'Roadmap', icon: ChartGantt },
  missions: { to: '/missions', label: 'Missions', icon: Flag },
  performance: { to: '/performance', label: 'Performance', icon: Leaf },
  lab: { to: '/lab', label: 'Research lab', icon: FlaskConical },
  verify: { to: '/verify', label: 'Verification', icon: ShieldCheck },
  approvals: { to: '/approvals', label: 'Approvals', icon: Stamp },
  workspace: { to: '/workspace', label: 'Workspace', icon: Settings },
} as const;
type NavKey = keyof typeof NAV;

export const ROLE_NAV: Record<Role, NavKey[]> = {
  admin: ['today', 'atlas', 'plan', 'roadmap', 'performance', 'care', 'spaces', 'missions', 'evidence', 'verify', 'lab', 'workspace'],
  facility_manager: ['today', 'care', 'atlas', 'evidence', 'plan', 'roadmap', 'spaces', 'performance', 'lab', 'workspace'],
  facility_staff: ['today', 'care', 'evidence', 'atlas', 'roadmap', 'workspace'],
  teacher: ['today', 'spaces', 'missions', 'atlas', 'care', 'workspace'],
  student: ['today', 'missions', 'care', 'atlas', 'workspace'],
  finance: ['today', 'approvals', 'performance', 'roadmap', 'workspace'],
  verifier: ['today', 'verify', 'roadmap', 'performance', 'workspace'],
  researcher: ['today', 'lab', 'plan', 'atlas', 'performance', 'workspace'],
};

export function navFor(roles: Role[]): NavKey[] {
  const out: NavKey[] = [];
  for (const r of roles) for (const k of ROLE_NAV[r]) if (!out.includes(k)) out.push(k);
  return out;
}

function useOnline() {
  const [on, setOn] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const a = () => setOn(true), b = () => setOn(false);
    addEventListener('online', a); addEventListener('offline', b);
    return () => { removeEventListener('online', a); removeEventListener('offline', b); };
  }, []);
  return on;
}

function WorkspaceBadge() {
  const { backend, identity } = useData();
  const online = useOnline();
  const [queued, setQueued] = useState(0);
  const { version } = useData();
  useEffect(() => {
    if (!(backend instanceof SupabaseBackend)) return;
    const s = backend.scope();
    if (!s) return;
    let live = true;
    const tick = async () => { if (online) await backend.sync().catch(() => undefined); const q = await listQueue(s); if (live) setQueued(q.length); };
    tick();
    const t = setInterval(tick, 20000);
    return () => { live = false; clearInterval(t); };
  }, [backend, online, version]);
  if (backend instanceof LocalBackend) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="chip bg-clay-soft text-clay" title="Everything you do here is stored only in this browser. Nothing is sent to a server.">Demo campus · this browser only · fictional</span>
        {!online && <span className="chip bg-paper-2 text-muted"><WifiOff className="size-3" aria-hidden />offline — demo still works</span>}
        <a className="chip bg-paper-2 text-ink underline-offset-2 hover:underline" href={`${import.meta.env.BASE_URL}?signin`}>Sign in to a real workspace</a>
        <InstallLinks />
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="chip bg-sky text-forest">Cloud workspace · {(backend as SupabaseBackend).memberships.find((m) => m.org_id === identity.orgId)?.org_name}</span>
      {online ? <span className="chip bg-ok-soft text-ok"><Wifi className="size-3" aria-hidden />connected</span> : <span className="chip bg-amber-soft text-amber"><WifiOff className="size-3" aria-hidden />offline</span>}
      {queued > 0 && <NavLink to="/workspace" className="chip bg-amber-soft text-amber"><CloudUpload className="size-3" aria-hidden />{queued} not yet synced</NavLink>}
      <InstallLinks />
    </div>
  );
}

function PersonaSwitch() {
  const { backend, identity } = useData();
  if (!(backend instanceof LocalBackend)) return <span className="text-sm font-semibold">{identity.displayName} <span className="font-normal text-muted">· {identity.roles.map((r) => ROLE_LABEL[r]).join(', ')}</span></span>;
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="sr-only">Act as</span>
      <select className="input !w-auto !py-1.5" value={identity.userId} onChange={(e) => backend.setPersona(e.target.value)} aria-label="Act as a demo person">
        {backend.personas().map((p) => <option key={p.id} value={p.id}>{p.name} — {ROLE_LABEL[p.roles[0]]}</option>)}
      </select>
    </label>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { identity } = useData();
  const keys = navFor(identity.roles);
  const [more, setMore] = useState(false);
  const loc = useLocation();
  useEffect(() => setMore(false), [loc.pathname]);
  const primary = keys.slice(0, 4);
  return (
    <div className="min-h-full md:flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-card focus:p-2">Skip to content</a>
      <aside className="hidden w-60 shrink-0 border-r border-line bg-card md:flex md:flex-col" aria-label="Main navigation">
        <a href="/" className="flex items-center gap-2 px-5 py-4 font-serif text-lg font-semibold text-ink no-underline" title="Project website">
          <svg viewBox="0 0 32 32" className="size-7" aria-hidden><path d="M16 3c7 0 12 5 12 12 0 8-7 13-12 14C10 28 4 23 4 15 4 8 9 3 16 3Z" fill="#1f4d3a" /><path d="M9 22c4-1 9-5 11-13" stroke="#8fbf7a" strokeWidth="2.4" fill="none" strokeLinecap="round" /></svg>
          IITF Campus
        </a>
        <nav className="flex-1 space-y-0.5 px-3">
          {keys.map((k) => {
            const { to, label, icon: Icon } = NAV[k];
            return (
              <NavLink key={k} to={to} end={to === '/'} className={({ isActive }) => clsx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium', isActive ? 'bg-forest text-white' : 'text-ink hover:bg-paper-2')}>
                <Icon className="size-4" aria-hidden />{label}
              </NavLink>
            );
          })}
        </nav>
        <p className="px-5 py-4 text-[11px] leading-snug text-muted">Research software, v0.3 preview. Modelled results are labelled; nothing here is an official or endorsed system.</p>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 border-b border-line bg-paper/95 px-4 py-2.5 backdrop-blur md:px-8">
          <WorkspaceBadge />
          <PersonaSwitch />
        </header>
        <main id="main" className="mx-auto max-w-6xl px-4 pb-28 pt-5 md:px-8 md:pb-12">{children}</main>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-card md:hidden" aria-label="Main navigation">
        {primary.map((k) => {
          const { to, label, icon: Icon } = NAV[k];
          return (
            <NavLink key={k} to={to} end={to === '/'} className={({ isActive }) => clsx('flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium', isActive ? 'text-forest' : 'text-muted')}>
              <Icon className="size-5" aria-hidden /><span className="truncate">{label.split(' ')[0]}</span>
            </NavLink>
          );
        })}
        <button className="flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-muted" onClick={() => setMore(true)} aria-haspopup="dialog">
          <Menu className="size-5" aria-hidden />More
        </button>
      </nav>
      <Sheet open={more} onClose={() => setMore(false)} title="More">
        <div className="grid grid-cols-2 gap-2">
          {keys.slice(4).map((k) => {
            const { to, label, icon: Icon } = NAV[k];
            return <NavLink key={k} to={to} className="card flex items-center gap-2 p-3 text-sm font-medium"><Icon className="size-4" aria-hidden />{label}</NavLink>;
          })}
          <a href="/" className="card flex items-center gap-2 p-3 text-sm font-medium">Project website</a>
        </div>
      </Sheet>
    </div>
  );
}
