import { useState } from 'react';
import { Plus, Trophy, Users } from 'lucide-react';
import { useAction, useData, useNames, useTable } from '../data/context';
import { captureEvidence } from '../data/evidence';
import type { Mission, Submission, Task, Team } from '../data/types';
import { Chip, Empty, ErrorState, Field, Loading, PageHeader, Section, Sheet, dateOnly, when } from '../ui/ui';

const THEME_TONE = { energy: 'warn', water: 'info', waste: 'neutral', biodiversity: 'ok', accessibility: 'clay', awareness: 'neutral' } as const;

export default function Missions() {
  const { can, identity } = useData();
  const missions = useTable('missions');
  const teams = useTable('teams');
  const members = useTable('team_members');
  const subs = useTable('submissions');
  const names = useNames();
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  if (missions.loading) return <Loading />;
  if (missions.error) return <ErrorState message={missions.error} onRetry={missions.reload} />;
  const myTeams = new Set(members.rows.filter((m) => m.user_id === identity.userId).map((m) => m.team_id));
  const points = subs.rows.filter((s) => s.status === 'accepted' && myTeams.has(s.team_id)).reduce((a, s) => a + (s.awarded_points ?? 0), 0);
  const toReview = can('mission.manage') ? subs.rows.filter((s) => s.status === 'submitted' && s.submitted_by !== identity.userId) : [];
  const today = new Date().toISOString().slice(0, 10);
  const mission = missions.rows.find((m) => m.id === open);
  return (
    <div className="fade-in">
      <PageHeader kicker="Missions" title="Student missions on our own campus"
        actions={can('mission.manage') && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus className="size-4" aria-hidden />New mission</button>}>
        Teachers set real tasks on campus; teams of students do the work, submit what they found, and a teacher reviews it. Points are awarded only on review.
      </PageHeader>
      {can('mission.join') && (
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <div className="card p-4"><div className="text-xs font-semibold uppercase text-muted">My points</div><div className="mt-1 flex items-center gap-2 text-2xl font-semibold"><Trophy className="size-5 text-amber" aria-hidden />{points}</div><div className="text-xs text-muted">from reviewed work only</div></div>
          <div className="card p-4"><div className="text-xs font-semibold uppercase text-muted">My teams</div><div className="mt-1 text-2xl font-semibold">{myTeams.size}</div></div>
          <div className="card p-4"><div className="text-xs font-semibold uppercase text-muted">Submissions</div><div className="mt-1 text-2xl font-semibold">{subs.rows.filter((s) => myTeams.has(s.team_id)).length}</div></div>
        </div>
      )}
      {toReview.length > 0 && <Section title={`Waiting for your review (${toReview.length})`} className="mb-4">
        {toReview.map((s) => <Review key={s.id} sub={s} team={teams.rows.find((t) => t.id === s.team_id)} mission={missions.rows.find((m) => m.id === teams.rows.find((t) => t.id === s.team_id)?.mission_id)} author={names(s.submitted_by)} />)}
      </Section>}
      {missions.rows.length === 0 ? <Empty title="No missions yet">{can('mission.manage') ? 'Create one for your class.' : 'Your teachers will post missions here.'}</Empty> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {missions.rows.map((m) => {
            const mt = teams.rows.filter((t) => t.mission_id === m.id);
            const mine = mt.some((t) => myTeams.has(t.id));
            const ended = m.ends_on < today;
            return (
              <button key={m.id} className="card p-4 text-left transition hover:-translate-y-0.5 hover:shadow" onClick={() => setOpen(m.id)}>
                <div className="flex flex-wrap gap-1"><Chip tone={THEME_TONE[m.theme]}>{m.theme}</Chip><Chip>{m.points} points</Chip>{mine && <Chip tone="ok">your team</Chip>}{ended && <Chip tone="bad">ended</Chip>}</div>
                <h2 className="mt-2 text-lg font-semibold leading-snug">{m.title}</h2>
                <p className="mt-1 line-clamp-3 text-sm text-muted">{m.brief}</p>
                <div className="mt-2 flex items-center gap-3 text-xs text-muted"><span><Users className="mr-1 inline size-3" aria-hidden />{mt.length} teams</span><span>until {dateOnly(m.ends_on)}</span></div>
              </button>
            );
          })}
        </div>
      )}
      <Sheet open={!!mission} onClose={() => setOpen(null)} title={mission?.title ?? ''}>
        {mission && <MissionDetail mission={mission} teams={teams.rows.filter((t) => t.mission_id === mission.id)} myTeams={myTeams} />}
      </Sheet>
      <Sheet open={creating} onClose={() => setCreating(false)} title="New mission"><MissionForm onDone={() => setCreating(false)} /></Sheet>
    </div>
  );
}

