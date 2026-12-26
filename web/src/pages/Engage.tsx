import { useState } from "react";
import { Route, Routes, NavLink, useParams, useNavigate } from "react-router-dom";
import Markdown from "react-markdown";
import { motion } from "motion/react";
import { Award, BookOpen, Camera, CheckCircle2, Lightbulb, Medal, Plus, Users, XCircle } from "lucide-react";
import { api, ApiError, fileUrl } from "../lib/api";
import { useAct, useGet, useList, post } from "../lib/hooks";
import { useAuth } from "../lib/auth";
import { enqueue, uuid } from "../lib/offline";
import { date, dateTime, money, n } from "../lib/format";
import { Button, Card, DataTable, Empty, ErrorState, Field, Input, LoadingBlock, Modal, PageHeader, Pill, Select, Stat, Textarea, cx, useToast } from "../components/ui";

export default function Engage() {
  const { can } = useAuth();
  const tabs = [["", "Missions"], ["clubs", "Clubs & teams"], ["learn", "Learn"], ["ideas", "Project ideas"], ["portfolio", "My portfolio"], ...(can("engage.supervise") ? [["review", "Review"]] : [])];
  return (
    <div>
      <PageHeader title="Student Sustainability" subtitle="Real activities, checked by teachers. Only verified contributions count. Student profiles are private by default." />
      <nav className="mb-5 flex gap-1 overflow-x-auto scrollbar-thin border-b border-line" aria-label="Engage sections">
        {tabs.map(([to, l]) => <NavLink key={to} to={`/engage${to ? `/${to}` : ""}`} end className={({ isActive }) => cx("shrink-0 px-3 py-2 text-sm", isActive ? "font-medium border-b-2 border-[var(--brand)]" : "text-muted")}>{l}</NavLink>)}
      </nav>
      <Routes>
        <Route index element={<Missions />} />
        <Route path="clubs" element={<Clubs />} />
        <Route path="learn" element={<Learn />} />
        <Route path="learn/:id" element={<Module />} />
        <Route path="ideas" element={<Ideas />} />
        <Route path="portfolio" element={<Portfolio />} />
        <Route path="review" element={<Review />} />
      </Routes>
    </div>
  );
}

function Missions() {
  const { can } = useAuth();
  const missions = useList<any>("/missions/?active=1");
  const events = useList<any>("/events/");
  const [doing, setDoing] = useState<any>(null);
  const [create, setCreate] = useState(false);
  const register = useAct((id: number) => post(`/events/${id}/register/`), { success: "Registered", invalidate: [["/events"]] });
  if (missions.isLoading) return <LoadingBlock />;
  if (missions.error) return <ErrorState error={missions.error} retry={missions.refetch} />;
  return (
    <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
      <div>
        <div className="flex items-center justify-between mb-3"><h2 className="text-lg font-semibold">Green missions</h2>{can("engage.supervise") && <Button size="sm" icon={<Plus size={14} />} onClick={() => setCreate(true)}>Mission</Button>}</div>
        <div className="grid sm:grid-cols-2 gap-3">
          {(missions.data ?? []).map((m, i) => (
            <motion.div key={m.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} className="surface p-4 flex flex-col">
              <div className="flex items-center justify-between"><span className="text-[11px] uppercase tracking-wider text-forest-600 dark:text-forest-300 font-semibold">{m.category}</span>{m.my_status && <Pill status={m.my_status} />}</div>
              <h3 className="mt-1 font-semibold">{m.title}</h3>
              <p className="text-[13px] text-muted mt-1 flex-1">{m.description}</p>
              <div className="mt-3 text-[12px] text-muted">{n(m.estimated_hours)} h · {m.evidence_required === "none" ? "teacher observation" : `${m.evidence_required} needed`}{m.club_name ? ` · ${m.club_name}` : ""}</div>
              {can("engage.participate") && <Button size="sm" variant="primary" className="mt-3 self-start" onClick={() => setDoing(m)}>I did this</Button>}
            </motion.div>
          ))}
          {(missions.data ?? []).length === 0 && <Empty title="No open missions">Teachers publish missions here.</Empty>}
        </div>
      </div>
      <Card title="Upcoming activities">
        {(events.data ?? []).length === 0 ? <p className="text-sm text-muted">No events scheduled.</p> : (
          <ul className="space-y-3">{events.data!.map((e) => (
            <li key={e.id} className="text-sm">
              <div className="font-medium">{e.title}</div>
              <div className="text-[12.5px] text-muted">{dateTime(e.starts_at)} · {e.registrations}{e.capacity ? `/${e.capacity}` : ""} registered</div>
              {e.registered ? <Pill status="ok" label="You are registered" className="mt-1" /> : <Button size="sm" className="mt-1" onClick={() => register.mutate(e.id)}>Register</Button>}
            </li>))}</ul>
        )}
      </Card>
      {doing && <Contribute mission={doing} onClose={() => setDoing(null)} />}
      {create && <NewMission onClose={() => setCreate(false)} />}
    </div>
  );
}

