import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { motion } from "motion/react";
import { Accessibility, Droplets, Pencil, Plus, ShieldAlert, Wrench, Zap } from "lucide-react";
import { useAct, useGet, useList, patch, post } from "../lib/hooks";
import { useAuth } from "../lib/auth";
import { n } from "../lib/format";
import { Button, Card, Drawer, Empty, ErrorState, Field, Input, LoadingBlock, Modal, PageHeader, Pill, QualityTag, Select, cx } from "../components/ui";

const LAYERS = [
  { key: "kwh", label: "Electricity", icon: Zap, unit: "kWh/yr" },
  { key: "water_kl", label: "Water", icon: Droplets, unit: "kL/yr" },
  { key: "open_issues", label: "Open issues", icon: Wrench, unit: "issues" },
  { key: "assets_faulty", label: "Maintenance", icon: Wrench, unit: "faulty assets" },
  { key: "accessible", label: "Accessibility", icon: Accessibility, unit: "" },
  { key: "service_fail", label: "Protected services", icon: ShieldAlert, unit: "below minimum" },
] as const;

// Sequential single-hue ramp (forest), light to dark, for magnitude layers.
const RAMP = ["#eef5eb", "#cfe3c6", "#9cc48e", "#5f9a55", "#2f6f3f", "#174a2a"];

