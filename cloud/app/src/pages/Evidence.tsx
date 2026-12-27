import { useEffect, useState } from 'react';
import { Camera, ScanText } from 'lucide-react';
import { useAction, useData, useNames, useTable } from '../data/context';
import { captureEvidence } from '../data/evidence';
import { recognise, suggestFields, type Suggested } from '../data/ocr';
import type { Evidence as Ev, Reading, Resource } from '../data/types';
import { Chip, Denied, Empty, ErrorState, Field, Loading, PageHeader, Section, Sheet, when, type Tone } from '../ui/ui';

const STATUS_TONE: Record<Ev['status'], Tone> = { uploaded: 'warn', confirmed: 'info', verified: 'ok', rejected: 'bad' };
export const RESOURCE_LABEL: Record<Resource, string> = { electricity_kwh: 'Electricity (kWh)', water_kl: 'Water (kL)', diesel_l: 'Diesel (litres)', lpg_kg: 'LPG (kg)', solar_kwh: 'Solar generation (kWh)', waste_kg: 'Waste (kg)' };

export default function EvidencePage() {
  const { can } = useData();
  const ev = useTable('evidence');
  const sites = useTable('sites');
  const names = useNames();
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<'todo' | 'all'>('todo');
  if (!can('evidence.upload') && !can('evidence.confirm')) return <Denied what="Evidence is handled by facility staff, managers, teachers and students." />;
  if (ev.loading) return <Loading />;
  const site = new Map(sites.rows.map((s) => [s.id, s.name]));
  const rows = ev.rows.filter((e) => filter === 'all' || (can('evidence.confirm') ? e.status === 'uploaded' : e.status !== 'verified'));
  const current = ev.rows.find((e) => e.id === open);
  return (
    <div className="fade-in">
      <PageHeader kicker="Evidence" title="Bills, meters and photos, checked by people">
        Upload a photo or PDF. Text can be read from photos in this browser; nothing is sent to an OCR service. A person confirms each figure, then someone independent verifies it before it counts as verified in Performance.
      </PageHeader>
      {ev.error && <ErrorState message={ev.error} onRetry={ev.reload} />}
      <div className="grid gap-4 lg:grid-cols-[380px_1fr]">
        {can('evidence.upload') ? <Upload onUploaded={(id) => setOpen(id)} /> : <Section title="Upload"><p className="text-sm text-muted">Your role confirms evidence; it does not upload it.</p></Section>}
        <Section title="Evidence" aside={
          <div className="flex gap-1 text-xs" role="group" aria-label="Filter">
            <button className={`btn btn-sm ${filter === 'todo' ? 'btn-primary' : 'btn-ghost'}`} aria-pressed={filter === 'todo'} onClick={() => setFilter('todo')}>{can('evidence.confirm') ? 'To confirm' : 'In progress'}</button>
            <button className={`btn btn-sm ${filter === 'all' ? 'btn-primary' : 'btn-ghost'}`} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All</button>
          </div>}>
          {rows.length === 0 ? <Empty title={filter === 'todo' ? 'Nothing waiting' : 'No evidence yet'}>Upload a bill or meter photo to start.</Empty> : (
            <ul className="divide-y divide-line text-sm">
              {rows.map((e) => (
                <li key={e.id}><button className="flex w-full flex-wrap items-center justify-between gap-2 py-2 text-left hover:bg-paper-2" onClick={() => setOpen(e.id)}>
                  <span><span className="font-medium capitalize">{e.kind}</span> <span className="text-muted">· {site.get(e.site_id ?? '') ?? 'no place'} · {names(e.submitted_by)} · {when(e.created_at)}</span></span>
                  <Chip tone={STATUS_TONE[e.status]}>{e.status}</Chip>
                </button></li>
              ))}
            </ul>
          )}
        </Section>
      </div>
      <Sheet open={!!current} onClose={() => setOpen(null)} title={current ? `${current.kind[0].toUpperCase()}${current.kind.slice(1)} evidence` : ''}>
        {current && <EvidenceDetail ev={current} onDone={() => setOpen(null)} />}
      </Sheet>
    </div>
  );
}

