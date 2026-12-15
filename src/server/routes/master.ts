import type { FastifyInstance } from 'fastify';
import { idParam, requireUser, type Services } from '../app.js';
import type { Branch, Recipient, Region, Supervisor } from '../../shared/types.js';
import { HttpError } from '../services/users.js';

export async function masterRoutes(api: FastifyInstance, { ctx }: Services) {
  const log = (user: string, msg: string) => ctx.activity.info('data', `${user} ${msg}`);
  const opts = { preHandler: requireUser };

  /* Regions */
  api.get('/regions', opts, async () => ctx.master.regions());
  api.post('/regions', opts, async (req) => {
    const r = ctx.master.createRegion(req.body as Partial<Region>);
    log(req.user!.username, `added region "${r.name}"`);
    return r;
  });
  api.put('/regions/:id', opts, async (req) => ctx.master.updateRegion(idParam(req), req.body as Partial<Region>));
  api.delete('/regions/:id', opts, async (req) => {
    ctx.master.deleteRegion(idParam(req));
    log(req.user!.username, `deleted region #${idParam(req)}`);
    return { ok: true };
  });
  api.post('/regions/reorder', opts, async (req) => ctx.master.reorderRegions(((req.body as { ids?: number[] })?.ids ?? []).map(Number)));

  /* Supervisors */
  api.get('/supervisors', opts, async () => ctx.master.supervisors());
  api.post('/supervisors', opts, async (req) => {
    const s = ctx.master.createSupervisor(req.body as Partial<Supervisor>);
    log(req.user!.username, `added supervisor "${s.name}"`);
    return s;
  });
  api.put('/supervisors/:id', opts, async (req) => ctx.master.updateSupervisor(idParam(req), req.body as Partial<Supervisor>));
  api.delete('/supervisors/:id', opts, async (req) => {
    ctx.master.deleteSupervisor(idParam(req));
    log(req.user!.username, `deleted supervisor #${idParam(req)}`);
    return { ok: true };
  });

  /* Branches */
  api.get('/branches', opts, async () => ctx.master.branches());
  api.post('/branches', opts, async (req) => {
    const b = ctx.master.createBranch(req.body as Partial<Branch>);
    log(req.user!.username, `added branch ${b.code} "${b.name}"`);
    return b;
  });
  api.put('/branches/:code', opts, async (req) => ctx.master.updateBranch(String((req.params as { code: string }).code), req.body as Partial<Branch>));
  api.delete('/branches/:code', opts, async (req) => {
    const code = String((req.params as { code: string }).code);
    ctx.master.deleteBranch(code);
    log(req.user!.username, `deleted branch ${code}`);
    return { ok: true };
  });
  api.post('/branches/bulk', opts, async (req) => {
    const b = (req.body ?? {}) as { codes?: string[]; patch?: { regionId?: number | null; supervisorId?: number | null; active?: boolean } };
    if (!Array.isArray(b.codes) || !b.codes.length) throw new HttpError(400, 'Select at least one branch');
    const updated = ctx.master.bulkUpdateBranches(b.codes.map(String), b.patch ?? {});
    log(req.user!.username, `bulk-updated ${updated} branches`);
    return { updated };
  });
  api.get('/branches/export.csv', opts, async (_req, reply) => {
    reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="cardial-branches.csv"');
    return '﻿' + ctx.master.exportBranchesCsv();
  });
  api.post('/branches/import', opts, async (req) => {
    const csv = String((req.body as { csv?: string })?.csv ?? '');
    const res = ctx.master.importBranchesCsv(csv);
    log(req.user!.username, `imported branches: ${res.created} created, ${res.updated} updated`);
    return res;
  });

  /* Recipients */
  api.get('/recipients', opts, async () => ctx.master.recipients());
  api.post('/recipients', opts, async (req) => {
    const r = ctx.master.createRecipient(req.body as Partial<Recipient>);
    log(req.user!.username, `added recipient "${r.name}"`);
    return r;
  });
  api.put('/recipients/:id', opts, async (req) => ctx.master.updateRecipient(idParam(req), req.body as Partial<Recipient>));
  api.delete('/recipients/:id', opts, async (req) => {
    ctx.master.deleteRecipient(idParam(req));
    log(req.user!.username, `deleted recipient #${idParam(req)}`);
    return { ok: true };
  });
}
