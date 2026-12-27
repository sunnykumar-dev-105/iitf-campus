import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { Camera, CheckCircle2, RotateCcw, UserPlus, Wrench } from 'lucide-react';
import { useAction, useData, useNames, useTable } from '../data/context';
import { can, type Issue, type IssueCategory, type Site } from '../data/types';
import { captureEvidence } from '../data/evidence';
import { Chip, Empty, ErrorState, Field, Loading, PageHeader, Sheet, when, type Tone } from '../ui/ui';

const CATEGORIES: [IssueCategory, string][] = [['electrical', 'Electrical / lights / fans'], ['water', 'Water / leaks'], ['sanitation', 'Toilets'], ['accessibility', 'Access / ramps / lifts'], ['safety', 'Safety'], ['furniture', 'Furniture'], ['cleanliness', 'Cleanliness'], ['waste', 'Waste'], ['other', 'Something else']];
const STATUS_TONE: Record<Issue['status'], Tone> = { reported: 'clay', assigned: 'warn', reopened: 'bad', resolved: 'info', verified: 'ok', closed: 'neutral' };
const COLUMNS: { key: string; title: string; statuses: Issue['status'][] }[] = [
  { key: 'new', title: 'New', statuses: ['reported', 'reopened'] },
  { key: 'work', title: 'Being fixed', statuses: ['assigned'] },
  { key: 'check', title: 'Awaiting verification', statuses: ['resolved'] },
  { key: 'done', title: 'Verified', statuses: ['verified', 'closed'] },
];

export function ReportForm({ sites, onDone, presetSite }: { sites: Site[]; onDone: () => void; presetSite?: string }) {
  const { backend, identity } = useData();
  const { run, busy } = useAction();
  const places = sites.filter((s) => s.kind !== 'campus').sort((a, b) => a.path.localeCompare(b.path));
  const [f, setF] = useState({ site: presetSite ?? '', category: 'water' as IssueCategory, title: '', description: '', priority: 'normal' as Issue['priority'], confidential: false });
  const [photo, setPhoto] = useState<File | null>(null);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      let photoId: string | null = null;
      if (photo) photoId = (await captureEvidence(backend, identity.orgId, photo, 'photo', f.site || null)).id;
      await backend.insert('issues', { id: crypto.randomUUID(), org_id: identity.orgId, site_id: f.site, category: f.category, title: f.title, description: f.description, priority: f.priority, confidential: f.confidential, photo_id: photoId });
      onDone();
    }, backend.mode === 'cloud' && !navigator.onLine ? 'Saved on this device. It will be sent when you are back online.' : 'Reported. Facility staff can see it now.');
  };
  return (
    <form onSubmit={submit} className="grid gap-3">
      <Field label="Where?" htmlFor="r-site">
        <select id="r-site" className="input" required value={f.site} onChange={(e) => setF({ ...f, site: e.target.value })}>
          <option value="">Choose a building or room…</option>
          {places.map((s) => <option key={s.id} value={s.id}>{'\u00a0'.repeat((s.path.split('/').length - 3) * 3)}{s.name}</option>)}
        </select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="What kind of problem?" htmlFor="r-cat">
          <select id="r-cat" className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as IssueCategory })}>{CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </Field>
        <Field label="How urgent?" htmlFor="r-pri">
          <select id="r-pri" className="input" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as Issue['priority'] })}>
            <option value="low">Can wait (7 days)</option><option value="normal">Normal (3 days)</option><option value="high">Soon (24 h)</option><option value="urgent">Urgent / unsafe (4 h)</option>
          </select>
        </Field>
      </div>
      <Field label="Short title" htmlFor="r-title"><input id="r-title" className="input" required minLength={3} maxLength={200} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Tap leaking in second-floor washroom" /></Field>
      <Field label="Details (optional)" htmlFor="r-desc"><textarea id="r-desc" className="input" rows={3} maxLength={2000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      <Field label="Photo (optional)" hint="Taken with your camera on a phone. Large photos are reduced in your browser before upload." htmlFor="r-photo">
        <input id="r-photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="input" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
      </Field>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={f.confidential} onChange={(e) => setF({ ...f, confidential: e.target.checked })} className="mt-1" /><span>Keep my name hidden from other students and staff (management can still see it).</span></label>
      <div className="flex justify-end gap-2"><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Report problem'}</button></div>
    </form>
  );
}

