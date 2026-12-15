import { DateTime } from 'luxon';
import type { BranchRow, RegionReport, ReportData, Totals } from '../../shared/types.js';
import { atTimeOfDay } from '../lib/time.js';
import type { ResolvedEvent } from '../ingest/store.js';
import { normalizeCode } from '../lib/util.js';

export interface EngineBranch {
  code: string;
  name: string;
  regionId: number | null;
  supervisor: string;
  sortOrder: number;
  active: boolean;
}

export interface EngineRegion {
  id: number;
  name: string;
  sortOrder: number;
}

export interface MetricRules {
  atBranchStatuses: string[];
  completedStatuses: string[];
  rejectedStatuses: string[];
  completedWindowStart: string; // HH:mm
  rejectedWindowStart: string; // HH:mm
}

export interface Windows {
  slot: DateTime;
  completedFrom: DateTime;
  rejectedFrom: DateTime;
}

export function computeWindows(slot: DateTime, rules: MetricRules): Windows {
  return {
    slot,
    completedFrom: atTimeOfDay(slot, rules.completedWindowStart),
    rejectedFrom: atTimeOfDay(slot, rules.rejectedWindowStart),
  };
}

export const emptyTotals = (): Totals => ({ atBranch: 0, completed: 0, rejected: 0 });

function addTotals(a: Totals, b: Totals): Totals {
  return { atBranch: a.atBranch + b.atBranch, completed: a.completed + b.completed, rejected: a.rejected + b.rejected };
}

/**
 * Per-branch counts at a report slot, from a resolved event log:
 *  - atBranch:  orders whose latest status at the slot is an "at branch" status, at that branch.
 *  - completed: orders whose FIRST "completed" event falls inside [completedFrom, slot],
 *               credited to the branch the order was at when it completed.
 *  - rejected:  distinct (order, branch) "rejected" events inside [rejectedFrom, slot],
 *               credited to the branch that rejected it (even if re-assigned later).
 */
export function computeBranchCounts(events: ResolvedEvent[], rules: MetricRules, w: Windows): Map<string, Totals> {
  const slotMs = w.slot.toMillis();
  const completedFrom = w.completedFrom.toMillis();
  const rejectedFrom = w.rejectedFrom.toMillis();
  const atSet = new Set(rules.atBranchStatuses);
  const doneSet = new Set(rules.completedStatuses);
  const rejSet = new Set(rules.rejectedStatuses);

  const byOrder = new Map<string, ResolvedEvent[]>();
  for (const e of events) {
    if (e.eventAt > slotMs) continue;
    let list = byOrder.get(e.orderId);
    if (!list) byOrder.set(e.orderId, (list = []));
    list.push(e);
  }

  const counts = new Map<string, Totals>();
  const bump = (code: string | null, field: keyof Totals) => {
    if (!code) return;
    let t = counts.get(code);
    if (!t) counts.set(code, (t = emptyTotals()));
    t[field]++;
  };

  for (const list of byOrder.values()) {
    list.sort((a, b) => a.eventAt - b.eventAt);
    const last = list[list.length - 1];
    if (atSet.has(last.status)) bump(last.branchCode, 'atBranch');

    const firstDone = list.find((e) => doneSet.has(e.status));
    if (firstDone && firstDone.eventAt >= completedFrom && firstDone.eventAt <= slotMs) {
      // Credit the branch the order was at just before it left (the latest branch-stage event).
      const prior = [...list].reverse().find((e) => e.eventAt <= firstDone.eventAt && e.branchCode && (atSet.has(e.status) || e === firstDone));
      bump(prior?.branchCode ?? firstDone.branchCode, 'completed');
    }

    const rejectedBranches = new Set<string>();
    for (const e of list) {
      if (rejSet.has(e.status) && e.eventAt >= rejectedFrom && e.eventAt <= slotMs && e.branchCode && !rejectedBranches.has(e.branchCode)) {
        rejectedBranches.add(e.branchCode);
        bump(e.branchCode, 'rejected');
      }
    }
  }
  return counts;
}

/** Build the region/branch tables (ordering, totals, zero-row hiding, unmapped branches). */
export function buildReport(input: {
  counts: Map<string, Totals>;
  branches: EngineBranch[];
  regions: EngineRegion[];
  windows: Windows;
  timezone: string;
  hideZeroRows: boolean;
  /** Codes known to be OTO branches (from pickup-location sync) — used to flag unmapped ones. */
  knownOtoBranchCodes?: Set<string>;
  source?: 'live' | 'sample';
}): ReportData {
  const { windows } = input;
  // Index counts by normalised code so OTO "4" and branch "04" match.
  const counts = new Map<string, Totals>();
  for (const [code, t] of input.counts) {
    const k = normalizeCode(code);
    const cur = counts.get(k) ?? emptyTotals();
    counts.set(k, addTotals(cur, t));
  }
  const known = input.knownOtoBranchCodes ? new Set([...input.knownOtoBranchCodes].map(normalizeCode)) : undefined;
  const regions = [...input.regions].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  const branchByCode = new Map(input.branches.map((b) => [normalizeCode(b.code), b]));
  const regionReports: RegionReport[] = regions.map((r) => {
    const rows: BranchRow[] = input.branches
      .filter((b) => b.regionId === r.id && b.active)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code))
      .map((b) => {
        const t = counts.get(normalizeCode(b.code)) ?? emptyTotals();
        return { code: b.code, name: b.name, supervisor: b.supervisor, ...t };
      })
      .filter((row) => !input.hideZeroRows || row.atBranch + row.completed + row.rejected > 0);
    const totals = rows.reduce<Totals>((acc, row) => addTotals(acc, row), emptyTotals());
    return { id: r.id, name: r.name, rows, totals };
  });

  const unmapped: BranchRow[] = [];
  for (const [code, t] of counts) {
    const b = branchByCode.get(code);
    const isUnmapped = b ? b.regionId === null || !regions.some((r) => r.id === b.regionId) : known?.has(code);
    if (isUnmapped && t.atBranch + t.completed + t.rejected > 0) {
      unmapped.push({ code: b?.code ?? code, name: b?.name ?? code, supervisor: b?.supervisor ?? '', ...t });
    }
  }

  const totals = regionReports.reduce<Totals>((acc, r) => addTotals(acc, r.totals), emptyTotals());
  return {
    slot: windows.slot.toISO({ suppressMilliseconds: true })!,
    date: windows.slot.toFormat('yyyy-MM-dd'),
    time: windows.slot.toFormat('HH:mm'),
    completedStart: windows.completedFrom.toFormat('HH:mm'),
    rejectedStart: windows.rejectedFrom.toFormat('HH:mm'),
    timezone: input.timezone,
    regions: regionReports,
    totals,
    unmapped: unmapped.sort((a, b) => a.code.localeCompare(b.code)),
    source: input.source ?? 'live',
  };
}
