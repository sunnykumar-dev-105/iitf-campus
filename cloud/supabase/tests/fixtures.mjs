// Builds a small fictional campus through the same functions and policies the app uses.
import { uuid } from './harness.mjs';

export async function campus(t, label = 'A') {
  const u = {};
  for (const r of ['admin', 'manager', 'staff', 'teacher', 'student', 'student2', 'finance', 'verifier']) {
    u[r] = await t.user(`${r}${label}${Math.random().toString(36).slice(2, 6)}`);
  }
  const [{ create_organization: org }] = await t.q(u.admin, 'select public.create_organization($1, $2, $3)', [`Fictional College ${label}`, 'college', 'Admin']);
  const roles = { manager: ['facility_manager'], staff: ['facility_staff'], teacher: ['teacher'], student: ['student'], student2: ['student'], finance: ['finance'], verifier: ['verifier'] };
  for (const [k, r] of Object.entries(roles)) {
    const [{ create_invitation: token }] = await t.q(u.admin, 'select public.create_invitation($1, $2, $3)', [org, u[k].email, r]);
    await t.q(u[k], 'select public.accept_invitation($1, $2)', [token, k]);
  }
  const site = async (code, kind, parent = null, extra = {}) => {
    const id = uuid();
    await t.q(u.admin, 'insert into public.sites(id, org_id, parent_id, kind, name, code, bookable, accessible) values ($1,$2,$3,$4,$5,$6,$7,$8)',
      [id, org, parent, kind, code, code, extra.bookable ?? false, extra.accessible ?? null]);
    return id;
  };
  const s = {};
  s.campus = await site('CAMPUS', 'campus');
  s.science = await site('SCI', 'building', s.campus);
  s.lab = await site('CHEM2', 'lab', s.science, { bookable: true });
  s.library = await site('LIB', 'library', s.campus, { bookable: true, accessible: true });
  s.canteen = await site('CANTEEN', 'canteen', s.campus);
  return { org, u, s };
}

export async function evidenceRow(t, user, org, { kind = 'photo', sha = null, site = null } = {}) {
  const id = uuid();
  const name = 'photo.jpg';
  const path = `${org}/${id}/${name}`;
  await t.q(user, `insert into storage.objects(bucket_id, name, owner) values ('evidence', $1, $2)`, [path, user.id]);
  const hash = sha || [...Array(64)].map(() => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');
  await t.q(user, `insert into public.evidence(id, org_id, site_id, kind, storage_path, sha256, bytes, mime) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, org, site, kind, path, hash, 1000, 'image/jpeg']);
  return { id, path, hash };
}
