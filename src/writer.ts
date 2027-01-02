// 任务写入/勾选回写：全部走 vault.process 原子操作，锚点失配即放弃

import { App, Notice, TFile } from "obsidian";
import type { Task } from "./parser";
import type { TaskIndex } from "./indexer";
import type { XingzhiSettings } from "./settings";

const WEEK_CN = ["日", "一", "二", "三", "四", "五", "六"];

const FALLBACK_TEMPLATE = `---
日期: {{DATE}}
---

# {{DATE}} 周{{WEEK}}

## 待办

## 随手记

## 今日复盘
`;

export class TaskWriter {
  constructor(private app: App, private index: TaskIndex, private getSettings: () => XingzhiSettings) {}

  private parseDate(dateStr: string): Date {
    const [y, m, d] = dateStr.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  // 渲染日记模板：手工替换 tp.date.now 模式，其余 Templater 语法置空
  private async renderDailyContent(dateStr: string): Promise<string> {
    const d = this.parseDate(dateStr);
    const week = WEEK_CN[d.getDay()];
    const fmt = (f: string) =>
      f.replace(/YYYY/g, String(d.getFullYear()))
        .replace(/MM/g, d.getMonth() + 1 < 10 ? "0" + (d.getMonth() + 1) : String(d.getMonth() + 1))
        .replace(/DD/g, d.getDate() < 10 ? "0" + d.getDate() : String(d.getDate()))
        .replace(/dddd/g, "周" + week)
        .replace(/ddd/g, "周" + week);
    let content: string | null = null;
    const tpl = this.app.vault.getAbstractFileByPath(this.getSettings().templatePath);
    if (tpl instanceof TFile) {
      try {
        content = (await this.app.vault.cachedRead(tpl))
          .replace(/<%\s*tp\.date\.now\(\s*"([^"]+)"[^%]*?%>/g, (_m, f) => fmt(String(f)))
          .replace(/<%[\s\S]*?%>/g, "");
      } catch { content = null; }
    }
    if (content === null) content = FALLBACK_TEMPLATE.replace(/{{DATE}}/g, dateStr).replace(/{{WEEK}}/g, week);
    return content;
  }

  async ensureDailyFile(dateStr: string): Promise<TFile> {
    const folder = this.getSettings().dailyFolder.replace(/\/+$/, "");
    const dir = this.app.vault.getAbstractFileByPath(folder);
    if (!dir) {
      try { await this.app.vault.createFolder(folder); } catch { /* 并发创建时忽略 */ }
    }
    const path = folder + "/" + dateStr + ".md";
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) return existing;
    this.index.suppress(path);
    const content = await this.renderDailyContent(dateStr);
    return await this.app.vault.create(path, content);
  }

  // 把任务行插入「## 待办」标题下；无标题则追加文末
  private insertIntoContent(content: string, line: string): string {
    const lines = content.split(/\r?\n/);
    const idx = lines.findIndex((l) => /^#{1,4}\s*待办\s*$/.test(l.trim()));
    if (idx === -1) return content.replace(/\s*$/, "") + "\n" + line + "\n";
    let at = idx + 1;
    while (at < lines.length && lines[at].trim() === "") at++;
    if (at < lines.length && /^\s*-\s+\[\s?\]\s*$/.test(lines[at])) {
      lines[at] = line; // 顶替模板留下的空任务占位
      return lines.join("\n");
    }
    if (at === idx + 1) { lines.splice(at, 0, line, ""); return lines.join("\n"); }
    lines.splice(at, 0, line);
    return lines.join("\n");
  }

  async addTask(dateStr: string, bodyText: string, time: string | null): Promise<boolean> {
    const file = await this.ensureDailyFile(dateStr);
    // 多行正文：续行缩进两格，保持为同一个列表项
    const bodyNorm = bodyText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l).join("\n  ");
    const line = "- [ ]" + (time ? " ⏰ " + time : "") + " " + bodyNorm;
    this.index.suppress(file.path);
    let ok = true;
    await this.app.vault.process(file, (content) => {
      const next = this.insertIntoContent(content, line);
      if (next === content) ok = false;
      return next;
    });
    if (ok) {
      await this.index.forceScan(file);
      new Notice("已写入 " + file.name.replace(".md", "") + " 的待办", 4000);
    }
    return ok;
  }