function Contribute({ mission, onClose }: { mission: any; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<any>({ hours: mission.estimated_hours, description: "" });
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const submit = async () => {
    setBusy(true);
    setErr("");
    const cu = uuid();
    const pcu = uuid();
    try {
      const evidence: number[] = [];
      if (photo) {
        const form = new FormData();
        form.append("file", photo);
        form.append("kind", "inspection_photo");
        form.append("client_uuid", pcu);
        evidence.push((await api<any>("/evidence/", { form })).id);
      }
      await api("/contributions/", { body: { mission: mission.id, ...f, evidence, client_uuid: cu } });
      toast("Submitted. Your teacher will review it.");
      onClose();
    } catch (e) {
      if ((e as ApiError).status === 0) {
        if (photo) await enqueue({ client_uuid: pcu, kind: "evidence", label: `Photo: ${mission.title}`, payload: {}, file: { name: photo.name, type: photo.type, data: photo, fields: { kind: "inspection_photo" } } });
        await enqueue({ client_uuid: cu, kind: "contribution", label: `Contribution: ${mission.title}`, payload: { mission: mission.id, ...f, evidence_refs: photo ? [pcu] : [] } });
        toast("Offline: saved and will be sent later.", "info");
        onClose();
      } else setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={mission.title} description="Describe what you actually did. A teacher checks it before it counts.">
      <div className="space-y-3">
        <Field label="What did you do?" id="cd"><Textarea id="cd" required value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Hours" id="ch"><Input id="ch" type="number" min={0.1} max={24} step={0.5} value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} /></Field>
          {mission.impact_unit && <Field label={mission.impact_unit} id="ci"><Input id="ci" type="number" min={0} onChange={(e) => setF({ ...f, impact_value: e.target.value })} /></Field>}
        </div>
        {mission.evidence_required !== "none" && (
          <label className="flex items-center gap-2 text-sm"><Camera size={16} /><input type="file" accept="image/*" capture="environment" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} aria-label="Evidence photo" /></label>
        )}
        <p className="text-[12px] text-muted">Avoid photographing other students' faces without their consent.</p>
        {err && <p role="alert" className="text-sm text-clay">{err}</p>}
        <div className="flex justify-end"><Button variant="primary" loading={busy} disabled={!f.description || (mission.evidence_required !== "none" && !photo)} onClick={submit}>Submit</Button></div>
      </div>
    </Modal>
  );
}

function NewMission({ onClose }: { onClose: () => void }) {
  const clubs = useList<any>("/clubs/");
  const [f, setF] = useState<any>({ category: "energy", evidence_required: "photo", estimated_hours: 1 });
  const save = useAct(() => post("/missions/", f), { success: "Mission published", invalidate: [["/missions"]], onSuccess: onClose });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value || null });
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="New green mission">
      <form className="grid grid-cols-2 gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <div className="col-span-2"><Field label="Title" id="mt"><Input id="mt" required onChange={set("title")} /></Field></div>
        <div className="col-span-2"><Field label="What students do" id="md"><Textarea id="md" required onChange={set("description")} /></Field></div>
        <Field label="Club" id="mc"><Select id="mc" onChange={set("club")}><option value="">Open to all</option>{(clubs.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Evidence" id="me"><Select id="me" value={f.evidence_required} onChange={set("evidence_required")}><option value="photo">Photo</option><option value="document">Document</option><option value="none">Teacher observation</option></Select></Field>
        <Field label="Hours" id="mh"><Input id="mh" type="number" min={0.5} step={0.5} value={f.estimated_hours} onChange={set("estimated_hours")} /></Field>
        <Field label="Impact unit" id="mu" hint="optional"><Input id="mu" placeholder="rooms audited" onChange={set("impact_unit")} /></Field>
        <div className="col-span-2 flex justify-end"><Button variant="primary" loading={save.isPending}>Publish</Button></div>
      </form>
    </Modal>
  );
}

