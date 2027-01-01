// OB 主题风格的模态确认框，替代系统 confirm()

import { App, Modal } from "obsidian";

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
    this.tap(no, () => this.settle(false));
    this.tap(yes, () => this.settle(true));
  }

  // 移动端按钮 click 可能被 WebView 吞掉：pointerup 轻点 + click 双通道，700ms 去重
  private tap(el: HTMLElement, fn: () => void): void {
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
    m.open();
  });
}
