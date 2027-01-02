// OB 主题风格的模态框：确认框 zbConfirm + 移动目标选择 zbMoveTarget

import { App, Modal } from "obsidian";
import { fmtDate } from "./nl-date";

// 移动端按钮 click 可能被 WebView 吞掉：pointerup 轻点 + click 双通道，700ms 去重
function tap(el: HTMLElement, fn: () => void): void {
  let sx = 0, sy = 0, st = 0, last = 0;
  const go = () => {
    const now = Date.now();
    if (now - last < 700) return;
    last = now;
    fn();
  };
  el.addEventListener("pointerdown", (e) => { sx = e.clientX; sy = e.clientY; st = Date.now(); });
  el.addEventListener("pointerup", (e) => {
    if (Date.now() - st < 800 && Math.abs(e.clientX - sx) < 15 && Math.abs(e.clientY - sy) < 15) go();
  });
  el.addEventListener("click", go);
}

// 日期偏移：YYYY-MM-DD ± n 天（本地历，无时区漂移）
function shiftDate(base: string, days: number): string {
  const [y, m, d] = base.split("-").map(Number);
  return fmtDate(new Date(y, m - 1, d + days));
}

class ZbConfirmModal extends Modal {
  onResolve: (v: boolean) => void = () => {};
  private settled = false;

  constructor(app: App, private title: string, private body: string) { super(app); }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("zb-confirm");
    contentEl.createEl("h3", { text: this.title });
    if (this.body) contentEl.createDiv({ cls: "zb-confirm-body", text: this.body });
    const btns = contentEl.createDiv({ cls: "zb-confirm-btns" });
    const no = btns.createEl("button", { text: "取消" });
    const yes = btns.createEl("button", { text: "确定", cls: "mod-cta" });
    tap(no, () => this.settle(false));
    tap(yes, () => this.settle(true));
  }

  private settle(v: boolean) {
    if (this.settled) return;
    this.settled = true;
    this.onResolve(v);
    this.close();
  }

  onClose() { this.settle(false); this.contentEl.empty(); }
}

export function zbConfirm(app: App, title: string, body: string): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const m = new ZbConfirmModal(app, title, body);
    m.onResolve = resolve;
    // 统一延后 80ms 开框：调用链常起于 pointerup（含模态框按钮自己关闭后微任务里续开的下一层框），
    // 同步 open 会被同次轻点合成的 click 落在框外触发"点框外即关"秒关，表现为"按了没反应"（坑17 收口）
    window.setTimeout(() => m.open(), 80);
  });
}

// 移动任务的日期选择框：前一天/后一天快捷键 + 指定日期输入，返回目标日期或 null（取消）
class ZbMoveModal extends Modal {
  onResolve: (v: string | null) => void = () => {};
  private settled = false;

  constructor(app: App, private baseDate: string, private taskText: string) { super(app); }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("zb-confirm");
    contentEl.createEl("h3", { text: "移动任务" });
    contentEl.createDiv({ cls: "zb-confirm-body", text: this.taskText });
    const prev = shiftDate(this.baseDate, -1);
    const next = shiftDate(this.baseDate, 1);
    const quick = contentEl.createDiv({ cls: "zb-confirm-btns zb-move-quick" });
    const pb = quick.createEl("button", { text: "前一天 · " + prev.slice(5) });
    pb.setAttr("title", "移动到 " + prev);
    const nb = quick.createEl("button", { text: "后一天 · " + next.slice(5) });
    nb.setAttr("title", "移动到 " + next);
    tap(pb, () => this.settle(prev));
    tap(nb, () => this.settle(next));
    const pick = contentEl.createDiv({ cls: "zb-move-pick" });
    const inp = pick.createEl("input", { type: "date", cls: "zb-date-input" });
    inp.value = this.baseDate;
    const go = pick.createEl("button", { text: "移动到该日", cls: "mod-cta" });
    const cancel = pick.createEl("button", { text: "取消" });
    tap(go, () => {
      const v = inp.value;
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) this.settle(v);
    });
    tap(cancel, () => this.settle(null));
  }

  private settle(v: string | null) {
    if (this.settled) return;
    this.settled = true;
    this.onResolve(v);
    this.close();
  }

  onClose() { this.settle(null); this.contentEl.empty(); }
}

export function zbMoveTarget(app: App, baseDate: string, taskText: string): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    const m = new ZbMoveModal(app, baseDate, taskText);
    m.onResolve = resolve;
    window.setTimeout(() => m.open(), 80); // 同 zbConfirm：延后开框避开本次点按的事件尾巴
  });
}