function Clubs() {
  const { can, me } = useAuth();
  const clubs = useList<any>("/clubs/");
  const [open, setOpen] = useState<number | null>(null);
  const join = useAct((id: number) => post(`/clubs/${id}/join/`), { success: "Joined", invalidate: [["/clubs"]] });
  const leave = useAct((id: number) => post(`/clubs/${id}/leave/`), { success: "Left the club", invalidate: [["/clubs"]] });
  const members = useGet<any[]>(open ? `/clubs/${open}/members/` : null);
  const tasks = useList<any>(open ? `/tasks/?club=${open}` : null);
  const [create, setCreate] = useState(false);
  const addClub = useAct((name: string) => post("/clubs/", { name, supervisor: me?.id }), { success: "Club created", invalidate: [["/clubs"]], onSuccess: () => setCreate(false) });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3">
        {can("engage.supervise") && <Button size="sm" icon={<Plus size={14} />} onClick={() => setCreate(true)}>New club</Button>}
        {(clubs.data ?? []).map((c) => (
          <Card key={c.id} title={c.name} subtitle={`${c.member_count} members · supervised by ${c.supervisor_name ?? "—"}`} action={c.my_role ? <Pill status="ok" label={c.my_role === "lead" ? "Team lead" : "Member"} /> : null}>
            <p className="text-sm text-muted">{c.description}</p>
            <div className="mt-3 flex items-center gap-4 text-sm"><span><strong className="tnum">{c.team_impact.verified_contributions}</strong> verified contributions</span><span><strong className="tnum">{n(c.team_impact.verified_hours)}</strong> verified hours</span></div>
            <div className="mt-3 flex gap-2">
              {c.my_role ? <><Button size="sm" onClick={() => setOpen(c.id)} icon={<Users size={14} />}>Team board</Button><Button size="sm" variant="ghost" onClick={() => leave.mutate(c.id)}>Leave</Button></> : can("engage.participate") && <Button size="sm" variant="primary" onClick={() => join.mutate(c.id)}>Join</Button>}
              {can("engage.supervise") && !c.my_role && <Button size="sm" onClick={() => setOpen(c.id)}>Open</Button>}
            </div>
          </Card>
        ))}
      </div>
      {open && (
        <Card title="Team" subtitle="First names only. No contact details are shown to other students.">
          <ul className="flex flex-wrap gap-2 mb-4">{(members.data ?? []).map((m) => <li key={m.id} className="rounded-full bg-[var(--surface-2)] px-3 py-1 text-sm">{m.name}{m.role === "lead" && " · lead"}</li>)}</ul>
          <h3 className="font-semibold text-sm mb-2">Team tasks</h3>
          {(tasks.data ?? []).length === 0 ? <p className="text-sm text-muted">No team tasks yet.</p> : <ul className="space-y-1.5 text-sm">{tasks.data!.map((t) => <li key={t.id} className="flex justify-between"><span>{t.title}</span><Pill status={t.status} /></li>)}</ul>}
          <ClubTask club={open} />
        </Card>
      )}
      <Modal open={create} onOpenChange={setCreate} title="New club">
        <form onSubmit={(e) => { e.preventDefault(); addClub.mutate((e.target as any).name.value); }} className="flex gap-2"><Input name="name" required placeholder="Club name" aria-label="Club name" /><Button variant="primary">Create</Button></form>
      </Modal>
    </div>
  );
}