  private sameLine(a: string, b: string): boolean {
    return a.trim().replace(/\s+/g, " ") === b.trim().replace(/\s+/g, " ");
  }

  async toggle(task: Task, checked: boolean): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(task.path);
    if (!(file instanceof TFile)) { new Notice("找不到日记文件", 4000); return; }
    let failed = false;
    this.index.suppress(task.path);
    await this.app.vault.process(file, (content) => {
      const lines = content.split(/\r?\n/);
      const first = task.raw.split("\n")[0];
      let i = task.lineNo >= 0 && task.lineNo < lines.length && this.sameLine(lines[task.lineNo], first)
        ? task.lineNo
        : lines.findIndex((l) => this.sameLine(l, first));
      if (i === -1) { failed = true; return content; }
      const m = lines[i].match(/^(\s*-\s+\[)([ xX])(\].*)$/);
      if (!m) { failed = true; return content; }
      lines[i] = m[1] + (checked ? "x" : " ") + m[3];
      return lines.join("\n");
    });
    if (failed) new Notice("任务行已被修改，未执行勾选，请刷新后重试", 6000);
    else await this.index.forceScan(file);
  }

  // 删除任务行：锚点校验同 toggle，行内容不符则放弃
  async remove(task: Task): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(task.path);
    if (!(file instanceof TFile)) { new Notice("找不到日记文件", 4000); return; }
    let failed = false;
    this.index.suppress(task.path);
    await this.app.vault.process(file, (content) => {
      const lines = content.split(/\r?\n/);
      const first = task.raw.split("\n")[0];
      const i = task.lineNo >= 0 && task.lineNo < lines.length && this.sameLine(lines[task.lineNo], first)
        ? task.lineNo
        : lines.findIndex((l) => this.sameLine(l, first));
      if (i === -1) { failed = true; return content; }
      lines.splice(i, task.raw.split("\n").length);
      return lines.join("\n");
    });
    if (failed) new Notice("任务行已被修改，未执行删除，请刷新后重试", 6000);
    else { await this.index.forceScan(file); new Notice("已删除任务", 2500); }
  }

  // 移动任务：从源日记删掉原行（锚点校验同 remove），把原文原样插入目标日期日记——
  // 勾选状态、⏰ 时间、续行、标签全部保留；目标日无日记则按模板新建（ensureDailyFile）
  async move(task: Task, toDate: string): Promise<boolean> {
    const src = this.app.vault.getAbstractFileByPath(task.path);
    if (!(src instanceof TFile)) { new Notice("找不到日记文件", 4000); return false; }
    const rawLines = task.raw.replace(/\s+$/, "").split("\n");
    const first = rawLines[0];
    let failed = false;
    this.index.suppress(src.path);
    await this.app.vault.process(src, (content) => {
      const lines = content.split(/\r?\n/);
      const i = task.lineNo >= 0 && task.lineNo < lines.length && this.sameLine(lines[task.lineNo], first)
        ? task.lineNo
        : lines.findIndex((l) => this.sameLine(l, first));
      if (i === -1) { failed = true; return content; }
      lines.splice(i, rawLines.length);
      return lines.join("\n");
    });
    if (failed) { new Notice("任务行已被修改，未执行移动，请刷新后重试", 6000); return false; }
    await this.index.forceScan(src);
    const dest = await this.ensureDailyFile(toDate);
    this.index.suppress(dest.path);
    await this.app.vault.process(dest, (content) => this.insertIntoContent(content, rawLines.join("\n")));
    await this.index.forceScan(dest);
    new Notice("已移动任务到 " + toDate, 3000);
    return true;
  }
}
