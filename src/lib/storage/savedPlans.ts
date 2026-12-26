import type { DayPlan, SavedPlanEntry } from '@/types/waydrift';

const STORAGE_KEY = 'waydrift.savedPlans.v1';

export function listSavedPlans(): SavedPlanEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedPlanEntry[];
    if (!Array.isArray(parsed)) return [];
    return parsed.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    return [];
  }
}

export function savePlanSnapshot(plan: DayPlan): SavedPlanEntry[] {
  if (typeof window === 'undefined') return [];
  const current = listSavedPlans();
  // Keep saved snapshot decoupled from future unsaved revisions
  const snapshot: DayPlan = JSON.parse(JSON.stringify(plan));
  const next: SavedPlanEntry[] = [
    { savedAt: new Date().toISOString(), plan: snapshot },
    ...current.filter((entry) => entry.plan.id !== snapshot.id),
  ].slice(0, 25);

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function removeSavedPlan(planId: string): SavedPlanEntry[] {
  if (typeof window === 'undefined') return [];
  const next = listSavedPlans().filter((entry) => entry.plan.id !== planId);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}
