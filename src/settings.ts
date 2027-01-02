// 插件设置

import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import type XingzhiPlugin from "./main";
import { playReminderSound } from "./reminder";
import { AUTHOR, PLUGIN_NAME, PLUGIN_NAME_EN, QUOTE, SET_MOTTO, SLOGAN, normalizeViewTitle } from "./copy";
import { VIEW_TYPE_XINGZHI } from "./views/xingzhi-view";
import { setIcon } from "./icons";

export interface XingzhiSettings {
  dailyFolder: string;        // 日记目录
  templatePath: string;       // 日记模板
  remindEnabled: boolean;     // 到期提醒开关
  pollSeconds: number;        // 轮询间隔（秒）
  missedWindowHours: number;  // 启动补提醒窗口（小时）
  systemNotification: boolean;// 同时弹系统通知
  soundEnabled: boolean;      // 提醒伴随提示音
  reminderDuration: number;   // 提醒持续秒数（浮窗与声音时长）
  openOnStartup: boolean;     // 启动时自动打开行止
  viewTitle: string;          // 行止显示名称
  showWeekNumbers: boolean;   // 日历显示 ISO 周数
  showTips: boolean;          // 面板底部不定时显示操作技巧提示
  openIn: "right" | "main";   // 停靠位置：右栏 / 主页签
  defaultTab: "today" | "calendar"; // 默认打开页签（v1.2.81）
  openAsHome: boolean;        // 主页签时：作为首页打开并锁定页签
}

export const DEFAULT_SETTINGS: XingzhiSettings = {
  dailyFolder: "日记",
  templatePath: "配置/模板/模板-日记.md",
  remindEnabled: true,
  pollSeconds: 30,
  missedWindowHours: 24,
  systemNotification: true,
  soundEnabled: true,
  reminderDuration: 10,
  openOnStartup: true,
  viewTitle: PLUGIN_NAME,
  showWeekNumbers: true,
  showTips: true,
  openIn: "right",
  defaultTab: "today",
  openAsHome: false,
};

interface HotkeyDef { mode?: string; key?: string; modifiers?: string[] }

export class XingzhiSettingTab extends PluginSettingTab {
  private page: "basic" | "hotkeys" = "basic";