export default function Explorer() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [layer, setLayer] = useState<(typeof LAYERS)[number]["key"]>("kwh");
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const sites = useList<any>("/sites/?page_size=500");
  const layers = useGet<Record<string, any>>("/sites/layers/");
  const selected = params.get("site");
  const panel = useGet<any>(selected ? `/sites/${selected}/detail_panel/` : null);

  const plan = useMemo(() => (sites.data ?? []).filter((s) => s.layout && s.layout.w && s.depth === 1), [sites.data]);
  const max = useMemo(() => Math.max(1, ...plan.map((s) => Number(layers.data?.[s.id]?.[layer] ?? 0))), [plan, layers.data, layer]);

  if (sites.isLoading) return <LoadingBlock rows={6} />;
  if (sites.error) return <ErrorState error={sites.error} retry={sites.refetch} />;

  const fill = (s: any) => {
    const v = layers.data?.[s.id];
    if (!v) return "var(--surface-2)";
    if (layer === "accessible") return s.is_accessible === false ? "#f3c9c2" : s.is_accessible ? "#cfe3c6" : "#ece6d8";
    if (layer === "service_fail") return v.service_fail ? "#f3c9c2" : v.service_unknown ? "#f6e2b8" : v.service_pass ? "#cfe3c6" : "#ece6d8";
    const val = Number(v[layer] ?? 0);
    if (!val) return "#f6f3ec";
    return RAMP[Math.min(RAMP.length - 1, Math.floor((val / max) * (RAMP.length - 1)) + 1)];
  };
  const label = (s: any) => {
    const v = layers.data?.[s.id];
    if (!v) return "";
    if (layer === "accessible") return s.is_accessible === false ? "Barrier reported" : s.is_accessible ? "Accessible" : "Not assessed";
    if (layer === "service_fail") return v.service_fail ? `${v.service_fail} below minimum` : v.service_unknown ? `${v.service_unknown} unknown` : v.service_pass ? "All pass" : "None set";
    if (!Number(v[layer]) && (layer === "kwh" || layer === "water_kl")) return "No readings";
    return `${n(v[layer], 0)} ${LAYERS.find((l) => l.key === layer)?.unit}`;
  };
  const dark = (s: any) => ["#5f9a55", "#2f6f3f", "#174a2a"].includes(fill(s));

  return (
    <div>
      <PageHeader title="Campus Explorer" subtitle="Buildings, rooms and services on one plan. Choose a layer, then select a building."
        actions={can("sites.manage") && (<><Button icon={<Pencil size={15} />} onClick={() => setEditing((e) => !e)} variant={editing ? "primary" : "secondary"}>{editing ? "Done arranging" : "Arrange plan"}</Button><Button icon={<Plus size={15} />} onClick={() => setAdding(true)}>Add site</Button></>)} />
      <div className="mb-4 flex gap-2 overflow-x-auto scrollbar-thin pb-1" role="radiogroup" aria-label="Map layer">
        {LAYERS.map((l) => (
          <button key={l.key} role="radio" aria-checked={layer === l.key} onClick={() => setLayer(l.key)}
            className={cx("inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px]", layer === l.key ? "bg-forest-800 text-white border-forest-800" : "border-line bg-surface hover:border-forest-300")}>
            <l.icon size={14} /> {l.label}
          </button>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_300px]">
        <Card pad={false} className="overflow-hidden">
          <div className="overflow-x-auto">
            <svg viewBox="0 0 1000 640" className="min-w-[640px] w-full h-auto block" role="group" aria-label="Campus plan">
              <defs>
                <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M 40 0 L 0 0 0 40" fill="none" stroke="var(--line)" strokeWidth="0.6" /></pattern>
              </defs>
              <rect width="1000" height="640" fill="url(#grid)" />
              <path d="M 0 250 C 250 270, 500 240, 1000 265 L 1000 292 C 500 268, 250 298, 0 278 Z" fill="var(--surface-2)" stroke="var(--line)" />
              <text x="20" y="268" fontSize="11" fill="var(--muted)">Campus road</text>
              {plan.map((s, i) => {
                const L = s.layout;
                const isSel = String(s.id) === selected;
                return (
                  <motion.g key={s.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }}
                    tabIndex={0} role="button" aria-label={`${s.name}: ${label(s)}`} aria-pressed={isSel}
                    onClick={() => setParams({ site: String(s.id) })} onKeyDown={(e) => e.key === "Enter" && setParams({ site: String(s.id) })}
                    className="cursor-pointer outline-none [&:focus-visible>rect]:stroke-forest-400 [&:focus-visible>rect]:stroke-[4]">
                    <rect x={L.x} y={L.y} width={L.w} height={L.h} rx={14} fill={fill(s)} stroke={isSel ? "var(--brand)" : "var(--line)"} strokeWidth={isSel ? 3 : 1.5}
                      style={{ transition: "fill 400ms ease" }} />
                    <text x={L.x + 14} y={L.y + 26} fontSize="14" fontWeight="600" fill={dark(s) ? "#fff" : "var(--ink)"}>{s.name}</text>
                    <text x={L.x + 14} y={L.y + 46} fontSize="12" fill={dark(s) ? "#e4efe0" : "var(--muted)"}>{label(s)}</text>
                    {(layers.data?.[s.id]?.open_issues ?? 0) > 0 && layer !== "open_issues" && (
                      <g><circle cx={L.x + L.w - 18} cy={L.y + 18} r={10} fill="#b4483c" stroke="var(--surface)" strokeWidth={2} /><text x={L.x + L.w - 18} y={L.y + 22} fontSize="11" textAnchor="middle" fill="#fff" fontWeight="700">{layers.data?.[s.id].open_issues}</text></g>
                    )}
                    {editing && <LayoutHandles site={s} />}
                  </motion.g>
                );
              })}
            </svg>
          </div>
          {!plan.length && <Empty title="No buildings on the plan yet">Add buildings with a position to see them here.</Empty>}
        </Card>
        <Card title="Legend" subtitle={LAYERS.find((l) => l.key === layer)?.label}>
          {["kwh", "water_kl", "open_issues", "assets_faulty"].includes(layer) ? (
            <div>
              <div className="flex h-3 rounded-full overflow-hidden">{RAMP.map((c) => <span key={c} className="flex-1" style={{ background: c }} />)}</div>
              <div className="flex justify-between text-[11px] text-muted mt-1"><span>Lower</span><span>Higher ({n(max, 0)})</span></div>
              <p className="text-[12px] text-muted mt-3">Totals for the last 12 months of confirmed readings. Compare buildings of similar use and size before drawing conclusions.</p>
            </div>
          ) : (
            <ul className="space-y-2 text-sm">
              {[["#cfe3c6", layer === "accessible" ? "Accessible" : "All protected services pass"], ["#f6e2b8", "Unknown / not assessed"], ["#f3c9c2", layer === "accessible" ? "Barrier reported" : "Below minimum"]].map(([c, t]) => (
                <li key={t} className="flex items-center gap-2"><span className="h-3.5 w-3.5 rounded" style={{ background: c }} /> {t}</li>
              ))}
            </ul>
          )}
          <div className="mt-5 text-[12px] text-muted">Tip: use Tab and Enter to move between buildings.</div>
        </Card>
      </div>
      <Drawer open={!!selected} onOpenChange={(o) => !o && setParams({})} title={panel.data?.name ?? "Site"}>
        {panel.isLoading ? <LoadingBlock /> : panel.data && <SitePanel d={panel.data} />}
      </Drawer>
      <AddSite open={adding} onOpenChange={setAdding} sites={sites.data ?? []} />
    </div>
  );
}