function ClubTask({ club }: { club: number }) {
  const [title, setTitle] = useState("");
  const add = useAct(() => post("/tasks/", { club, title }), { success: "Task added", invalidate: [[`/tasks/?club=${club}`]], onSuccess: () => setTitle("") });
  return (
    <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); title && add.mutate(undefined); }}>
      <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a team task (leads and teachers)" aria-label="New team task" /><Button>Add</Button>
    </form>
  );
}

function Learn() {
  const mods = useList<any>("/modules/");
  const nav = useNavigate();
  return (
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {(mods.data ?? []).map((m) => (
        <button key={m.id} onClick={() => nav(`/engage/learn/${m.id}`)} className="surface p-4 text-left hover:-translate-y-0.5 transition-transform">
          <BookOpen className="text-forest-600 dark:text-forest-300" size={20} />
          <div className="mt-2 font-semibold">{m.title}</div>
          <div className="text-[13px] text-muted">{m.summary}</div>
          <div className="mt-3">{m.my_best ? <Pill status={m.my_best.passed ? "pass" : "pending"} label={`Best score ${m.my_best.score_pct}%`} /> : m.quiz ? <span className="text-[12px] text-muted">Includes a short quiz</span> : null}</div>
        </button>
      ))}
      {(mods.data ?? []).length === 0 && <Empty title="No lessons yet" />}
    </div>
  );
}

function Module() {
  const { id } = useParams();
  const { data: m, isLoading } = useGet<any>(`/modules/${id}/`);
  const [hi, setHi] = useState(false);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [result, setResult] = useState<any>(null);
  const submit = useAct(() => post(`/modules/${id}/attempt/`, { answers }), { onSuccess: setResult, invalidate: [["/modules"]] });
  if (isLoading || !m) return <LoadingBlock />;
  return (
    <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
      <Card title={m.title} action={m.body_hi && <Button size="sm" variant="ghost" onClick={() => setHi(!hi)}>{hi ? "English" : "हिन्दी"}</Button>}>
        <div className="prose-calm text-[15px]"><Markdown>{hi ? m.body_hi : m.body}</Markdown></div>
      </Card>
      {m.quiz && (
        <Card title="Check your understanding" subtitle={`Pass mark ${m.quiz.pass_pct}%`}>
          <ol className="space-y-4">
            {m.quiz.questions.map((q: any, qi: number) => (
              <li key={qi}>
                <div className="text-sm font-medium mb-2">{qi + 1}. {q.q}</div>
                <div className="space-y-1.5" role="radiogroup" aria-label={q.q}>
                  {q.options.map((o: string, oi: number) => {
                    const fb = result?.feedback?.[qi];
                    return (
                      <button key={oi} role="radio" aria-checked={answers[qi] === oi} disabled={!!result} onClick={() => { const a = [...answers]; a[qi] = oi; setAnswers(a); }}
                        className={cx("w-full text-left rounded-xl border px-3 py-2 text-sm flex items-center gap-2", answers[qi] === oi ? "border-forest-600 bg-forest-50 dark:bg-forest-900/40" : "border-line", fb && fb.answer === oi && "border-forest-600", fb && answers[qi] === oi && !fb.correct && "border-clay bg-red-50 dark:bg-red-950/40")}>
                        {fb && fb.answer === oi ? <CheckCircle2 size={15} className="text-forest-600" /> : fb && answers[qi] === oi ? <XCircle size={15} className="text-clay" /> : null}{o}
                      </button>
                    );
                  })}
                </div>
                {result?.feedback?.[qi]?.explain && <p className="mt-1 text-[12.5px] text-muted">{result.feedback[qi].explain}</p>}
              </li>
            ))}
          </ol>
          {result ? <div className="mt-4"><Pill status={result.passed ? "pass" : "pending"} label={`${result.score_pct}% · ${result.passed ? "passed" : "try again"}`} /><Button size="sm" className="ml-2" onClick={() => { setResult(null); setAnswers([]); }}>Retry</Button></div>
            : <Button variant="primary" className="mt-4" disabled={answers.filter((a) => a !== undefined && a !== null).length !== m.quiz.questions.length} onClick={() => submit.mutate(undefined)}>Submit answers</Button>}
        </Card>
      )}
    </div>
  );
}