  constructor(app: App, private plugin: XingzhiPlugin) { super(app, plugin); }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const headEl = containerEl.createDiv({ cls: "zb-set-head" });
    const setHeadTitle = headEl.createDiv({ cls: "zb-set-title" });
    const brand = setHeadTitle.createSpan({ cls: "zb-brand" }); setIcon(brand, "gen");
    setHeadTitle.createSpan({ text: PLUGIN_NAME + " \u00b7 " + PLUGIN_NAME_EN });
    setHeadTitle.createSpan({ cls: "zb-ver", text: "v" + this.plugin.manifest.version });
    headEl.createDiv({ cls: "zb-set-sub", text: SET_MOTTO });
    headEl.createDiv({ cls: "zb-set-slogan", text: SLOGAN });
    headEl.createDiv({ cls: "zb-set-quote", text: QUOTE });
    headEl.createDiv({ cls: "zb-set-author", text: "作者 \u00b7 " + AUTHOR });
    const nav = containerEl.createDiv({ cls: "zb-set-nav" });
    const tab = (label: string, page: "basic" | "hotkeys") => {
      const b = nav.createEl("button", { cls: "zb-set-nav-btn", text: label });
      if (this.page === page) b.addClass("is-active");
      b.addEventListener("click", () => { if (this.page !== page) { this.page = page; this.display(); } });
    };
    tab("基本设置", "basic");
    tab("热键表", "hotkeys");
    const host = containerEl.createDiv();
    if (this.page === "basic") this.renderBasic(host);
    else void this.renderHotkeys(host);
  }

  private renderBasic(host: HTMLElement): void {
    const heading = (text: string) => host.createDiv({ cls: "zb-setting-heading", text });

    // 分组就近：界面与启动 → 日记数据 → 提醒
    heading("界面与启动");
    new Setting(host).setName("标题名称").setDesc("界面顶部显示的名称，默认：行止")
      .addText((t) => t.setPlaceholder(PLUGIN_NAME).setValue(this.plugin.settings.viewTitle)
        .onChange(async (v) => { this.plugin.settings.viewTitle = normalizeViewTitle(v); await this.plugin.persist(); this.plugin.refreshViews(); }));
    new Setting(host).setName("启动时打开行止")
      .addToggle((t) => t.setValue(this.plugin.settings.openOnStartup)
        .onChange(async (v) => { this.plugin.settings.openOnStartup = v; await this.plugin.persist(); }));
    new Setting(host).setName("显示位置").setDesc("行止面板停靠位置：右侧边栏，或主编辑区的独立页签")
      .addDropdown((d) => d.addOption("right", "右侧栏").addOption("main", "主页签")
        .setValue(this.plugin.settings.openIn)
        .onChange(async (v) => { this.plugin.settings.openIn = v as "right" | "main"; await this.plugin.persist(); this.plugin.relocateView(); }));
    new Setting(host).setName("作为首页打开").setDesc("选择「主页签」时生效：启动 Obsidian 即自动打开行止，并把该页签锁定（固定在最前、不被关闭/顶替）")
      .addToggle((t) => t.setValue(this.plugin.settings.openAsHome)
        .onChange(async (v) => { this.plugin.settings.openAsHome = v; await this.plugin.persist(); this.plugin.applyHomePin(); }));
    new Setting(host).setName("默认打开页签").setDesc("新打开的行止面板落在哪个页签；已打开的面板改动会立即切过去")
      .addDropdown((d) => d.addOption("today", "待办").addOption("calendar", "日历")
        .setValue(this.plugin.settings.defaultTab)
        .onChange(async (v) => {
          this.plugin.settings.defaultTab = v as "today" | "calendar";
          await this.plugin.persist();
          const id = this.plugin.settings.defaultTab;
          // 已打开的面板即时切换（goTab 相同则自不动作）
          this.app.workspace.getLeavesOfType(VIEW_TYPE_XINGZHI).forEach((leaf) => {
            const view = leaf.view as { goTab?: (t: "today" | "calendar") => void };
            view.goTab?.(id);
          });
        }));
    new Setting(host).setName("日历显示周数").setDesc("月视图每行左侧显示 ISO 周数，周视图标题附带周数")
      .addToggle((t) => t.setValue(this.plugin.settings.showWeekNumbers)
        .onChange(async (v) => { this.plugin.settings.showWeekNumbers = v; await this.plugin.persist(); this.plugin.refreshViews(); }));
    new Setting(host).setName("显示操作技巧提示").setDesc("行止面板打开时，不定时在底部浮出一条操作技巧（不超过两行），10 秒自动收起；可刷新换一条或关闭")
      .addToggle((t) => t.setValue(this.plugin.settings.showTips)
        .onChange(async (v) => { this.plugin.settings.showTips = v; await this.plugin.persist(); this.plugin.tipsSettingChanged(); }));

    heading("日记数据");
    new Setting(host).setName("日记目录").setDesc("任务写入该目录下的 YYYY-MM-DD.md")
      .addText((t) => t.setPlaceholder("日记").setValue(this.plugin.settings.dailyFolder)
        .onChange(async (v) => { this.plugin.settings.dailyFolder = v.trim() || "日记"; await this.plugin.persist(); await this.plugin.reindex(); }));
    new Setting(host).setName("日记模板").setDesc("创建未来日记时使用的模板（支持 tp.date.now 简单语法）")
      .addText((t) => t.setValue(this.plugin.settings.templatePath)
        .onChange(async (v) => { this.plugin.settings.templatePath = v.trim(); await this.plugin.persist(); }));

    heading("提醒");
    new Setting(host).setName("到期提醒").setDesc("到点在 Obsidian 内弹出通知")
      .addToggle((t) => t.setValue(this.plugin.settings.remindEnabled)
        .onChange(async (v) => { this.plugin.settings.remindEnabled = v; await this.plugin.persist(); this.plugin.restartReminders(); }));
    new Setting(host).setName("轮询间隔（秒）").setDesc("检查到期任务的频率，最小 5 秒")
      .addText((t) => t.setValue(String(this.plugin.settings.pollSeconds))
        .onChange(async (v) => { const n = parseInt(v, 10); if (n >= 5) { this.plugin.settings.pollSeconds = n; await this.plugin.persist(); this.plugin.restartReminders(); } }));
    new Setting(host).setName("补提醒窗口（小时）").setDesc("Obsidian 重新打开后，补提醒该窗口内错过的到期任务")
      .addText((t) => t.setValue(String(this.plugin.settings.missedWindowHours))
        .onChange(async (v) => { const n = parseInt(v, 10); if (n >= 0) { this.plugin.settings.missedWindowHours = n; await this.plugin.persist(); } }));
    new Setting(host).setName("声音提醒").setDesc("桌面端优先播放系统提示音（补提醒用闹钟音），移动端或失败时播放合成钟声")
      .addToggle((t) => t.setValue(this.plugin.settings.soundEnabled)
        .onChange(async (v) => { this.plugin.settings.soundEnabled = v; await this.plugin.persist(); }))
      .addButton((b) => b.setButtonText("试听").setCta().onClick(() => { playReminderSound(2, false); new Notice("试听：系统提示音（2 秒）", 2500); }));
    new Setting(host).setName("提醒持续时间（秒）").setDesc("右上角提醒浮窗与提示音的持续时长，默认 10 秒")
      .addText((t) => t.setValue(String(this.plugin.settings.reminderDuration))
        .onChange(async (v) => { const n = parseInt(v, 10); if (n >= 1) { this.plugin.settings.reminderDuration = n; await this.plugin.persist(); } }));
    new Setting(host).setName("系统通知").setDesc("同时调用系统通知横幅（仅桌面端生效）")
      .addToggle((t) => t.setValue(this.plugin.settings.systemNotification)
        .onChange(async (v) => { this.plugin.settings.systemNotification = v; await this.plugin.persist(); }));
  }

  // 热键表：manifest 默认绑定 + 文库 .obsidian/hotkeys.json 用户覆盖 = 当前生效值
  private async renderHotkeys(host: HTMLElement): Promise<void> {
    let overrides: Record<string, HotkeyDef[]> = {};
    try {
      const raw = await this.app.vault.adapter.read(this.app.vault.configDir + "/hotkeys.json");
      overrides = JSON.parse(raw) as Record<string, HotkeyDef[]>;
    } catch { /* 无覆盖文件时按默认处理 */ }

    const fmtMod = (m: string): string => (m === "Meta" ? "Win" : m === "Mod" ? "Ctrl" : m);
    const fmtKey = (k?: string): string => {
      if (!k) return "";
      const map: Record<string, string> = { Escape: "Esc", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", " ": "空格" };
      return map[k] || k;
    };
    const fmt = (h: HotkeyDef): string =>
      [...(h.modifiers || []).map(fmtMod), fmtKey(h.key)].filter(Boolean).join("+") || "—";

    new Setting(host).setName("热键调整").setDesc("下表为当前生效的热键；如需修改，请到 Obsidian 设置 → 快捷键 中搜索「行止」")
      .addButton((b) => b.setButtonText("前往快捷键设置").setCta().onClick(() => {
        const s = (this.app as unknown as { setting?: { openTabById?: (id: string) => void } }).setting;
        if (s && typeof s.openTabById === "function") s.openTabById("hotkeys");
        else new Notice("请手动打开 设置 → 快捷键", 4000);
      }));

    const cmds = ((this.plugin.manifest as unknown as { commands?: { id: string; name: string; hotkeys?: HotkeyDef[] }[] }).commands) || [];
    const table = host.createEl("table", { cls: "zb-hk-table" });
    const thead = table.createEl("thead").createEl("tr");
    thead.createEl("th", { text: "命令" });
    thead.createEl("th", { text: "当前热键" });
    thead.createEl("th", { text: "来源" });
    const tbody = table.createEl("tbody");
    for (const c of cmds) {
      const full = this.plugin.manifest.id + ":" + c.id;
      const ov = overrides[full];
      const eff = ov !== undefined ? ov : (c.hotkeys || []);
      const src = ov !== undefined ? "自定义" : eff.length ? "默认" : "未设置";
      const tr = tbody.createEl("tr");
      tr.createEl("td", { text: c.name });
      tr.createEl("td", { text: eff.length ? eff.map(fmt).join(" / ") : "—" });
      tr.createEl("td", { text: src });
    }
  }
}
