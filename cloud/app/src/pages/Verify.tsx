import { useEffect, useState, type ReactNode } from 'react';
import { CheckCircle2, RotateCcw } from 'lucide-react';
import { useAction, useData, useNames, useTable } from '../data/context';
import type { Evidence } from '../data/types';
import { Chip, Denied, Empty, Loading, PageHeader, Section, inr, when } from '../ui/ui';
import { RESOURCE_LABEL } from './Evidence';

/** One queue of everything waiting for an independent check. */
export default function Verify() {
  const { can, identity } = useData();
  const issues = useTable('issue_board');
  const evidence = useTable('evidence');
  const projects = useTable('projects');
  const sites = useTable('sites');
  const audit = useTable('audit_log');
  const names = useNames();
  if (!can('issue.verify') && !can('evidence.verify') && !can('project.verify')) return <Denied what="Verification is done by independent verifiers, facility managers and administrators." />;
  if (issues.loading || evidence.loading || projects.loading) return <Loading />;
  const place = (id: string | null) => sites.rows.find((s) => s.id === id)?.name ?? '';
  const me = identity.userId;
  const qi = can('issue.verify') ? issues.rows.filter((i) => i.status === 'resolved') : [];
  const qe = can('evidence.verify') ? evidence.rows.filter((e) => e.status === 'confirmed') : [];
  const qp = can('project.verify') ? projects.rows.filter((p) => p.status === 'completed') : [];
  return (
    <div className="fade-in">
      <PageHeader kicker="Verification" title="Independent checks">
        Work is only counted when someone other than the person who did it has checked it. The server refuses a check by the resolver, uploader, confirmer or project owner, so this page just shows you why an item is not yours to check.
      </PageHeader>
      <div className="mb-4 flex flex-wrap gap-2 text-sm"><Chip tone={qi.length ? 'warn' : 'ok'}>{qi.length} repairs</Chip><Chip tone={qe.length ? 'warn' : 'ok'}>{qe.length} evidence items</Chip><Chip tone={qp.length ? 'warn' : 'ok'}>{qp.length} projects</Chip></div>
      <div className="space-y-4">
        {can('issue.verify') && <Section title="Repairs to check on site">
          {qi.length === 0 ? <Empty title="No repairs waiting" /> : qi.map((i) => (
            <Item key={i.id} title={i.title} meta={`${place(i.site_id)} · resolved by ${names(i.resolved_by)} · ${when(i.resolved_at)}`} conflict={i.resolved_by === me ? 'You resolved this repair.' : null}
              detail={<p className="rounded bg-sky p-2 text-xs">{i.resolution_note}</p>}
              act={(ok, note) => ['verify_issue', { p_issue: i.id, p_accept: ok, p_note: note }]} acceptLabel="Fixed" rejectLabel="Not fixed — reopen" />
          ))}
        </Section>}
        {can('evidence.verify') && <Section title="Evidence to check against the file">
          {qe.length === 0 ? <Empty title="No evidence waiting" /> : qe.map((e) => (
            <Item key={e.id} title={`${e.kind} · ${place(e.site_id) || 'no place'}`} meta={`uploaded by ${names(e.submitted_by)}, confirmed by ${names(e.confirmed_by)}`}
              conflict={e.submitted_by === me || e.confirmed_by === me ? 'You uploaded or confirmed this item.' : null}
              detail={<EvidencePeek ev={e} />} act={(ok, note) => ['verify_evidence', { p_evidence: e.id, p_accept: ok, p_note: note }]} acceptLabel="Matches the file" rejectLabel="Reject" />
          ))}
        </Section>}
        {can('project.verify') && <Section title="Completed projects">
          {qp.length === 0 ? <Empty title="No projects waiting" /> : qp.map((p) => (
            <Item key={p.id} title={p.title} meta={`${inr(p.budget_amount, { compact: true })} · completed by ${names(p.completed_by)}`} conflict={[p.completed_by, p.owner].includes(me) ? 'You completed or own this project.' : null}
              detail={<p className="text-xs">{p.completion_note}</p>} needNote act={(ok, note) => ['verify_project', { p_project: p.id, p_accept: ok, p_note: note }]} acceptLabel="Verified" rejectLabel="Return" />
          ))}
        </Section>}
        {can('audit.read') && <Section title="Recent activity (audit log)">
          <ul className="max-h-72 divide-y divide-line overflow-auto text-xs" tabIndex={0} aria-label="Audit log">
            {audit.rows.slice(0, 60).map((a) => <li key={a.id} className="py-1.5"><span className="text-muted">{when(a.at)}</span> · <b>{names(a.actor)}</b> · {a.action} {a.object_type} {a.summary && `— ${a.summary}`}</li>)}
          </ul>
        </Section>}
      </div>
    </div>
  );
}

type Act = (ok: boolean, note: string) => [string, Record<string, unknown>];
function Item({ title, meta, detail, conflict, act, acceptLabel, rejectLabel, needNote }: { title: string; meta: string; detail: ReactNode; conflict: string | null; act: Act; acceptLabel: string; rejectLabel: string; needNote?: boolean }) {
  const { backend } = useData();
  const { run, busy } = useAction();
  const [note, setNote] = useState('');
  const go = (ok: boolean) => { const [name, args] = act(ok, note); return run(() => backend.rpc(name as 'verify_issue', args as never), ok ? 'Verified.' : 'Sent back.'); };
  return (
    <article className="border-b border-line py-3 last:border-0">
      <div className="font-semibold">{title}</div>
      <div className="text-xs text-muted">{meta}</div>
      <div className="my-2">{detail}</div>
      {conflict ? <p className="text-xs text-amber">{conflict} Someone else must check it.</p> : (
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-[200px] flex-1 text-xs"><span className="sr-only">Note for {title}</span>
            <input className="input" placeholder={needNote ? 'What did you inspect? (required)' : 'Note (optional)'} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => go(false)}><RotateCcw className="size-4" aria-hidden />{rejectLabel}</button>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => go(true)}><CheckCircle2 className="size-4" aria-hidden />{acceptLabel}</button>
        </div>
      )}
    </article>
  );
}

function EvidencePeek({ ev }: { ev: Evidence }) {
  const { backend } = useData();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { let live = true; backend.fileUrl(ev).then((u) => live && setUrl(u)); return () => { live = false; }; }, [backend, ev]);
  const f = ev.fields as { resource?: keyof typeof RESOURCE_LABEL; value?: number | null; cost_inr?: number | null; period_start?: string; period_end?: string; quality?: string };
  return (
    <div className="flex flex-wrap gap-3 text-xs">
      {url && ev.mime.startsWith('image/') ? <img src={url} alt={`${ev.kind} being verified`} className="h-28 rounded border border-line object-cover" /> : url ? <a href={url} target="_blank" rel="noreferrer" className="underline">Open file</a> : <span className="text-muted">file unavailable</span>}
      {f.resource ? <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        <dt className="text-muted">Resource</dt><dd>{RESOURCE_LABEL[f.resource]}</dd>
        <dt className="text-muted">Period</dt><dd>{f.period_start} to {f.period_end}</dd>
        <dt className="text-muted">Reading</dt><dd className="num">{f.value ?? 'unavailable'} ({f.quality})</dd>
        <dt className="text-muted">Amount</dt><dd className="num">{inr(f.cost_inr ?? null)}</dd>
      </dl> : <span className="text-muted">No reading recorded from this item.</span>}
    </div>
  );
}