function MissionForm({ onDone }: { onDone: () => void }) {
  const { backend, identity } = useData();
  const sites = useTable('sites');
  const { run, busy } = useAction();
  const inTwoWeeks = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
  const [f, setF] = useState({ title: '', brief: '', theme: 'energy' as Mission['theme'], site: '', points: '30', ends: inTwoWeeks, size: '4' });
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(async () => {
      await backend.insert('missions', { org_id: identity.orgId, title: f.title.trim(), brief: f.brief.trim(), theme: f.theme, site_id: f.site || null, points: Number(f.points), ends_on: f.ends, max_team_size: Number(f.size) });
      onDone();
    }, 'Mission posted.'); }}>
      <Field label="Title" htmlFor="m-t"><input id="m-t" className="input" required minLength={3} maxLength={160} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
      <Field label="What should students do?" htmlFor="m-b"><textarea id="m-b" className="input" rows={3} maxLength={2000} value={f.brief} onChange={(e) => setF({ ...f, brief: e.target.value })} /></Field>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Theme" htmlFor="m-th"><select id="m-th" className="input" value={f.theme} onChange={(e) => setF({ ...f, theme: e.target.value as Mission['theme'] })}>{Object.keys(THEME_TONE).map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Place (optional)" htmlFor="m-s"><select id="m-s" className="input" value={f.site} onChange={(e) => setF({ ...f, site: e.target.value })}><option value="">Whole campus</option>{sites.rows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Points (0–500)" htmlFor="m-p"><input id="m-p" type="number" min={0} max={500} className="input" value={f.points} onChange={(e) => setF({ ...f, points: e.target.value })} /></Field>
        <Field label="Team size (1–12)" htmlFor="m-z"><input id="m-z" type="number" min={1} max={12} className="input" value={f.size} onChange={(e) => setF({ ...f, size: e.target.value })} /></Field>
        <Field label="Ends on" htmlFor="m-e"><input id="m-e" type="date" className="input" min={new Date().toISOString().slice(0, 10)} value={f.ends} onChange={(e) => setF({ ...f, ends: e.target.value })} /></Field>
      </div>
      <div className="flex justify-end"><button className="btn btn-primary" disabled={busy}>Post mission</button></div>
    </form>
  );
}

function MissionDetail({ mission, teams, myTeams }: { mission: Mission; teams: Team[]; myTeams: Set<string> }) {
  const { backend, identity, can } = useData();
  const members = useTable('team_members');
  const names = useNames();
  const { run, busy } = useAction();
  const [name, setName] = useState('');
  const mine = teams.find((t) => myTeams.has(t.id));
  const ended = mission.ends_on < new Date().toISOString().slice(0, 10);
  const count = (id: string) => members.rows.filter((m) => m.team_id === id).length;
  return (
    <div className="space-y-4 text-sm">
      <p>{mission.brief}</p>
      <div className="flex flex-wrap gap-2 text-xs"><Chip>{mission.points} points</Chip><Chip>teams of up to {mission.max_team_size}</Chip><Chip>{dateOnly(mission.starts_on)} – {dateOnly(mission.ends_on)}</Chip></div>
      {mine ? <TeamBoard team={mine} mission={mission} /> : (
        <>
          <h3 className="font-semibold">Teams</h3>
          {teams.length === 0 && <p className="text-muted">No teams yet.</p>}
          <ul className="divide-y divide-line">
            {teams.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 py-2">
                <span>{t.name} <span className="text-xs text-muted">· {members.rows.filter((m) => m.team_id === t.id).map((m) => names(m.user_id)).join(', ') || 'no members'}</span></span>
                {can('mission.join') && !ended && (count(t.id) < mission.max_team_size
                  ? <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => backend.rpc('join_team', { p_team: t.id }), `You joined ${t.name}.`)}>Join</button>
                  : <Chip>full</Chip>)}
              </li>
            ))}
          </ul>
          {can('mission.join') && !ended && (
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(async () => {
              const id = crypto.randomUUID();
              await backend.insert('teams', { id, org_id: identity.orgId, mission_id: mission.id, name: name.trim() });
              await backend.rpc('join_team', { p_team: id });
              setName('');
            }, 'Team created. You are its first member.'); }}>
              <Field label="Start a new team" htmlFor="tm-n"><input id="tm-n" className="input" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <button className="btn btn-primary" disabled={busy}>Create and join</button>
            </form>
          )}
          {ended && <p className="text-xs text-muted">This mission has ended; teams can no longer be joined.</p>}
        </>
      )}
    </div>
  );
}

const COLS: { key: Task['status']; label: string }[] = [{ key: 'todo', label: 'To do' }, { key: 'doing', label: 'Doing' }, { key: 'done', label: 'Done' }];

