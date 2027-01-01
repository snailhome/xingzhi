// 统计：标签计数、内联字段（k:: v）跨日期求和

import type { Task } from "./parser";

export interface TagStat { tag: string; total: number; open: number; done: number }

export function countTags(tasks: Task[]): TagStat[] {
  const map = new Map<string, TagStat>();
  for (const t of tasks) {
    for (const tag of t.tags) {
      let s = map.get(tag);
      if (!s) { s = { tag, total: 0, open: 0, done: 0 }; map.set(tag, s); }
      s.total++;
      if (t.checked) s.done++; else s.open++;
    }
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

export function fieldKeys(tasks: Task[]): string[] {
  const set = new Set<string>();
  for (const t of tasks) for (const f of t.fields) set.add(f.key);
  return [...set].sort();
}

// 时长字符串 → 分钟。支持 2h / 2小时 / 90分钟 / 2h30min / 1.5小时 / 2小时30分 / 30min
export function parseDurationToMinutes(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, "");
  let m = s.match(/^(\d+(?:\.\d+)?)(?:h|hr|hour|hours|小时)(?:(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes|分钟|分))?$/);
  if (m) return Math.round(parseFloat(m[1]) * 60 + (m[2] ? parseFloat(m[2]) : 0));
  m = s.match(/^(\d+(?:\.\d+)?)(?:m|min|mins|minute|minutes|分钟|分)$/);
  if (m) return Math.round(parseFloat(m[1]));
  m = s.match(/^(\d+(?:\.\d+)?)(?:h|hr|小时)(\d+(?:\.\d+)?)(?:小时|h)?$/) ;
  if (m) return Math.round(parseFloat(m[1]) * 60 + parseFloat(m[2]));
  m = s.match(/^(\d+(?:\.\d+)?)小时(\d+)分$/);
  if (m) return Math.round(parseFloat(m[1]) * 60 + parseFloat(m[2]));
  return null;
}

export function isNumeric(raw: string): number | null {
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)\s*(?:个|次|天|页|篇|元|km|公里)?$/);
  return m ? parseFloat(m[1]) : null;
}

export function fmtMinutes(min: number): string {
  const h = Math.floor(min / 60), r = min % 60;
  if (h === 0) return r + " 分钟";
  if (r === 0) return h + " 小时";
  return h + " 小时 " + r + " 分钟";
}

export interface SumItem { date: string; display: string; minutes: number | null; numeric: number | null; checked: boolean }
export interface SumResult {
  key: string;
  totalMinutes: number | null;
  totalNumeric: number | null;
  doneMinutes: number | null;
  doneNumeric: number | null;
  openMinutes: number | null;
  openNumeric: number | null;
  items: SumItem[];
  skipped: { date: string; value: string; checked: boolean }[];
}

// 指定日期区间 [from, to]（含端点）对字段 key 求和，按完成状态分桶
export function sumField(tasks: Task[], key: string, from: string, to: string): SumResult {
  const items: SumItem[] = [];
  const skipped: SumResult["skipped"] = [];
  let minutes = 0, numeric = 0, hasMin = false, hasNum = false;
  let doneMin = 0, openMin = 0, doneNum = 0, openNum = 0;
  for (const t of tasks) {
    if (!t.date || t.date < from || t.date > to) continue;
    for (const f of t.fields) {
      if (f.key !== key) continue;
      const dm = parseDurationToMinutes(f.value);
      const dn = isNumeric(f.value);
      if (dm !== null) {
        minutes += dm; hasMin = true;
        if (t.checked) doneMin += dm; else openMin += dm;
        items.push({ date: t.date, display: f.value, minutes: dm, numeric: null, checked: t.checked });
      } else if (dn !== null) {
        numeric += dn; hasNum = true;
        if (t.checked) doneNum += dn; else openNum += dn;
        items.push({ date: t.date, display: f.value, minutes: null, numeric: dn, checked: t.checked });
      } else {
        skipped.push({ date: t.date, value: f.value, checked: t.checked });
      }
    }
  }
  items.sort((x, y) => (x.date === y.date ? 0 : x.date < y.date ? -1 : 1));
  return {
    key,
    totalMinutes: hasMin ? minutes : null,
    totalNumeric: hasNum ? numeric : null,
    doneMinutes: hasMin ? doneMin : null,
    doneNumeric: hasNum ? doneNum : null,
    openMinutes: hasMin ? openMin : null,
    openNumeric: hasNum ? openNum : null,
    items,
    skipped,
  };
}

// ISO 8601 周数：含该年首个周四的那周为第 1 周，周一为一周之始
export function isoWeek(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}