function LayoutHandles({ site }: { site: any }) {
  const save = useAct((layout: any) => patch(`/sites/${site.id}/`, { layout, version: site.version }), { invalidate: [["/sites/?page_size=500"]] });
  const L = site.layout;
  const nudge = (dx: number, dy: number, dw = 0, dh = 0) => (e: any) => {
    e.stopPropagation();
    save.mutate({ ...L, x: Math.max(0, L.x + dx), y: Math.max(0, L.y + dy), w: Math.max(60, L.w + dw), h: Math.max(50, L.h + dh) });
  };
  const btn = (x: number, y: number, t: string, f: any, aria: string) => (
    <g onClick={f} role="button" aria-label={aria} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && f(e)} className="cursor-pointer">
      <rect x={x} y={y} width={20} height={20} rx={5} fill="var(--surface)" stroke="var(--brand)" />
      <text x={x + 10} y={y + 14} textAnchor="middle" fontSize="12" fill="var(--brand)">{t}</text>
    </g>
  );
  return (
    <g>
      {btn(L.x + 10, L.y + L.h - 28, "←", nudge(-20, 0), `Move ${site.name} left`)}
      {btn(L.x + 34, L.y + L.h - 28, "→", nudge(20, 0), `Move ${site.name} right`)}
      {btn(L.x + 58, L.y + L.h - 28, "↑", nudge(0, -20), `Move ${site.name} up`)}
      {btn(L.x + 82, L.y + L.h - 28, "↓", nudge(0, 20), `Move ${site.name} down`)}
      {btn(L.x + L.w - 30, L.y + L.h - 28, "+", nudge(0, 0, 20, 10), `Enlarge ${site.name}`)}
    </g>
  );
}

