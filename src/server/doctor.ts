import type { Store } from '../core/db';
import { problemsLine, problemsOf, type Doctor } from '../core/doctor';
import { failureDetail, recordJournal } from '../core/stripbay-journal';
import type { DoctorReport } from '../core/types';
import type { ChangeHub } from './changes';
import { guarded, json, type ServerContext } from './http';

// GET: what the last check of the machine found, null until the first one is over or when Stripbay checks nothing.
// POST: checks again now, for the owner who just ran a fix.
export function doctorRoutes(ctx: ServerContext) {
  return {
    '/api/doctor': {
      GET: guarded(ctx, () => json(ctx.doctor?.latest() ?? null)),
      POST: guarded(ctx, async () => json((await ctx.doctor?.check()) ?? null), { writes: false }),
    },
  };
}

export interface DoctorWatch {
  latest(): DoctorReport | null;
  check(): Promise<DoctorReport | null>; // joins the check under way, if any
  stop(): void;
}

export const DOCTOR_EVERY_MS = 10 * 60_000;

// Checks the machine now, then every 10 minutes: a problem shows up on the pages, and goes by itself once fixed. A
// check that fails is journaled and leaves the last report in place.
export function watchDoctor(
  store: Store,
  doctor: Doctor,
  changes: ChangeHub,
  onRun: () => void = () => {},
  intervalMs = DOCTOR_EVERY_MS,
): DoctorWatch {
  let latest: DoctorReport | null = null;
  let running: Promise<DoctorReport | null> | null = null;
  const run = async () => {
    try {
      const report = await doctor();
      if (JSON.stringify(report.checks) !== JSON.stringify(latest?.checks)) changes.notify();
      latest = report;
    } catch (error) {
      recordJournal(store, { source: 'doctor', kind: 'problem', title: CHECK_FAILED, detail: failureDetail(error) });
    }
    onRun();
    return latest;
  };
  const check = () => (running ??= run().finally(() => (running = null)));
  void check();
  const timer = setInterval(() => void check(), intervalMs);
  return { latest: () => latest, check, stop: () => clearInterval(timer) };
}

// What the last check found, for the list of loops.
export function doctorState(report: DoctorReport | null): string {
  return report ? problemsLine(problemsOf(report)) : '';
}

const CHECK_FAILED = 'Could not check the machine';
