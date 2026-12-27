import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Megaphone } from 'lucide-react';
import { useData, useTable } from '../data/context';
import { ROLE_LABEL } from '../data/types';
import { Chip, PageHeader, Sheet, inr, when } from '../ui/ui';
import { ReportForm } from './Care';

function Card({ title, count, to, children, tone }: { title: string; count?: number; to: string; children?: ReactNode; tone?: 'warn' | 'bad' | 'ok' }) {
  return (
    <Link to={to} className="card group flex flex-col gap-2 p-4 text-ink no-underline transition hover:-translate-y-0.5 hover:shadow">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-base font-semibold leading-snug">{title}</h2>
        {count !== undefined && <Chip tone={count ? tone ?? 'warn' : 'ok'}>{count}</Chip>}
      </div>
      {children && <div className="text-sm text-muted">{children}</div>}
      <span className="mt-auto inline-flex items-center gap-1 text-xs font-semibold text-forest">Open <ArrowRight className="size-3 transition group-hover:translate-x-0.5" aria-hidden /></span>
    </Link>
  );
}

export default function Today() {
  const { identity, can, backend } = useData();
  const issues = useTable('issue_board');
  const evidence = useTable('evidence');
  const plans = useTable('plans');
  const projects = useTable('projects');
  const bookings = useTable('space_bookings');
  const sites = useTable('sites');
  const tasks = useTable('tasks');
  const members = useTable('team_members');
  const subs = useTable('submissions');
  const missions = useTable('missions');
  const budgets = useTable('budgets');
  const reservations = useTable('budget_reservations');
  const [reporting, setReporting] = useState(false);
  const me = identity.userId;
  const place = (id: string) => sites.rows.find((s) => s.id === id)?.name ?? '';
  const myIssues = issues.rows.filter((i) => i.assignee === me && ['assigned', 'reopened'].includes(i.status));
  const unassigned = issues.rows.filter((i) => ['reported', 'reopened'].includes(i.status) && !i.assignee);
  const overdue = issues.rows.filter((i) => i.overdue && !['verified', 'closed'].includes(i.status));
  const myReports = issues.rows.filter((i) => i.reporter === me);
  const myTeams = new Set(members.rows.filter((m) => m.user_id === me).map((m) => m.team_id));
  const myTasks = tasks.rows.filter((t) => myTeams.has(t.team_id) && t.status !== 'done');
  const upcoming = bookings.rows.filter((b) => b.booked_by === me && Date.parse(b.ends_at) > Date.now()).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const verifyCount = (can('issue.verify') ? issues.rows.filter((i) => i.status === 'resolved' && i.resolved_by !== me).length : 0)
    + (can('evidence.verify') ? evidence.rows.filter((e) => e.status === 'confirmed' && e.submitted_by !== me && e.confirmed_by !== me).length : 0)
    + (can('project.verify') ? projects.rows.filter((p) => p.status === 'completed' && p.completed_by !== me && p.owner !== me).length : 0);
  const reserved = reservations.rows.reduce((a, r) => a + Number(r.amount), 0);
  const hour = new Date().getHours();
  return (
    <div className="fade-in">
      <PageHeader kicker={identity.roles.map((r) => ROLE_LABEL[r]).join(' · ')} title={`Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${identity.displayName.split(' ')[0]}`}
        actions={<button className="btn btn-primary" onClick={() => setReporting(true)}><Megaphone className="size-4" aria-hidden />Report a problem</button>}>
        {backend.mode === 'demo' ? 'You are in the fictional Riverbend demo campus. Switch person (top right) to see the same campus through another role.' : 'Here is what needs you today.'}
      </PageHeader>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {can('issue.resolve') && <Card title="Repairs assigned to you" count={myIssues.length} to="/care">{myIssues.slice(0, 3).map((i) => <div key={i.id} className="truncate">{i.title} · {place(i.site_id)}{i.overdue && <span className="text-bad"> · overdue</span>}</div>)}</Card>}
        {can('issue.assign') && <Card title="New reports to assign" count={unassigned.length} to="/care">{overdue.length > 0 && <span className="text-bad">{overdue.length} overdue across campus</span>}</Card>}
        {can('evidence.confirm') && <Card title="Evidence to confirm" count={evidence.rows.filter((e) => e.status === 'uploaded').length} to="/evidence">Check OCR suggestions against the file.</Card>}
        {(can('issue.verify') || can('evidence.verify') || can('project.verify')) && <Card title="Waiting for your independent check" count={verifyCount} to="/verify" />}
        {can('plan.approve') && <Card title="Plans awaiting a decision" count={plans.rows.filter((p) => p.status === 'submitted' && p.submitted_by !== me).length} to="/approvals">
          {budgets.rows.length > 0 && `${inr(budgets.rows.reduce((a, b) => a + Number(b.amount), 0) - reserved, { compact: true })} unreserved`}</Card>}
        {can('plan.create') && <Card title="Decision studio" to="/plan">{plans.rows.filter((p) => p.submitted_by === me && p.status === 'submitted').length} of your plans waiting for approval.</Card>}
        {(can('project.manage') || can('project.complete')) && <Card title="Projects in progress" count={projects.rows.filter((p) => ['planned', 'in_progress', 'returned'].includes(p.status)).length} to="/roadmap" tone="ok" />}
        {can('mission.join') && <Card title="Your mission tasks" count={myTasks.length} to="/missions">{myTasks.slice(0, 3).map((t) => <div key={t.id} className="truncate">{t.title}</div>)}{myTeams.size === 0 && `${missions.rows.length} missions open to join.`}</Card>}
        {can('mission.manage') && <Card title="Submissions to review" count={subs.rows.filter((s) => s.status === 'submitted' && s.submitted_by !== me).length} to="/missions" />}
        {can('space.book') && <Card title="Your next bookings" to="/spaces">{upcoming.length === 0 ? 'Nothing booked.' : upcoming.slice(0, 3).map((b) => <div key={b.id} className="truncate">{when(b.starts_at)} · {place(b.site_id)}</div>)}</Card>}
        <Card title="Problems you reported" to="/care">{myReports.length === 0 ? 'None yet.' : `${myReports.filter((i) => i.status === 'verified').length} of ${myReports.length} fixed and verified.`}</Card>
      </div>
      <Sheet open={reporting} onClose={() => setReporting(false)} title="Report a problem"><ReportForm sites={sites.rows} onDone={() => setReporting(false)} /></Sheet>
    </div>
  );
}