function SitePanel({ d }: { d: any }) {
  return (
    <div className="space-y-5 text-sm">
      <div className="flex flex-wrap gap-2">
        <Pill status="draft" label={d.kind} />
        {d.is_accessible === false && <Pill status="fail" label="Access barrier" />}
        {d.is_accessible && <Pill status="pass" label="Accessible" />}
        {d.area_m2 && <span className="text-muted">{n(d.area_m2, 0)} m²</span>}
        {d.capacity && <span className="text-muted">· {d.capacity} people</span>}
      </div>
      {d.services.length > 0 && (
        <section>
          <h3 className="font-semibold mb-2">Protected services</h3>
          <ul className="space-y-2">{d.services.map((s: any) => <li key={s.id} className="flex justify-between gap-2"><span>{s.name}</span><Pill status={s.status} /></li>)}</ul>
        </section>
      )}
      {d.open_issues?.length > 0 && (
        <section>
          <h3 className="font-semibold mb-2">Open issues</h3>
          <ul className="space-y-1.5">{d.open_issues.map((i: any) => <li key={i.id}><Link to={`/care/${i.id}`} className="flex justify-between gap-2 hover:underline"><span className="truncate">{i.title}</span><Pill status={i.status} /></Link></li>)}</ul>
        </section>
      )}
      <section>
        <h3 className="font-semibold mb-2">Recent readings</h3>
        {d.recent_readings.length ? (
          <ul className="space-y-1.5">{d.recent_readings.map((r: any) => <li key={r.id} className="flex justify-between gap-2"><span className="truncate">{r.indicator__name} · {r.period_end}</span><span className="tnum flex items-center gap-2">{r.value === null ? "—" : n(r.value, 0)} {r.unit} <QualityTag quality={r.quality} /></span></li>)}</ul>
        ) : <p className="text-muted">No readings recorded here yet.</p>}
      </section>
      <section>
        <h3 className="font-semibold mb-2">Assets ({d.assets.length})</h3>
        <ul className="space-y-1.5">{d.assets.slice(0, 10).map((a: any) => <li key={a.id}><Link to={`/assets?asset=${a.id}`} className="flex justify-between hover:underline"><span>{a.name}</span><Pill status={a.status} /></Link></li>)}</ul>
      </section>
      {d.children.length > 0 && (
        <section>
          <h3 className="font-semibold mb-2">Rooms and zones</h3>
          <div className="flex flex-wrap gap-1.5">{d.children.map((c: any) => <span key={c.id} className="rounded-lg border border-line px-2 py-1 text-[12.5px]">{c.name}</span>)}</div>
        </section>
      )}
    </div>
  );
}

function AddSite({ open, onOpenChange, sites }: { open: boolean; onOpenChange: (o: boolean) => void; sites: any[] }) {
  const [f, setF] = useState({ name: "", code: "", kind: "building", parent: "", area_m2: "", capacity: "", is_accessible: "" });
  const save = useAct(() => post("/sites/", {
    name: f.name, code: f.code.toUpperCase(), kind: f.kind, parent: f.parent || null, area_m2: f.area_m2 || null, capacity: f.capacity || null,
    is_accessible: f.is_accessible === "" ? null : f.is_accessible === "yes", layout: f.kind !== "classroom" && f.kind !== "laboratory" ? { x: 40, y: 480, w: 160, h: 110 } : {},
  }), { success: "Site added", invalidate: [["/sites"]], onSuccess: () => onOpenChange(false) });
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Add a site" description="Buildings appear on the plan; rooms appear inside their building's panel.">
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <Field label="Name" id="sn"><Input id="sn" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Short code" id="sc" hint="unique, e.g. LAB3"><Input id="sc" required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
        <Field label="Type" id="sk"><Select id="sk" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{["building", "classroom", "laboratory", "library", "hostel", "utility", "department", "office", "outdoor"].map((k) => <option key={k}>{k}</option>)}</Select></Field>
        <Field label="Inside" id="sp"><Select id="sp" value={f.parent} onChange={(e) => setF({ ...f, parent: e.target.value })}><option value="">—</option>{sites.map((s) => <option key={s.id} value={s.id}>{"· ".repeat(s.depth)}{s.name}</option>)}</Select></Field>
        <Field label="Floor area (m²)" id="sa"><Input id="sa" type="number" min={0} value={f.area_m2} onChange={(e) => setF({ ...f, area_m2: e.target.value })} /></Field>
        <Field label="Accessible?" id="si"><Select id="si" value={f.is_accessible} onChange={(e) => setF({ ...f, is_accessible: e.target.value })}><option value="">Not assessed</option><option value="yes">Yes</option><option value="no">No</option></Select></Field>
        <div className="sm:col-span-2 flex justify-end gap-2 pt-2"><Button type="button" onClick={() => onOpenChange(false)}>Cancel</Button><Button variant="primary" loading={save.isPending}>Add site</Button></div>
      </form>
    </Modal>
  );
}
