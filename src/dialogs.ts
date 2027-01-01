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
    no.addEventListener("click", () => this.settle(false));
    yes.addEventListener("click", () => this.settle(true));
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
