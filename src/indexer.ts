// 任务索引：扫描 日记/ 目录建立缓存，vault 事件增量更新

import { TFile, Vault } from "obsidian";
import { parseNote, type Task } from "./parser";

export class TaskIndex {
  private byPath = new Map<string, Task[]>();
  private suppressed = new Map<string, number>(); // path -> 过期时间戳（自身写入防回环）
  private timers = new Map<string, number>();
  public onChange: (() => void) | null = null;

  constructor(private vault: Vault, private getFolder: () => string) {}

  suppress(path: string) { this.suppressed.set(path, Date.now() + 3000); }

  isSuppressed(path: string): boolean {
    const until = this.suppressed.get(path);
    if (until === undefined) return false;
    if (Date.now() > until) { this.suppressed.delete(path); return false; }
    return true;
  }

  inFolder(path: string): boolean {
    const folder = this.getFolder().replace(/\/+$/, "");
    return path.startsWith(folder + "/") && path.endsWith(".md");
  }

  async refreshAll() {
    this.byPath.clear();
    const files = this.vault.getFiles().filter((f) => this.inFolder(f.path));
    for (const f of files) await this.scanFile(f);
    this.emit();
  }

  // 已有日记的日期集合：从已扫描文件名提取 YYYY-MM-DD，含没有任何任务的空日记
  diaryDates(): Set<string> {
    const s = new Set<string>();
    for (const p of this.byPath.keys()) {
      const m = p.match(/(\d{4}-\d{2}-\d{2})/);
      if (m) s.add(m[1]);
    }
    return s;
  }

  async scanFile(f: TFile) {
    try {
      const content = await this.vault.cachedRead(f);
      this.byPath.set(f.path, parseNote(f.path, content));
    } catch {
      this.byPath.delete(f.path);
    }
  }

  touch(f: TFile) {
    const prev = this.timers.get(f.path);
    if (prev) window.clearTimeout(prev);
    this.timers.set(f.path, window.setTimeout(() => {
      void (async () => {
        this.timers.delete(f.path);
        await this.scanFile(f);
        this.emit();
      })();
    }, 350));
  }

  remove(path: string) { this.byPath.delete(path); this.emit(); }

  async forceScan(f: TFile) { this.suppressed.delete(f.path); await this.scanFile(f); this.emit(); }

  private emit() { if (this.onChange) this.onChange(); }

  allTasks(): Task[] {
    const out: Task[] = [];
    for (const list of this.byPath.values()) out.push(...list);
    return out;
  }

  tasksByDate(date: string): Task[] {
    const out: Task[] = [];
    for (const list of this.byPath.values()) for (const t of list) if (t.date === date) out.push(t);
    return out;
  }
}