function Ideas() {
  const { can } = useAuth();
  const ideas = useList<any>("/proposals/");
  const clubs = useList<any>("/clubs/");
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<any>({});
  const create = useAct(async () => { const p: any = await post("/proposals/", f); return post(`/proposals/${p.id}/submit/`); }, { success: "Sent to your teacher", invalidate: [["/proposals"]], onSuccess: () => setOpen(false) });
  const review = useAct(({ id, decision, note }: any) => post(`/proposals/${id}/review/`, { decision, note }), { success: "Recorded", invalidate: [["/proposals"]] });
  const forward = useAct((id: number) => post(`/proposals/${id}/forward/`), { success: "Added to the Decision Studio as a draft candidate", invalidate: [["/proposals"]] });
  return (
    <div>
      {can("engage.participate") && <Button variant="primary" icon={<Lightbulb size={16} />} className="mb-4" onClick={() => setOpen(true)}>Propose a project</Button>}
      <div className="grid gap-3 md:grid-cols-2">
        {(ideas.data ?? []).map((p) => (
          <Card key={p.id} title={p.title} subtitle={`${p.author_name} · ${p.club_name ?? "no club"}`} action={<Pill status={p.status} />}>
            <p className="text-sm"><span className="font-medium">Problem: </span>{p.problem}</p>
            <p className="text-sm mt-1"><span className="font-medium">Idea: </span>{p.proposed_action}</p>
            {p.estimated_cost && <p className="text-[12.5px] text-muted mt-1">Estimated cost {money(p.estimated_cost)} (student estimate)</p>}
            {p.teacher_note && <p className="text-[13px] mt-2 rounded-lg bg-[var(--surface-2)] p-2">Teacher: {p.teacher_note}</p>}
            {can("engage.supervise") && p.status === "submitted" && <ReviewButtons onAct={(decision, note) => review.mutate({ id: p.id, decision, note })} options={[["return", "Return"], ["decline", "Decline"], ["endorse", "Endorse"]]} />}
            {can("decisions.model") && p.status === "endorsed" && <Button size="sm" className="mt-3" onClick={() => forward.mutate(p.id)}>Send to Decision Studio</Button>}
          </Card>
        ))}
      </div>
      <Modal open={open} onOpenChange={setOpen} title="Propose a campus project" description="Your teacher reviews it first. Endorsed ideas can be costed and planned by staff.">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); create.mutate(undefined); }}>
          <Field label="Title" id="it"><Input id="it" required onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="What problem did you notice?" id="ip"><Textarea id="ip" required onChange={(e) => setF({ ...f, problem: e.target.value })} /></Field>
          <Field label="What do you propose?" id="ia"><Textarea id="ia" required onChange={(e) => setF({ ...f, proposed_action: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Rough cost ₹" id="ic" hint="if known"><Input id="ic" type="number" min={0} onChange={(e) => setF({ ...f, estimated_cost: e.target.value || null })} /></Field>
            <Field label="Club" id="icl"><Select id="icl" onChange={(e) => setF({ ...f, club: e.target.value || null })}><option value="">—</option>{(clubs.data ?? []).filter((c) => c.my_role).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          </div>
          <div className="flex justify-end"><Button variant="primary" loading={create.isPending}>Submit</Button></div>
        </form>
      </Modal>
    </div>
  );
}

function ReviewButtons({ onAct, options }: { onAct: (d: string, note: string) => void; options: [string, string][] }) {
  const [note, setNote] = useState("");
  return (
    <div className="mt-3 space-y-2">
      <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Feedback for the student" aria-label="Feedback" />
      <div className="flex gap-2 justify-end">{options.map(([d, l]) => <Button key={d} size="sm" variant={d === "endorse" || d === "verify" ? "primary" : "secondary"} onClick={() => onAct(d, note)}>{l}</Button>)}</div>
    </div>
  );
}

function Portfolio() {
  const { data, isLoading } = useGet<any>("/engage/portfolio/");
  if (isLoading || !data) return <LoadingBlock />;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Verified hours" value={n(data.verified_hours)} />
        <Stat label="Verified contributions" value={data.verified_contributions} hint={`${data.pending} awaiting review`} />
        <Stat label="Lessons passed" value={data.quizzes_passed} />
        <Stat label="Certificates" value={data.certificates.length} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Certificates" subtitle="Issued by the institution for verified work. Share the code to let others check it.">
          {data.certificates.length === 0 ? <p className="text-sm text-muted">None yet. Certificates are issued for teacher-verified contributions.</p> : (
            <ul className="space-y-3">{data.certificates.map((c: any) => (
              <li key={c.id} className="rounded-2xl border border-forest-200 dark:border-forest-800 bg-gradient-to-br from-forest-50 to-transparent dark:from-forest-900/40 p-4">
                <div className="flex items-center gap-2"><Award size={18} className="text-forest-600" /><span className="font-semibold">{c.title}</span></div>
                <div className="text-[13px] text-muted mt-1">{n(c.verified_hours)} verified hours · issued by {c.issued_by_name} · {date(c.issued_at)}</div>
                <div className="text-[12px] mt-1">Check code <code className="font-mono">{c.code}</code> at <span className="font-mono">/verify/{c.code}</span></div>
              </li>))}</ul>
          )}
        </Card>
        <Card title="Teams and impact">
          {data.impact.length > 0 && <ul className="mb-3 space-y-1 text-sm">{data.impact.map((i: any) => <li key={i.impact_unit} className="flex items-center gap-2"><Medal size={14} className="text-amberleaf" /> {n(i.total)} {i.impact_unit} (verified)</li>)}</ul>}
          <ul className="space-y-2 text-sm">{data.teams.map((t: any) => <li key={t.id} className="flex justify-between"><span>{t.name}</span><span className="text-muted">{n(t.verified_hours)} team hours</span></li>)}</ul>
        </Card>
      </div>
      <Card title="My recent contributions">
        <DataTable rows={data.recent} rowKey={(r: any) => r.id} columns={[
          { key: "m", header: "Mission", cell: (r: any) => <div><div className="font-medium">{r.mission_title ?? "Contribution"}</div><div className="text-[12px] text-muted">{r.description}</div></div> },
          { key: "h", header: "Hours", cell: (r: any) => r.verified_hours ? `${r.verified_hours} verified` : `${r.hours} claimed` },
          { key: "s", header: "Status", cell: (r: any) => <Pill status={r.status} /> },
          { key: "n", header: "Teacher note", cell: (r: any) => <span className="text-[12.5px] text-muted">{r.note || "—"}</span>, mobileHidden: true },
        ]} />
      </Card>
    </div>
  );
}

function Review() {
  const pending = useList<any>("/contributions/?status=submitted");
  const [hours, setHours] = useState<Record<number, string>>({});
  const review = useAct(({ id, decision, note }: any) => post(`/contributions/${id}/review/`, { decision, note, verified_hours: hours[id] }), { success: "Review saved", invalidate: [["/contributions"]] });
  const verified = useList<any>("/contributions/?status=verified");
  const [cert, setCert] = useState<any>(null);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Contributions to review" subtitle="Verify only what you can confirm. You may verify fewer hours than claimed.">
        {(pending.data ?? []).length === 0 ? <Empty icon={<CheckCircle2 size={22} />} title="Nothing to review" /> : (
          <ul className="space-y-3">{pending.data!.map((c) => (
            <li key={c.id} className="rounded-xl border border-line p-3 text-sm">
              <div className="flex justify-between"><span className="font-medium">{c.student_name}</span><span className="text-muted text-[12px]">{dateTime(c.created_at)}</span></div>
              <div className="text-muted">{c.mission_title}</div>
              <p className="mt-1">{c.description}</p>
              <div className="mt-1 text-[12.5px]">{c.hours} h claimed{c.impact_value && ` · ${c.impact_value} ${c.impact_unit}`} · {c.evidence_ids.length} photo(s)</div>
              {c.evidence_ids.length > 0 && <div className="mt-2 flex gap-2">{c.evidence_ids.map((e: number) => <img key={e} src={fileUrl(e)} alt="Contribution evidence" className="h-16 w-16 rounded-lg object-cover" />)}</div>}
              <div className="mt-2 flex items-center gap-2"><label className="text-[12.5px]">Verified hours</label><Input className="w-20 h-8" type="number" step="0.5" defaultValue={c.hours} onChange={(e) => setHours({ ...hours, [c.id]: e.target.value })} /></div>
              <ReviewButtons onAct={(decision, note) => review.mutate({ id: c.id, decision, note })} options={[["changes_requested", "Ask for more"], ["reject", "Not accepted"], ["verify", "Verify"]]} />
            </li>))}</ul>
        )}
      </Card>
      <Card title="Recommend a certificate" subtitle="Certificates are issued by the principal and must cite verified work">
        <ul className="space-y-2 text-sm">{(verified.data ?? []).slice(0, 15).map((c) => <li key={c.id} className="flex justify-between gap-2"><span>{c.student_name} · {c.mission_title}</span><span className="text-muted">{c.verified_hours} h</span></li>)}</ul>
        <CertificateIssuer verified={verified.data ?? []} open={cert} setOpen={setCert} />
      </Card>
    </div>
  );
}