export default function Care() {
  const { identity, backend, can: allowed } = useData();
  const issues = useTable('issue_board');
  const sites = useTable('sites');
  const members = useTable('memberships');
  const events = useTable('issue_events');
  const names = useNames();
  const [reporting, setReporting] = useState(false);
  const [open, setOpen] = useState<Issue | null>(null);
  const [filter, setFilter] = useState<'all' | 'mine' | 'assigned'>(allowed('issue.assign') || allowed('issue.verify') ? 'all' : allowed('issue.resolve') ? 'assigned' : 'mine');
  const siteName = useMemo(() => new Map(sites.rows.map((s) => [s.id, s.name])), [sites.rows]);
  const rows = issues.rows.filter((i) => filter === 'all' || (filter === 'mine' ? i.reporter === identity.userId : i.assignee === identity.userId));

  if (issues.loading) return <Loading />;
  if (issues.error) return <ErrorState message={issues.error} onRetry={issues.reload} />;
  const staffOnly = !allowed('issue.assign') && !allowed('issue.resolve') && !allowed('issue.verify');
  return (
    <div className="fade-in">
      <PageHeader kicker="Campus Care" title={staffOnly ? 'Report a problem and follow it' : 'Problems, repairs and verified fixes'}
        actions={<button className="btn btn-primary" onClick={() => setReporting(true)}><Camera className="size-4" aria-hidden />Report a problem</button>}>
        A repair counts as done only when someone other than the person who fixed it has checked it.
      </PageHeader>
      <div className="mb-4 flex flex-wrap gap-2" role="radiogroup" aria-label="Show">
        {([['all', 'Everything'], ['mine', 'Reported by me'], ['assigned', 'Assigned to me']] as const).filter(([k]) => k !== 'assigned' || allowed('issue.resolve')).map(([k, l]) => (
          <button key={k} role="radio" aria-checked={filter === k} className={clsx('btn btn-sm', filter === k ? 'btn-primary' : 'btn-ghost')} onClick={() => setFilter(k)}>{l}</button>
        ))}
      </div>
      {rows.length === 0 ? <Empty title="Nothing here">{filter === 'mine' ? 'Problems you report appear here with every step taken on them.' : 'No problems match this view.'}</Empty> : (
        <div className="grid gap-3 lg:grid-cols-4">
          {COLUMNS.map((c) => {
            const list = rows.filter((i) => c.statuses.includes(i.status));
            return (
              <section key={c.key} aria-label={c.title} className="rounded-[14px] bg-paper-2/70 p-2">
                <h2 className="flex items-center justify-between px-2 py-1 font-sans text-sm font-bold">{c.title}<span className="text-muted">{list.length}</span></h2>
                <ul className="space-y-2">
                  {list.map((i) => (
                    <li key={i.id}>
                      <button onClick={() => setOpen(i)} className="card w-full p-3 text-left hover:border-forest">
                        <div className="text-sm font-semibold leading-snug">{i.title}</div>
                        <div className="mt-1 text-xs text-muted">{siteName.get(i.site_id) ?? 'Unknown place'}</div>
                        <div className="mt-2 flex flex-wrap gap-1">
                          <Chip tone={STATUS_TONE[i.status]}>{i.status}</Chip>
                          {i.overdue && <Chip tone="bad">overdue</Chip>}
                          {i.priority === 'urgent' || i.priority === 'high' ? <Chip tone="warn">{i.priority}</Chip> : null}
                          {(i as any)._queued && <Chip tone="warn">on this device, not yet sent</Chip>}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      <Sheet open={reporting} onClose={() => setReporting(false)} title="Report a problem">
        <ReportForm sites={sites.rows} onDone={() => setReporting(false)} />
      </Sheet>
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.title ?? ''}>
        {open && <IssueDetail issue={issues.rows.find((x) => x.id === open.id) ?? open} place={siteName.get(open.site_id) ?? ''} names={names}
          resolvers={members.rows.filter((m) => can(m.roles, 'issue.resolve'))} events={events.rows.filter((e) => e.issue_id === open.id)} backend={backend} />}
      </Sheet>
    </div>
  );
}

function IssueDetail({ issue, place, names, resolvers, events, backend }: { issue: Issue; place: string; names: (id: string | null) => string; resolvers: { user_id: string; display_name: string }[]; events: { id: number; kind: string; note: string; at: string; actor: string | null }[]; backend: ReturnType<typeof useData>['backend'] }) {
  const { identity, can: allowed } = useData();
  const { run, busy } = useAction();
  const [note, setNote] = useState('');
  const [assignee, setAssignee] = useState(resolvers[0]?.user_id ?? '');
  const canAssign = allowed('issue.assign') && ['reported', 'assigned', 'reopened'].includes(issue.status);
  const canResolve = allowed('issue.resolve') && ['assigned', 'reopened'].includes(issue.status) && (issue.assignee === identity.userId || allowed('issue.assign'));
  const canVerify = allowed('issue.verify') && issue.status === 'resolved';
  const selfResolved = issue.resolved_by === identity.userId;
  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap gap-2"><Chip tone={STATUS_TONE[issue.status]}>{issue.status}</Chip><Chip>{issue.category}</Chip><Chip>{place}</Chip>{issue.overdue && <Chip tone="bad">overdue</Chip>}</div>
      {issue.description && <p>{issue.description}</p>}
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div><dt className="text-muted">Reported by</dt><dd>{issue.reporter ? names(issue.reporter) : issue.confidential ? 'Hidden (confidential)' : '—'}</dd></div>
        <div><dt className="text-muted">Due</dt><dd>{when(issue.due_at)}</dd></div>
        <div><dt className="text-muted">Assigned to</dt><dd>{names(issue.assignee)}</dd></div>
        <div><dt className="text-muted">Resolved by</dt><dd>{names(issue.resolved_by)}</dd></div>
      </dl>
      {issue.resolution_note && <div className="rounded-lg bg-sky p-3"><div className="text-xs font-semibold text-forest">What was done</div>{issue.resolution_note}</div>}
      <ol className="space-y-1 border-l-2 border-line pl-3 text-xs" aria-label="History">
        {events.map((e) => <li key={e.id}><span className="font-semibold">{e.kind}</span> · {when(e.at)} · {names(e.actor)}{e.note && <> — {e.note}</>}</li>)}
      </ol>
      {(canAssign || canResolve || canVerify) && <hr className="border-line" />}
      {canAssign && (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Assign to" htmlFor="as"><select id="as" className="input" value={assignee} onChange={(e) => setAssignee(e.target.value)}>{resolvers.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select></Field>
          <button className="btn btn-ghost" disabled={busy || !assignee} onClick={() => run(() => backend.rpc('assign_issue', { p_issue: issue.id, p_assignee: assignee, p_note: note }), 'Assigned.')}><UserPlus className="size-4" aria-hidden />Assign</button>
        </div>
      )}
      {(canResolve || canVerify) && <Field label={canVerify ? 'Verification note' : 'What did you do?'} htmlFor="nt" hint={canResolve ? 'At least 10 characters. The verifier will check this on site.' : undefined}><textarea id="nt" className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
      <div className="flex flex-wrap justify-end gap-2">
        {canResolve && <button className="btn btn-primary" disabled={busy} onClick={() => run(() => backend.rpc('resolve_issue', { p_issue: issue.id, p_note: note }), 'Marked resolved. Waiting for independent verification.')}><Wrench className="size-4" aria-hidden />Mark resolved</button>}
        {canVerify && (selfResolved
          ? <p className="text-xs text-amber">You resolved this yourself, so someone else must verify it.</p>
          : <>
              <button className="btn btn-ghost" disabled={busy} onClick={() => run(() => backend.rpc('verify_issue', { p_issue: issue.id, p_accept: false, p_note: note }), 'Reopened and sent back.')}><RotateCcw className="size-4" aria-hidden />Not fixed — reopen</button>
              <button className="btn btn-primary" disabled={busy} onClick={() => run(() => backend.rpc('verify_issue', { p_issue: issue.id, p_accept: true, p_note: note }), 'Verified.')}><CheckCircle2 className="size-4" aria-hidden />Verified on site</button>
            </>)}
      </div>
    </div>
  );
}