function TeamBoard({ team, mission }: { team: Team; mission: Mission }) {
  const { backend, identity } = useData();
  const tasks = useTable('tasks');
  const subs = useTable('submissions');
  const members = useTable('team_members');
  const names = useNames();
  const { run, busy } = useAction();
  const [title, setTitle] = useState('');
  const [s, setS] = useState({ summary: '', value: '', unit: '', photo: null as File | null });
  const mine = tasks.rows.filter((t) => t.team_id === team.id);
  return (
    <div className="space-y-4">
      <div><h3 className="font-semibold">{team.name}</h3><p className="text-xs text-muted">{members.rows.filter((m) => m.team_id === team.id).map((m) => names(m.user_id)).join(', ')}</p></div>
      <div className="grid gap-2 sm:grid-cols-3">
        {COLS.map((c) => (
          <section key={c.key} className="rounded-lg bg-paper-2 p-2" aria-label={c.label}>
            <h4 className="mb-1 text-xs font-bold uppercase text-muted">{c.label}</h4>
            <ul className="space-y-1">
              {mine.filter((t) => t.status === c.key).map((t) => (
                <li key={t.id} className="rounded bg-card p-2 text-xs">
                  {t.title}
                  <label className="mt-1 block"><span className="sr-only">Status of {t.title}</span>
                    <select className="input !py-1 text-xs" value={t.status} disabled={busy} onChange={(e) => run(() => backend.rpc('set_task_status', { p_task: t.id, p_status: e.target.value as Task['status'] }))}>
                      {COLS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                    </select></label>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); run(async () => { await backend.insert('tasks', { org_id: identity.orgId, team_id: team.id, title: title.trim() }); setTitle(''); }); }}>
        <label className="flex-1"><span className="sr-only">New task</span><input className="input" placeholder="Add a task" required minLength={2} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <button className="btn btn-ghost" disabled={busy}>Add</button>
      </form>
      <h3 className="font-semibold">Submissions</h3>
      <ul className="space-y-2">
        {subs.rows.filter((x) => x.team_id === team.id).map((x) => (
          <li key={x.id} className="rounded-lg border border-line p-2 text-xs">
            <div className="flex flex-wrap justify-between gap-2"><span>{names(x.submitted_by)} · {when(x.created_at)}</span><Chip tone={x.status === 'accepted' ? 'ok' : x.status === 'returned' ? 'bad' : 'warn'}>{x.status}{x.awarded_points != null ? ` · ${x.awarded_points} pts` : ''}</Chip></div>
            <p className="mt-1">{x.summary}</p>{x.feedback && <p className="mt-1 text-muted">Teacher: {x.feedback}</p>}
          </li>
        ))}
      </ul>
      <form className="space-y-2 rounded-lg border border-line p-3" onSubmit={(e) => { e.preventDefault(); run(async () => {
        let evidenceId: string | null = null;
        if (s.photo) evidenceId = (await captureEvidence(backend, identity.orgId, s.photo, 'photo', mission.site_id)).id;
        await backend.insert('submissions', { id: crypto.randomUUID(), org_id: identity.orgId, team_id: team.id, summary: s.summary.trim(), evidence_id: evidenceId, measured_value: s.value === '' ? null : Number(s.value), measured_unit: s.unit });
        setS({ summary: '', value: '', unit: '', photo: null });
      }, backend.mode === 'cloud' ? 'Submitted (sent when online).' : 'Submitted for review.'); }}>
        <Field label="What did you find?" htmlFor="sb-s" hint="At least 10 characters."><textarea id="sb-s" className="input" rows={2} required minLength={10} value={s.summary} onChange={(e) => setS({ ...s, summary: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Measured value (optional)" htmlFor="sb-v"><input id="sb-v" inputMode="decimal" className="input" value={s.value} onChange={(e) => setS({ ...s, value: e.target.value.replace(/[^\d.]/g, '') })} /></Field>
          <Field label="Unit" htmlFor="sb-u"><input id="sb-u" className="input" placeholder="rooms, litres…" value={s.unit} onChange={(e) => setS({ ...s, unit: e.target.value })} /></Field>
        </div>
        <Field label="Photo (optional)" htmlFor="sb-p"><input id="sb-p" type="file" accept="image/*" capture="environment" className="input" onChange={(e) => setS({ ...s, photo: e.target.files?.[0] ?? null })} /></Field>
        <div className="flex justify-end"><button className="btn btn-primary" disabled={busy}>Submit for review</button></div>
      </form>
    </div>
  );
}

function Review({ sub, team, mission, author }: { sub: Submission; team?: Team; mission?: Mission; author: string }) {
  const { backend } = useData();
  const { run, busy } = useAction();
  const [fb, setFb] = useState('');
  const [pts, setPts] = useState(String(mission?.points ?? 0));
  return (
    <article className="border-b border-line py-3 text-sm last:border-0">
      <div className="text-xs text-muted">{mission?.title} · {team?.name} · {author}</div>
      <p className="my-1">{sub.summary}{sub.measured_value != null && <b> ({sub.measured_value} {sub.measured_unit})</b>}</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-[200px] flex-1"><span className="sr-only">Feedback</span><input className="input" placeholder="Feedback for the team" value={fb} onChange={(e) => setFb(e.target.value)} /></label>
        <label className="w-24"><span className="sr-only">Points</span><input type="number" min={0} max={mission?.points ?? 0} className="input" value={pts} onChange={(e) => setPts(e.target.value)} aria-label={`Points, at most ${mission?.points ?? 0}`} /></label>
        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => backend.rpc('review_submission', { p_submission: sub.id, p_accept: false, p_feedback: fb }), 'Returned to the team.')}>Return</button>
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => backend.rpc('review_submission', { p_submission: sub.id, p_accept: true, p_feedback: fb, p_points: Number(pts) }), 'Accepted.')}>Accept</button>
      </div>
    </article>
  );
}