function CertificateIssuer({ verified, open, setOpen }: { verified: any[]; open: any; setOpen: (v: any) => void }) {
  const { can } = useAuth();
  const [f, setF] = useState<any>({ contributions: [] });
  const issue = useAct(() => post("/certificates/", f), { success: "Certificate issued", invalidate: [["/certificates"], ["/engage"]], onSuccess: () => setOpen(null) });
  if (!can("engage.certify")) return <p className="mt-3 text-[12.5px] text-muted">Only the principal or an administrator can issue certificates.</p>;
  const students = [...new Map(verified.map((c) => [c.created_by, c.student_name])).entries()];
  return (
    <>
      <Button className="mt-3" icon={<Award size={15} />} onClick={() => setOpen(true)}>Issue certificate</Button>
      <Modal open={!!open} onOpenChange={(o) => !o && setOpen(null)} title="Issue an institution certificate">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); issue.mutate(undefined); }}>
          <Field label="Student" id="cs"><Select id="cs" required onChange={(e) => setF({ ...f, recipient: Number(e.target.value), contributions: [] })}><option value="">Choose…</option>{students.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</Select></Field>
          <Field label="Title" id="ct"><Input id="ct" required onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <fieldset><legend className="text-[13px] font-medium mb-1">Verified contributions cited</legend>
            {verified.filter((c) => c.created_by === f.recipient).map((c) => (
              <label key={c.id} className="flex gap-2 text-sm"><input type="checkbox" onChange={(e) => setF({ ...f, contributions: e.target.checked ? [...f.contributions, c.id] : f.contributions.filter((x: number) => x !== c.id) })} />{c.mission_title} · {c.verified_hours} h</label>
            ))}
          </fieldset>
          <div className="flex justify-end"><Button variant="primary" disabled={!f.contributions.length} loading={issue.isPending}>Issue</Button></div>
        </form>
      </Modal>
    </>
  );
}
