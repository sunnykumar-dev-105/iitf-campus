import { Link, useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import { ArrowRight, Camera, CircleAlert, ShieldCheck, Sparkles, Wrench } from "lucide-react";
import { useGet } from "../lib/hooks";
import { useAuth } from "../lib/auth";
import { lakh, n } from "../lib/format";
import { Chart } from "../components/Chart";
import { Button, Card, Empty, ErrorState, LoadingBlock, Meter, PageHeader, Pill, Stat } from "../components/ui";

const URGENCY = { 3: "Urgent", 2: "Soon", 1: "Later" } as Record<number, string>;

export default function CommandCentre() {
  const { me, can, hasRole } = useAuth();
  const nav = useNavigate();
  const { data, isLoading, error, refetch } = useGet<any>("/command-centre/");
  if (isLoading) return <LoadingBlock rows={6} />;
  if (error) return <ErrorState error={error} retry={refetch} />;
  const c = data.cards;
  const first = me?.display_name.split(" ")[0];
  const months = Object.keys(c.environment?.kwh_by_month ?? {}).slice(-12);
  const studentLike = hasRole("student") && !hasRole("teacher", "admin");

  return (
    <div>
      <PageHeader
        eyebrow={new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
        title={`Good ${new Date().getHours() < 12 ? "morning" : new Date().getHours() < 17 ? "afternoon" : "evening"}, ${first}`}
        subtitle={data.actions.length ? `${data.actions.length} thing${data.actions.length > 1 ? "s" : ""} need your attention.` : "Nothing needs you right now."}
        actions={
          <>
            {can("care.report") && <Button icon={<Wrench size={16} />} onClick={() => nav("/care/new")}>Report a problem</Button>}
            {can("evidence.submit") && <Button variant="primary" icon={<Camera size={16} />} onClick={() => nav("/evidence/capture")}>Capture evidence</Button>}
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card title="What needs me" subtitle="Ordered by urgency. Each item says why it matters.">
          {data.actions.length === 0 ? (
            <Empty icon={<ShieldCheck size={22} />} title="All clear">No overdue work, pending approvals or failing protected services.</Empty>
          ) : (
            <ul className="divide-y divide-[var(--line)] -my-2">
              {data.actions.slice(0, 8).map((a: any, i: number) => (
                <motion.li key={i} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.03 }}>
                  <Link to={a.link} className="flex items-center gap-3 py-3 group">
                    <span className={`h-9 w-1.5 rounded-full ${a.urgency === 3 ? "bg-clay" : a.urgency === 2 ? "bg-amberleaf" : "bg-forest-400"}`} aria-hidden />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{a.title}</div>
                      <div className="text-[12.5px] text-muted truncate">{URGENCY[a.urgency]} · {a.why}</div>
                    </div>
                    <ArrowRight size={16} className="text-muted group-hover:translate-x-0.5 transition-transform" />
                  </Link>
                </motion.li>
              ))}
            </ul>
          )}
        </Card>
        <div className="grid gap-4">
          {c.mission_guard && (
            <Card title="MissionGuard" subtitle="Protected educational services" action={<Link to="/missionguard" className="text-[13px] text-forest-700 dark:text-forest-300">Open</Link>}>
              <div className="flex items-end gap-6">
                <div><div className="text-3xl font-semibold tnum">{c.mission_guard.pass}<span className="text-muted text-lg">/{c.mission_guard.pass + c.mission_guard.fail + c.mission_guard.unknown}</span></div><div className="text-[12px] text-muted">meeting minimum</div></div>
                <div className="flex flex-wrap gap-1.5 pb-1">
                  {c.mission_guard.fail > 0 && <Pill status="fail" label={`${c.mission_guard.fail} below minimum`} />}
                  {c.mission_guard.unknown > 0 && <Pill status="unknown" label={`${c.mission_guard.unknown} unknown`} />}
                </div>
              </div>
            </Card>
          )}
          {c.engage && (
            <Card title="Sustainability club" action={<Link to="/engage" className="text-[13px] text-forest-700 dark:text-forest-300">Open</Link>}>
              <div className="grid grid-cols-2 gap-3">
                <div><div className="text-2xl font-semibold tnum">{n(c.engage.my_verified_hours)}</div><div className="text-[12px] text-muted">your verified hours</div></div>
                <div><div className="text-2xl font-semibold tnum">{c.engage.missions_active}</div><div className="text-[12px] text-muted">open missions</div></div>
                {c.engage.to_review !== null && c.engage.to_review !== undefined && <div className="col-span-2"><Pill status={c.engage.to_review ? "pending" : "ok"} label={`${c.engage.to_review} contribution(s) to review`} /></div>}
              </div>
            </Card>
          )}
          {data.my_reports?.length > 0 && (
            <Card title="My reports">
              <ul className="space-y-2">
                {data.my_reports.map((r: any) => (
                  <li key={r.id}><Link to={`/care/${r.id}`} className="flex justify-between gap-2 text-sm hover:underline"><span className="truncate">{r.title}</span><span className="text-muted text-[12px] shrink-0">{r.status}</span></Link></li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
      {!studentLike && (
        <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Stat label="My open tasks" value={c.my_tasks.open} hint={c.my_tasks.overdue ? `${c.my_tasks.overdue} overdue` : "none overdue"} tone={c.my_tasks.overdue ? "bad" : undefined} onClick={() => nav("/projects?mine=1")} />
          {c.issues && <Stat label="Open campus issues" value={c.issues.open} hint={`${c.issues.overdue} past response time · ${c.issues.unassigned} unassigned`} tone={c.issues.overdue ? "warn" : undefined} onClick={() => nav("/care")} />}
          {c.evidence_to_verify !== undefined && <Stat label="Evidence to verify" value={c.evidence_to_verify} hint="confirmed by others" onClick={() => nav("/evidence?status=confirmed")} />}
          {c.funds && <Stat label="Capital reserved" value={lakh(c.funds.reserved)} hint={`of ${lakh(c.funds.budget)} budgeted`} onClick={() => nav("/finance")} />}
          {c.projects && !c.funds && <Stat label="Projects in progress" value={c.projects.in_progress} hint={`${c.projects.completed} awaiting verification`} onClick={() => nav("/projects")} />}
        </div>
      )}
      {c.environment && months.length > 0 && (
        <div className="mt-4 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <Card title="Grid electricity, last 12 months" subtitle="Confirmed and verified readings, pro-rated by day" action={<Link to="/environment" className="text-[13px] text-forest-700 dark:text-forest-300 mt-6">Details</Link>}>
            <Chart title="Grid electricity by month" unit="kWh" categories={months.map((m) => new Date(m + "-01").toLocaleDateString("en-IN", { month: "short" }))} series={[{ name: "Grid electricity", data: months.map((m) => c.environment.kwh_by_month[m]) }]} onSelect={() => nav("/environment")} />
          </Card>
          <Card title="Footprint" subtitle="Gross, before any offsets">
            <div className="text-4xl font-semibold tnum">{n(c.environment.t_co2e)} <span className="text-lg text-muted font-normal">tCO₂e</span></div>
            <p className="text-[12.5px] text-muted mt-1">Scope 1 and 2 from recorded activity × emission factors. Factors marked illustrative must be verified before external reporting.</p>
            {c.projects && (
              <div className="mt-5 space-y-3">
                <Meter label="Projects verified" value={c.projects.verified} max={Math.max(1, Object.values(c.projects).reduce((a: number, b: any) => a + b, 0) as number)} />
                <div className="text-[12.5px] text-muted flex items-center gap-1.5"><CircleAlert size={13} /> {c.projects.reopened} reopened after a failed result</div>
              </div>
            )}
          </Card>
        </div>
      )}
      {studentLike && (
        <Card className="mt-4" title="Ways to help this week">
          <div className="grid sm:grid-cols-3 gap-3">
            {[{ t: "Report a problem", d: "Leaks, lights left on, broken fixtures, access barriers.", to: "/care/new", icon: Wrench }, { t: "Join a green mission", d: "Teacher-verified activities count toward your portfolio.", to: "/engage", icon: Sparkles }, { t: "Learn and take a quiz", d: "Short lessons on energy, water and waste.", to: "/engage/learn", icon: ShieldCheck }].map((x) => (
              <Link key={x.t} to={x.to} className="rounded-2xl border border-line p-4 hover:border-forest-400 transition-colors">
                <x.icon size={20} className="text-forest-600 dark:text-forest-300" />
                <div className="mt-2 font-medium">{x.t}</div>
                <div className="text-[13px] text-muted">{x.d}</div>
              </Link>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
