import type { CommitInfo } from "../types";

export type CalendarDay = {
  date: string;
  count: number;
  /** 0–4 intensity bucket */
  level: number;
  /** Day of month 1–31 */
  dayOfMonth: number;
  inMonth: boolean;
};

export type YearMonth = { year: number; month: number };

function dayKey(dateStr: string): string | null {
  const m = /(\d{4}-\d{2}-\d{2})/.exec(dateStr);
  return m ? m[1]! : null;
}

function levelForCount(count: number): number {
  return count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 6 ? 3 : 4;
}

function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function buildCommitCountMap(
  datesOrCommits: string[] | CommitInfo[],
): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of datesOrCommits) {
    const key =
      typeof item === "string" ? dayKey(item) : dayKey(item.date);
    if (!key) continue;
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return map;
}

export function yearMonthFromDateKey(key: string): YearMonth | null {
  const m = /^(\d{4})-(\d{2})/.exec(key);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]) - 1 };
}

export function compareYearMonth(a: YearMonth, b: YearMonth): number {
  return a.year - b.year || a.month - b.month;
}

export function shiftYearMonth(ym: YearMonth, delta: number): YearMonth {
  const d = new Date(ym.year, ym.month + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
}

export function clampYearMonth(
  ym: YearMonth,
  min: YearMonth,
  max: YearMonth,
): YearMonth {
  if (compareYearMonth(ym, min) < 0) return min;
  if (compareYearMonth(ym, max) > 0) return max;
  return ym;
}

/** Traditional month grid: always 6 weeks × 7 days for stable card size. */
export function buildMonthCalendar(
  datesOrCommits: string[] | CommitInfo[],
  year: number,
  monthIndex: number,
): CalendarDay[] {
  const map = buildCommitCountMap(datesOrCommits);
  const first = new Date(year, monthIndex, 1);
  first.setHours(0, 0, 0, 0);
  const start = new Date(first);
  start.setDate(start.getDate() - start.getDay()); // Sunday

  const days: CalendarDay[] = [];
  const cursor = new Date(start);
  for (let i = 0; i < 42; i++) {
    const key = ymd(cursor);
    const inMonth = cursor.getMonth() === monthIndex;
    const count = inMonth ? (map.get(key) ?? 0) : 0;
    days.push({
      date: key,
      count,
      level: inMonth ? levelForCount(count) : 0,
      dayOfMonth: cursor.getDate(),
      inMonth,
    });
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

/** Last `weeks` weeks of contribution density (legacy heatmap). */
export function buildContribCalendar(
  commits: CommitInfo[],
  weeks = 26,
): Omit<CalendarDay, "dayOfMonth" | "inMonth">[] {
  const map = buildCommitCountMap(commits);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - weeks * 7 + 1);
  start.setDate(start.getDate() - start.getDay());

  const days: Omit<CalendarDay, "dayOfMonth" | "inMonth">[] = [];
  const cursor = new Date(start);
  const end = new Date(today);
  end.setDate(end.getDate() + (6 - end.getDay()));

  while (cursor <= end) {
    const key = ymd(cursor);
    const count = map.get(key) ?? 0;
    days.push({ date: key, count, level: levelForCount(count) });
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}