function Upload({ onUploaded }: { onUploaded: (id: string) => void }) {
  const { backend, identity } = useData();
  const sites = useTable('sites');
  const { run, busy } = useAction();
  const [kind, setKind] = useState<Ev['kind']>('bill');
  const [siteId, setSiteId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [useOcr, setUseOcr] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);
  const image = !!file && file.type.startsWith('image/');
  const submit = () => run(async () => {
    if (!file) throw new Error('Choose a photo or PDF first.');
    let ocr: Record<string, unknown> = {};
    if (image && useOcr && (kind === 'bill' || kind === 'meter')) {
      setProgress(0);
      try {
        const r = await recognise(file, setProgress);
        ocr = { engine: 'tesseract.js (in browser)', text: r.text.slice(0, 4000), confidence: r.confidence, ms: r.ms, suggested: suggestFields(r.text) };
      } catch (e) { ocr = { engine: 'tesseract.js (in browser)', error: String((e as Error).message ?? e) }; }
      finally { setProgress(null); }
    }
    const { id } = await captureEvidence(backend, identity.orgId, file, kind, siteId || null, ocr);
    setFile(null);
    onUploaded(id);
  }, backend.mode === 'cloud' ? 'Saved. It uploads as soon as there is a connection.' : 'Saved in this browser.');
  return (
    <Section title="Upload">
      <div className="space-y-3">
        <Field label="What is it?" htmlFor="ev-kind"><select id="ev-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as Ev['kind'])}>
          <option value="bill">Utility bill</option><option value="meter">Meter photo</option><option value="photo">Site photo</option><option value="document">Document</option><option value="certificate">Certificate</option>
        </select></Field>
        <Field label="Where?" htmlFor="ev-site"><select id="ev-site" className="input" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
          <option value="">Not tied to a place</option>{sites.rows.filter((s) => s.kind !== 'campus').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select></Field>
        <Field label="Photo or PDF (5 MB at most)" htmlFor="ev-file" hint="On a phone this opens the camera. Large photos are reduced before saving.">
          <input id="ev-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" className="input" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </Field>
        {(kind === 'bill' || kind === 'meter') && (
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={useOcr} onChange={(e) => setUseOcr(e.target.checked)} className="mt-1" />
            <span>Read the text in this browser (OCR) and suggest figures. {file && !image && <span className="text-amber">Text can only be read from photos, not PDFs. Enter the figures by hand.</span>}</span></label>
        )}
        {progress !== null && <div role="status" className="text-sm text-muted"><ScanText className="mr-1 inline size-4" aria-hidden />Reading text… {Math.round(progress * 100)}% (the first run loads about 4 MB of OCR data)</div>}
        <button className="btn btn-primary w-full" disabled={busy || !file} onClick={submit}><Camera className="size-4" aria-hidden />Save evidence</button>
      </div>
    </Section>
  );
}

function EvidenceDetail({ ev, onDone }: { ev: Ev; onDone: () => void }) {
  const { backend, can, identity } = useData();
  const sites = useTable('sites');
  const readings = useTable('readings');
  const names = useNames();
  const { run, busy } = useAction();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { let live = true; backend.fileUrl(ev).then((u) => live && setUrl(u)); return () => { live = false; if (url?.startsWith('blob:')) URL.revokeObjectURL(url); }; }, [backend, ev.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const ocr = ev.ocr as { text?: string; confidence?: number; suggested?: Suggested; error?: string; engine?: string };
  const sug = ocr.suggested ?? {};
  const [f, setF] = useState({
    resource: (sug.resource ?? 'electricity_kwh') as Resource, value: sug.value?.toString() ?? '', cost: sug.cost_inr?.toString() ?? '',
    start: sug.period_start ?? '', end: sug.period_end ?? '', site: ev.site_id ?? '', quality: 'measured' as Reading['quality'], reading: ev.kind === 'bill' || ev.kind === 'meter',
  });
  const linked = readings.rows.filter((r) => r.evidence_id === ev.id);
  const canConfirm = can('evidence.confirm') && ['uploaded', 'confirmed'].includes(ev.status);
  const confirm = () => run(async () => {
    if (f.reading) {
      if (!f.site) throw new Error('Choose the meter location.');
      if (!f.start || !f.end || f.end < f.start) throw new Error('Enter the billing period (end on or after start).');
      if (f.quality !== 'unavailable' && f.value === '') throw new Error('Enter the reading, or mark it as unavailable.');
    }
    const fields = f.reading ? { resource: f.resource, value: f.quality === 'unavailable' ? null : Number(f.value), cost_inr: f.cost === '' ? null : Number(f.cost), period_start: f.start, period_end: f.end, quality: f.quality, ocr_suggested: sug } : { note: 'confirmed without a reading' };
    await backend.rpc('confirm_evidence', { p_evidence: ev.id, p_fields: fields, p_site: f.site || null });
    if (f.reading && linked.length === 0) {
      await backend.insert('readings', { id: crypto.randomUUID(), org_id: identity.orgId, site_id: f.site, resource: f.resource, period_start: f.start, period_end: f.end,
        value: f.quality === 'unavailable' ? null : Number(f.value), quality: f.quality, cost_inr: f.cost === '' ? null : Number(f.cost), evidence_id: ev.id });
    }
    onDone();
  }, 'Confirmed. It now waits for independent verification.');
  const differs = (k: keyof Suggested, v: string) => sug[k] !== undefined && String(sug[k]) !== v;
  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap gap-2"><Chip tone={STATUS_TONE[ev.status]}>{ev.status}</Chip><Chip>{(ev.bytes / 1024).toFixed(0)} KB</Chip><Chip title={ev.sha256}>sha256 {ev.sha256.slice(0, 10)}…</Chip></div>
      {url ? (ev.mime.startsWith('image/') ? <img src={url} alt={`Uploaded ${ev.kind}`} className="max-h-72 rounded-lg border border-line" /> : <a href={url} target="_blank" rel="noreferrer" className="underline">Open the PDF</a>)
        : <p className="text-muted">{backend.mode === 'cloud' ? 'The file is not available yet (it may still be uploading from the device that captured it).' : 'File not found in this browser.'}</p>}
      <dl className="grid grid-cols-2 gap-2 text-xs"><div><dt className="text-muted">Uploaded by</dt><dd>{names(ev.submitted_by)}</dd></div><div><dt className="text-muted">Confirmed by</dt><dd>{names(ev.confirmed_by)}</dd></div><div><dt className="text-muted">Verified by</dt><dd>{names(ev.verified_by)}</dd></div>{ev.note && <div><dt className="text-muted">Note</dt><dd>{ev.note}</dd></div>}</dl>
      {ocr.engine && (
        <details className="rounded-lg bg-paper-2 p-3"><summary className="cursor-pointer font-semibold">Text read by OCR {ocr.confidence !== undefined && `(confidence ${ocr.confidence}%)`}</summary>
          {ocr.error ? <p className="mt-2 text-bad">OCR failed: {ocr.error}</p> : <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-xs">{ocr.text || '(no text found)'}</pre>}
          <p className="mt-1 text-xs text-muted">Suggestions are guesses. Check each figure against the image.</p></details>
      )}
      {Object.keys(ev.fields ?? {}).length > 0 && <div className="rounded-lg border border-line p-3 text-xs"><div className="mb-1 font-semibold">Confirmed fields</div><pre className="whitespace-pre-wrap">{JSON.stringify(Object.fromEntries(Object.entries(ev.fields).filter(([k]) => k !== 'ocr_suggested')), null, 1)}</pre></div>}
      {linked.map((r) => <p key={r.id} className="text-xs">Linked reading: {r.value ?? 'unavailable'} · {r.period_start} to {r.period_end} · <Chip tone={r.status === 'verified' ? 'ok' : r.status === 'rejected' ? 'bad' : 'warn'}>{r.status}</Chip></p>)}
      {canConfirm && (
        <div className="space-y-3 border-t border-line pt-3">
          <h3 className="font-semibold">Confirm what this shows</h3>
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.reading} onChange={(e) => setF({ ...f, reading: e.target.checked })} />Record a meter reading from it</label>
          {f.reading && <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Resource" htmlFor="c-res"><select id="c-res" className="input" value={f.resource} onChange={(e) => setF({ ...f, resource: e.target.value as Resource })}>{Object.entries(RESOURCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Meter location" htmlFor="c-site"><select id="c-site" className="input" value={f.site} onChange={(e) => setF({ ...f, site: e.target.value })}><option value="">Choose…</option>{sites.rows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <Field label="Period start" htmlFor="c-s" hint={differs('period_start', f.start) ? `OCR suggested ${sug.period_start}` : undefined}><input id="c-s" type="date" className="input" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
            <Field label="Period end" htmlFor="c-e"><input id="c-e" type="date" className="input" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
            <Field label="Quality" htmlFor="c-q"><select id="c-q" className="input" value={f.quality} onChange={(e) => setF({ ...f, quality: e.target.value as Reading['quality'] })}><option value="measured">Measured</option><option value="estimated">Estimated by the utility</option><option value="unavailable">Unavailable (not zero)</option></select></Field>
            <Field label="Reading" htmlFor="c-v" hint={differs('value', f.value) ? `OCR suggested ${sug.value}` : undefined}><input id="c-v" inputMode="decimal" className="input num" value={f.value} disabled={f.quality === 'unavailable'} onChange={(e) => setF({ ...f, value: e.target.value.replace(/[^\d.]/g, '') })} /></Field>
            <Field label="Amount (₹)" htmlFor="c-c" hint={differs('cost_inr', f.cost) ? `OCR suggested ${sug.cost_inr}` : undefined}><input id="c-c" inputMode="decimal" className="input num" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value.replace(/[^\d.]/g, '') })} /></Field>
          </div>}
          <div className="flex justify-end"><button className="btn btn-primary" disabled={busy} onClick={confirm}>I checked this against the file. Confirm.</button></div>
        </div>
      )}
      {ev.status === 'confirmed' && <p className="text-xs text-muted">Waiting for an independent verifier (not the uploader or the confirmer).</p>}
    </div>
  );
}
