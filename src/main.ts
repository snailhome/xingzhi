// 行止插件入口

import { addIcon, Platform, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { TaskIndex } from "./indexer";
import { TaskWriter } from "./writer";
import { ReminderService } from "./reminder";
import { XingzhiView, VIEW_TYPE_XINGZHI } from "./views/xingzhi-view";
import { DEFAULT_SETTINGS, XingzhiSettingTab, type XingzhiSettings } from "./settings";
import { normalizeViewTitle } from "./copy";
import { fmtDate } from "./nl-date";
import { BRAND_ICON_SVG } from "./icons";

// fired 提醒去重记录：经 App#saveLocalStorage 存各设备本地（不随文库同步——
// 否则一台提醒过后，另一台同步到记录就会静默跳过）；超过 7 天的记录自动清理
const FIRED_LS_KEY = "xingzhi-fired";
const FIRED_KEEP_MS = 7 * 24 * 3600 * 1000;

export default class XingzhiPlugin extends Plugin {
  settings: XingzhiSettings = DEFAULT_SETTINGS;
  index!: TaskIndex;
  writer!: TaskWriter;
  reminders!: ReminderService;
  private fired: Record<string, number> = {};

  async onload() {
    const data = ((await this.readData()) || {}) as { settings?: Partial<XingzhiSettings>; fired?: Record<string, number> };
    this.settings = Object.assign({}, DEFAULT_SETTINGS, data.settings || {});
    this.settings.viewTitle = normalizeViewTitle(this.settings.viewTitle);
    this.fired = (this.app.loadLocalStorage(FIRED_LS_KEY) as Record<string, number> | null) || {};
    // 兼容旧版：把 data.json 里尚未过期的 fired 一次性并入本地
    if (data.fired) {
      const cutoff0 = Date.now() - FIRED_KEEP_MS;
      for (const [k, v] of Object.entries(data.fired)) {
        if (this.fired[k] === undefined && v > cutoff0) this.fired[k] = v;
      }
    }

    this.index = new TaskIndex(this.app.vault, () => this.settings.dailyFolder);
    this.index.onChange = () => this.refreshViews();
    this.writer = new TaskWriter(this.app, this.index, () => this.settings);
    this.reminders = new ReminderService(this, this.index);

    this.registerView(VIEW_TYPE_XINGZHI, (leaf) => new XingzhiView(leaf, this));

    // 品牌图标「艮 ☶」注册为 Obsidian 自定义图标，供 ribbon 与视图页签使用
    addIcon("gen", BRAND_ICON_SVG);
    this.addRibbonIcon("gen", "打开行止", () => { void this.activateView(); });
    this.addCommand({ id: "open-view", name: "打开行止", callback: () => { void this.activateView(); } });
    this.addCommand({ id: "focus-input", name: "聚焦任务输入框", callback: () => { void this.activateView(); } });
    this.addCommand({
      id: "open-today",
      name: "打开今日日记（不存在则创建）",
      callback: async () => {
        const f = await this.writer.ensureDailyFile(fmtDate(new Date()));
        await this.app.workspace.getLeaf(false).openFile(f);
      },
    });
    this.addCommand({ id: "prev-day", name: "上一篇日记", callback: () => this.withView((v) => v.navDay(-1)) });
    this.addCommand({ id: "next-day", name: "下一篇日记", callback: () => this.withView((v) => v.navDay(1)) });
    this.addCommand({ id: "prev-week", name: "上一周", callback: () => this.withView((v) => v.navWeek(-1)) });
    this.addCommand({ id: "back-today", name: "回到今天", callback: () => this.withView((v) => v.backToday()) });
    this.addCommand({ id: "switch-today", name: "切到待办", callback: () => this.withView((v) => v.goTab("today")) });
    this.addCommand({ id: "switch-calendar", name: "切到日历", callback: () => this.withView((v) => v.goTab("calendar")) });
    this.addCommand({ id: "switch-stats", name: "切到统计", callback: () => this.withView((v) => v.goTab("stats")) });
    this.addCommand({ id: "switch-done", name: "切到完成", callback: () => this.withView((v) => v.goTab("done")) });
    this.addCommand({ id: "back-week", name: "回到本周/本月", callback: () => this.withView((v) => v.backThisWeek()) });
    this.addCommand({ id: "next-week", name: "下一周", callback: () => this.withView((v) => v.navWeek(1)) });
    this.addSettingTab(new XingzhiSettingTab(this.app, this));

    const onFile = (f: import("obsidian").TAbstractFile | null) => {
      if (!f || !(f instanceof TFile) || !f.path.endsWith(".md")) return;
      if (!this.index.inFolder(f.path) || this.index.isSuppressed(f.path)) return;
      this.index.touch(f);
    };
    this.registerEvent(this.app.vault.on("create", (f) => onFile(f)));
    this.registerEvent(this.app.vault.on("modify", (f) => onFile(f)));
    this.registerEvent(this.app.vault.on("delete", (f) => { if (f instanceof TFile) this.index.remove(f.path); }));
    this.registerEvent(this.app.vault.on("rename", (f, oldPath) => { this.index.remove(oldPath); onFile(f); }));
    // 打开某天日记时，行止日期自动跟随
    this.registerEvent(this.app.workspace.on("file-open", (f) => {
      if (!f || !(f instanceof TFile) || !f.path.endsWith(".md")) return;
      if (!this.index.inFolder(f.path)) return;
      const mm = f.name.match(/(\d{4}-\d{2}-\d{2})/);
      if (!mm) return;
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_XINGZHI)) {
        (leaf.view as XingzhiView).focusDate(mm[1]);
      }
    }));

    this.app.workspace.onLayoutReady(async () => {
      await this.index.refreshAll();
      this.reminders.start();
      if (this.settings.openOnStartup || (this.settings.openIn === "main" && this.settings.openAsHome)) void this.activateView();
      this.refreshViews();
    });
  }

  onunload() { this.reminders.stop(); }

  refreshViews() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_XINGZHI)) {
      (leaf.view as XingzhiView).refresh();
    }
  }

  // 技巧提示开关即时生效：开→马上浮出一条，关→收起当前并停摆（视图内自判设置）
  tipsSettingChanged() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_XINGZHI)) {
      (leaf.view as XingzhiView).onTipsSettingChanged();
    }
  }

  private withView(fn: (v: XingzhiView) => void) {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_XINGZHI);
    if (leaves.length) { fn(leaves[0].view as XingzhiView); return; }
    void this.activateView().then(() => {
      const l = this.app.workspace.getLeavesOfType(VIEW_TYPE_XINGZHI);
      if (l.length) fn(l[0].view as XingzhiView);
    }).catch(() => { /* 定位失败时忽略 */ });
  }

  async activateView() {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_XINGZHI);
    let leaf: WorkspaceLeaf | null = existing[0] || null;
    if (!leaf) {
      leaf = this.settings.openIn === "main"
        ? this.app.workspace.getLeaf(true)
        : this.app.workspace.getRightLeaf(false);
      if (!leaf) return;
      await leaf.setViewState({ type: VIEW_TYPE_XINGZHI, active: true });
    }
    this.applyHomePin();
    await this.app.workspace.revealLeaf(leaf);
    (leaf.view as XingzhiView).focusInput();
  }

  // 主页签 + 作为首页：锁定行止页签（固定、不被关闭/顶替）；右栏或非首页则解除锁定
  applyHomePin() {
    const pin = this.settings.openIn === "main" && this.settings.openAsHome;
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_XINGZHI)) {
      try { leaf.setPinned(pin); } catch { /* 旧版本无 setPinned */ }
    }
  }

  // 切换显示位置：关掉现有行止页签，按新位置重开
  relocateView() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_XINGZHI)) leaf.detach();
    void this.activateView();
  }

  getFired(): Record<string, number> { return this.fired; }

  // 桌面端与移动端各用独立配置文件（同一 data.json 会随 Syncthing 双端同步、互相覆盖）
  private pluginDir(): string {
    return this.app.vault.configDir + "/plugins/" + this.manifest.id;
  }
  private dataFilePath(): string {
    return this.pluginDir() + "/" + (Platform.isMobileApp ? "data-mobile.json" : "data.json");
  }
  private async readData(): Promise<any> {
    const adapter = this.app.vault.adapter;
    const file = this.dataFilePath();
    try {
      if (await adapter.exists(file)) return JSON.parse(await adapter.read(file));
    } catch { /* 读失败按无数据处理 */ }
    // 移动端首次：从共享 data.json 迁移一份作为初始值，避免设置丢失
    if (Platform.isMobileApp) {
      try {
        const legacy = this.pluginDir() + "/data.json";
        if (await adapter.exists(legacy)) return JSON.parse(await adapter.read(legacy));
      } catch { /* 无旧数据 */ }
    }
    return null;
  }
  private async writeData(data: any): Promise<void> {
    await this.app.vault.adapter.write(this.dataFilePath(), JSON.stringify(data, null, 2));
  }

  async persist() {
    const cutoff = Date.now() - FIRED_KEEP_MS;
    for (const k of Object.keys(this.fired)) { if (this.fired[k] < cutoff) delete this.fired[k]; }
    this.app.saveLocalStorage(FIRED_LS_KEY, this.fired)
    await this.writeData({ settings: this.settings });
  }
  persistData() { void this.persist(); }
  restartReminders() { this.reminders.restart(); }
  async reindex() { await this.index.refreshAll(); }
}
