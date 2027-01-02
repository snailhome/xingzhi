// 行止主视图：Memo 风格 —— 顶部智能录入 + 待办/日历/统计/完成 四个页签

import { ItemView, MarkdownView, Notice, Platform, TFile, WorkspaceLeaf, moment as obsidianMoment } from "obsidian";
import type { Moment } from "moment";
import { setIcon } from "../icons";
import { zbConfirm, zbMoveTarget } from "../dialogs";

// Obsidian 内置 moment：命名空间导入在 esModuleInterop 下丢失调用签名，这里按实际用法补齐类型
interface MomentFactory {
  (): Moment;
  (input: string | Date | Moment, format?: string): Moment;
}
const moment = obsidianMoment as unknown as MomentFactory;
import type XingzhiPlugin from "../main";
import { dailyQuote, EMPTY_TODAY_TEXT, PLUGIN_NAME, TIPS, TIPS_TITLE, VIEW_SUBTITLE } from "../copy";
import { fmtDate, parseNatural } from "../nl-date";
import type { Task } from "../parser";
import { countTags, sumField, fmtMinutes, isoWeek } from "../stats";

export const VIEW_TYPE_XINGZHI = "xingzhi-view";

type TabId = "today" | "calendar" | "stats" | "done";

export class XingzhiView extends ItemView {
  private tab: TabId = "today";
  private selectedDate = fmtDate(new Date());
  private monthRef = moment().startOf("month");
  private statsKey = "";
  private statsFrom = moment().startOf("month").format("YYYY-MM-DD");
  private statsTo = fmtDate(new Date());
  private doneFrom = moment().subtract(30, "days").format("YYYY-MM-DD");
  private doneTo = ""; // 空 = 不限上界（未来日期的任务提前完成也能看到）
  private doneTag = "";
  private doneSel = new Set<string>();
  private static selKey(t: Task): string { return t.path + "#" + t.lineNo; }
  private inputEl!: HTMLTextAreaElement;
  private previewEl!: HTMLElement;
  private panelEl!: HTMLElement;
  private tabsRO?: ResizeObserver;
  private titleNameEl?: HTMLElement;
  private calBarRO?: ResizeObserver;
  private rowMenuEl?: HTMLElement;
  private rowMenuBtn?: HTMLElement;
  private rowMenuCleanup?: () => void;
  private swipeRowEl?: HTMLElement;
  private swipeInnerEl?: HTMLElement;
  private swipeCleanup?: () => void;
  private swipeArmReset?: () => void;
  private swipeSwallow?: () => void; // 收回滑块时吞掉同一次轻点的 pointerup/click，避免误触发打开/勾选
  private tipShowTimer = 0;
  private tipHideTimer = 0;
  private tipEl?: HTMLElement;
  private lastTip = -1;
  private boundaryNotice?: Notice; // 边界/尽头轻提示，滑动开始时清掉，避免残留到下一次手势过程中
  private helpEl?: HTMLElement; // 面板左下角常驻 "?" 技巧入口
  private inputPulseTimer = 0; // 输入框呼吸灯提醒定时器
  private wasDrawerCollapsed = true; // 移动端右栏抽屉开合沿检测（v1.2.81）
  private dateTint = false; // 列表框底色两档交替（v1.2.82）：每次换日翻转，滑动切日后一眼可见
  private lastPulseAt = 0; // 闪烁冷却时间戳，防 layout-change 连发

  constructor(leaf: WorkspaceLeaf, private plugin: XingzhiPlugin) { super(leaf); }

  getViewType() { return VIEW_TYPE_XINGZHI; }
  getDisplayText() { return this.plugin.settings.viewTitle || PLUGIN_NAME; }
  getIcon() { return "gen"; }

  async onOpen() {
    // 默认打开页签（v1.2.81，设置页可选待办/日历）：视图创建时生效
    this.tab = this.plugin.settings.defaultTab;
    this.renderShell();
    this.scheduleTip(12000, 40000);
    this.scheduleInputPulse();
    // 移动端右栏抽屉每次展开，输入框闪一下提示可输入（v1.2.81；主页签模式面板不在抽屉里，不监听）
    if (Platform.isMobileApp && this.plugin.settings.openIn === "right") {
      const rs = this.app.workspace.rightSplit;
      this.wasDrawerCollapsed = !!rs.collapsed;
      this.registerEvent(this.app.workspace.on("layout-change", () => {
        const collapsed = !!rs.collapsed;
        if (!collapsed && this.wasDrawerCollapsed) this.pulseInput();
        this.wasDrawerCollapsed = collapsed;
      }));
    }
  }
  async onClose() {
    window.clearTimeout(this.tipShowTimer);
    window.clearTimeout(this.tipHideTimer);
    window.clearTimeout(this.inputPulseTimer);
    this.tabsRO?.disconnect(); this.calBarRO?.disconnect(); this.closeRowMenu(); this.closeSwipes(); this.contentEl.empty();
  }

  private renderShell() {
    const root = this.contentEl;
    root.empty();
    root.addClass("zb-root");

    const entry = root.createDiv({ cls: "zb-entry" });
    const head = entry.createDiv({ cls: "zb-entry-head" });
    const headMain = head.createDiv({ cls: "zb-entry-head-main" });
    const titleEl = headMain.createDiv({ cls: "zb-entry-title" });
    const brand = titleEl.createSpan({ cls: "zb-brand" }); setIcon(brand, "gen");
    this.titleNameEl = titleEl.createSpan({ text: this.plugin.settings.viewTitle || PLUGIN_NAME });
    titleEl.createSpan({ cls: "zb-ver", text: "v" + this.plugin.manifest.version });
    headMain.createDiv({ cls: "zb-entry-sub", text: VIEW_SUBTITLE });
    this.iconBtn(head, "zb-add-btn", "plus", "添加（回车）", () => { void this.submit(); });
    this.inputEl = entry.createEl("textarea", {
      cls: "zb-input",
      attr: {
        placeholder: "例：明天上午9点提醒我开会 #工作 时长:: 1h",
        rows: "3",
        spellcheck: "false",
        title: "输入并管理计划任务（回车提交，Shift+回车换行\n热键：F7 聚焦输入框",
      },
    });
    this.inputEl.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void this.submit(); return; }
      // ESC 两段式（v1.2.72）：有内容先清空并恢复谚语行，已空再按才失焦
      if (e.key === "Escape") {
        e.preventDefault();
        if (this.inputEl.value) {
          this.inputEl.value = "";
          this.updatePreview();
          this.autoResize();
        } else this.inputEl.blur();
      }
    });
    this.inputEl.addEventListener("input", () => { this.updatePreview(); this.autoResize(); });
    this.autoResize();
    this.previewEl = entry.createDiv({ cls: "zb-preview" });
    this.updatePreview(); // 空闲时输入框下显示当日应景谚语（v1.2.66）

    const tabs = root.createDiv({ cls: "zb-tabs" });
    const tabDefs: { id: TabId; label: string; icon: string; key: string }[] = [
      { id: "today", label: "待办", icon: "square-check", key: "Alt+T" },
      { id: "calendar", label: "日历", icon: "calendar", key: "Alt+C" },
      { id: "stats", label: "统计", icon: "chart", key: "Alt+S" },
      { id: "done", label: "完成", icon: "circle-check", key: "Alt+D" },
    ];
    for (const def of tabDefs) {
      const btn = tabs.createDiv({ cls: "zb-tab" });
      setIcon(btn, def.icon);
      btn.createSpan({ cls: "zb-tab-label", text: def.label });
      btn.setAttr("title", def.label + "（" + def.key + "）");
      if (def.id === this.tab) btn.addClass("is-active");
      btn.addEventListener("click", () => { this.tab = def.id; this.renderShell(); });
    }
    // 页签条横滑切页（v1.2.63，仅移动端引擎内建生效）：左滑=下一页签、右滑=上一页签，首尾循环；
    // 轻点仍是原生切页，横向判定后 preventDefault 吃掉本次手势、不会误触页签按钮
    this.attachHSwipe(tabs, () => false, (dir) => {
      const idx = tabDefs.findIndex((d) => d.id === this.tab);
      if (idx < 0) return;
      this.tab = tabDefs[(idx + dir + tabDefs.length) % tabDefs.length].id;
      this.renderShell();
    });
    // 窄栏时自动收起文字，只留图标（悬浮提示仍可见）
    this.tabsRO?.disconnect();
    this.tabsRO = new ResizeObserver(() => tabs.toggleClass("zb-tabs--mini", tabs.clientWidth > 0 && tabs.clientWidth < 300));
    this.tabsRO.observe(tabs);

    this.panelEl = root.createDiv({ cls: "zb-panel" });
    this.renderPanel();

    // 面板左下角常驻 "?" 技巧入口（v1.2.31；v1.2.34 改为触发底部提示条）：点击在右栏面板下方浮现操作技巧提示，
    // 与不定时轮播同款浮条（可"换一条"），不再弹大模态框——顺带规避移动端模态框被右栏抽屉遮挡导致"点了没反应"
    const help = root.createDiv({ cls: "zb-help" });
    setIcon(help, "help-circle");
    help.setAttr("title", TIPS_TITLE + "（点击查看）");
    this.bindTap(help, () => { this.showTip(); });
    this.helpEl = help;
    if (!Platform.isMobileApp) help.setCssStyles({ bottom: this.bottomClear() + "px" });
  }

  // 桌面端贴底浮元素距面板底的净高：基础 10px，整窗状态栏可见时抬高避让（移动端 sticky 不受影响，返回默认即可）
  private bottomClear(): number {
    if (Platform.isMobileApp) return 10;
    const sb = document.querySelector<HTMLElement>(".status-bar");
    return 10 + (sb && sb.offsetHeight > 0 ? sb.offsetHeight : 0);
  }

  // 轻提示统一入口：完全使用 Obsidian 原生 Notice 的默认样式（v1.2.49 起撤销此前所有自定义——
  // 「标题 + 正文」两段式、字号字重颜色、构建方式全部弃用），只把提示文本交给系统默认提示框显示。
  private notice(msg: string, ms?: number): Notice {
    return new Notice(msg, ms);
  }

  private iconBtn(parent: HTMLElement, cls: string, icon: string, tip: string, onClick: () => void): HTMLButtonElement {
    const b = parent.createEl("button", { cls: "zb-ibtn " + cls, attr: { title: tip, "aria-label": tip } });
    setIcon(b, icon);
    b.addEventListener("click", onClick);
    return b;
  }

  private addOption(sel: HTMLSelectElement, text: string, value: string): HTMLOptionElement {
    const o = sel.createEl("option", { text, value });
    sel.appendChild(o);
    return o;
  }

  // 下拉胶囊（v1.2.31，用户要求与日期控件同风格）：隐藏原生 select 默认外观，套胶囊边框 + 自绘尾部下箭头；
  // 选项弹层仍走系统原生，移动端表现可靠
  private selPill(parent: HTMLElement): HTMLSelectElement {
    const wrap = parent.createDiv({ cls: "zb-selpill" });
    const sel = wrap.createEl("select", { cls: "zb-select" });
    const caret = wrap.createDiv({ cls: "zb-sel-caret" });
    setIcon(caret, "chevron-down");
    return sel;
  }

  // 输入框默认两行，随内容自适应高度，最多展开到 6 行
  private autoResize() {
    const el = this.inputEl;
    el.setCssStyles({ height: "auto" });
    const lh = parseFloat(getComputedStyle(el).lineHeight) || 22;
    const min = lh * 3;
    const max = lh * 6;
    const pad = el.offsetHeight - el.clientHeight;
    const h = el.scrollHeight;
    el.setCssStyles({ height: Math.max(min + pad, Math.min(h, max + pad)) + "px", overflowY: h > max + pad ? "auto" : "hidden" });
  }

  // 外部（日记打开/热键命令）调用：日期联动
  focusDate(ds: string) {
    this.selectedDate = ds;
    this.syncCalRefs();
    this.refresh();
  }
  // 相邻日记跳转：只在已存在的日记日期间前进/后退；taskFilter="open" 只在「有未完成任务」的日期间跳，
  // ="any" 在「有任意任务（含已完成）」的日期间跳（日历页复盘用），false 不过滤
  navDay(delta: number, taskFilter: false | "open" | "any" = false) {
    let dates = this.listDiaryDates();
    if (taskFilter) {
      const hitDates = new Set<string>();
      for (const t of this.plugin.index.allTasks()) if (taskFilter === "any" || !t.checked) hitDates.add(t.date);
      dates = dates.filter((d) => hitDates.has(d));
    }
    let target: string | null = null;
    if (delta > 0) { const n = dates.filter((d) => d > this.selectedDate); target = n.length ? n[0] : null; }
    else { const n = dates.filter((d) => d < this.selectedDate); target = n.length ? n[n.length - 1] : null; }
    if (!target) {
      this.boundaryNotice?.noticeEl.remove(); this.boundaryNotice = undefined; // 同步移除上一条边界提示，连淡出残影一起消掉
      const msg = taskFilter === "open"
        ? (delta > 0 ? "后面没有带待办的日记了" : "前面没有带待办的日记了")
        : taskFilter === "any"
          ? (delta > 0 ? "后面没有带任务的日记了" : "前面没有带任务的日记了")
          : (delta > 0 ? "已是最后一篇日记" : "已是最前一篇日记");
      this.boundaryNotice = this.notice(msg, 2500);
      return;
    }
    this.applyDate(target);
  }
  navWeek(delta: number) {
    this.applyDate(moment(this.selectedDate, "YYYY-MM-DD").add(delta * 7, "days").format("YYYY-MM-DD"));
  }
  private applyDate(ds: string) {
    this.selectedDate = ds;
    this.dateTint = !this.dateTint; // 换日成功即翻转列表底色档（v1.2.82），两档交替提示"日已切换"
    this.syncCalRefs();
    if (this.tab !== "today" && this.tab !== "calendar") { this.tab = "today"; this.renderShell(); }
    else this.refresh();
  }
  private listDiaryDates(): string[] {
    const folder = this.plugin.settings.dailyFolder + "/";
    const out: string[] = [];
    for (const f of this.plugin.app.vault.getMarkdownFiles()) {
      if (!f.path.startsWith(folder)) continue;
      const m = f.name.match(/(\d{4}-\d{2}-\d{2})/);
      if (m && !out.includes(m[1])) out.push(m[1]);
    }
    return out.sort();
  }
  // 点击日历日期：打开对应日记，不存在则确认后从模板创建
  private async openOrCreateDate(ds: string) {
    const path = this.plugin.settings.dailyFolder + "/" + ds + ".md";
    const f = this.plugin.app.vault.getAbstractFileByPath(path);
    if (f instanceof TFile) { await this.plugin.app.workspace.getLeaf(false).openFile(f); this.keepRightDrawer(); return; }
    const ok = await zbConfirm(this.app, "创建日记", ds + " 日记不存在，是否按模板创建？");
    if (!ok) return;
    const nf = await this.plugin.writer.ensureDailyFile(ds);
    await this.plugin.app.workspace.getLeaf(false).openFile(nf);
    this.keepRightDrawer();
  }
  goTab(id: TabId) {
    if (this.tab === id) return;
    this.tab = id;
    this.renderShell();
  }
  backToday() {
    this.selectedDate = fmtDate(new Date());
    this.syncCalRefs();
    if (this.tab !== "today" && this.tab !== "calendar") { this.tab = "today"; this.renderShell(); }
    else this.refresh();
  }
  backThisWeek() {
    this.monthRef = moment().startOf("month");
    this.weekRef = moment();
    this.selectedDate = fmtDate(new Date());
    if (this.tab !== "calendar") this.tab = "calendar";
    this.renderShell();
  }
  // 选中日一变，周/月两引用同时跟随（v1.2.22）：滑动/箭头/打开日记切到相邻篇跨周或跨月时，日历视图必切到相应时段
  private syncCalRefs() {
    this.weekRef = moment(this.selectedDate, "YYYY-MM-DD");
    this.monthRef = moment(this.selectedDate, "YYYY-MM-DD").startOf("month");
  }

  focusInput() { window.setTimeout(() => this.inputEl.focus(), 50); }

  // 预览行（v1.2.66）：输入含日期/时间/标签/属性等匹配信息（或解析告警）时显示识别结果，否则恢复当日应景谚语
  private updatePreview() {
    const raw = this.inputEl.value.trim();
    const quote = dailyQuote("input", fmtDate(new Date()));
    if (!raw) { this.setQuoteLine(quote); return; }
    const r = parseNatural(raw, new Date());
    if (!r.matched.length && !r.time && !r.warnings.length) { this.setQuoteLine(quote); return; }
    const date = r.date || fmtDate(new Date());
    const bits: string[] = ["→ " + date + (r.time ? " " + r.time : "（全天）")];
    if (r.matched.length) bits.push("识别：" + r.matched.join("、"));
    this.previewEl.setText((bits.join(" · ") + (r.warnings.length ? " ⚠ " + r.warnings.join("；") : "")).trim());
    this.previewEl.removeClass("zb-quote");
    this.previewEl.toggleClass("zb-warn", r.warnings.length > 0);
  }

  private setQuoteLine(q: string) {
    this.previewEl.setText(q);
    this.previewEl.addClass("zb-quote");
    this.previewEl.removeClass("zb-warn");
  }

  private async submit() {
    const raw = this.inputEl.value.trim();
    if (!raw) return;
    const r = parseNatural(raw, new Date());
    const date = r.date || fmtDate(new Date());
    const body = r.title || raw; // 解析不出正文时原样保留，绝不丢内容
    if (!body.trim()) return;
    const ok = await this.plugin.writer.addTask(date, body.trim(), r.time);
    if (ok) {
      this.inputEl.value = "";
      this.updatePreview(); // 提交清空后恢复谚语行
      this.autoResize();
      this.selectedDate = date;
      if (this.tab === "calendar") this.monthRef = moment(date).startOf("month");
      this.refresh();
    }
  }

  refresh() { this.closeRowMenu(); this.closeSwipes(); if (this.titleNameEl) this.titleNameEl.setText(this.plugin.settings.viewTitle || PLUGIN_NAME); this.app.workspace.updateOptions(); if (this.panelEl && this.inputEl) this.renderPanel(); }

  private renderPanel() {
    const p = this.panelEl;
    p.empty();
    // 技巧条已并入 .zb-panel，p.empty() 会一并移除——清引用避免指向失效节点，并停掉本轮自动收起计时（下一条由 scheduleTip 轮播）
    this.tipEl = undefined;
    window.clearTimeout(this.tipHideTimer);
    if (this.tab === "today") this.renderToday(p);
    else if (this.tab === "calendar") this.renderCalendar(p);
    else if (this.tab === "stats") this.renderStats(p);
    else this.renderDone(p);
  }

  // 待办/日历列表排序：未完成在前、完成在后（renderTaskList 已分组），
  // 组内按提醒时间升序（早→晚），无 ⏰ 的全天任务沉底，同键再按日记原始行序稳定排列
  private static byTimeThenLine(a: Task, b: Task): number {
    if (a.time && b.time) { if (a.time !== b.time) return a.time < b.time ? -1 : 1; }
    else if (a.time && !b.time) return -1;
    else if (!a.time && b.time) return 1;
    return a.lineNo - b.lineNo;
  }

  // —— 任务列表公共渲染 ——
  // v1.2.70：全部完成时不再插「止于此」分隔语——收束职责已由列表项正上方的应景谚语承担，避免同屏重复；
  // emptyText 传空串表示空列表时不置任何占位文案
  private renderTaskList(host: HTMLElement, tasks: Task[], emptyText?: string) {
    if (!tasks.length) { if (emptyText) host.createDiv({ cls: "zb-empty", text: emptyText }); return; }
    const open = tasks.filter((t) => !t.checked).sort(XingzhiView.byTimeThenLine);
    const done = tasks.filter((t) => t.checked).sort(XingzhiView.byTimeThenLine);
    for (const t of [...open, ...done]) this.renderTaskRow(host, t);
  }

  private static readonly SWIPE_W = 168; // 左滑操作区宽度（px），与 styles.css 的 .zb-swipe 保持一致

  private renderTaskRow(host: HTMLElement, t: Task, sel?: { checked: boolean; onToggle: (on: boolean) => void }) {
    const row = host.createDiv({ cls: "zb-task" + (t.checked ? " is-done" : "") });
    const mobile = Platform.isMobileApp;
    const inner = mobile ? row.createDiv({ cls: "zb-task-inner" }) : row;
    const cb = inner.createEl("input", { type: "checkbox", cls: "zb-check" });
    if (sel) {
      // 已完成页：复选框仅表示选中，不改任务状态
      cb.checked = sel.checked;
      cb.setAttr("title", "选中用于复制/保存");
      cb.addEventListener("change", () => sel.onToggle(cb.checked));
    } else {
      cb.checked = t.checked;
      const onToggle = async () => {
        await this.plugin.writer.toggle(t, cb.checked);
        const f = this.plugin.app.vault.getAbstractFileByPath(t.path);
        if (f instanceof TFile) await this.plugin.index.forceScan(f);
        this.plugin.refreshViews();
        this.plugin.reminders.check();
      };
      cb.addEventListener("change", () => { void onToggle(); });
    }
    if (t.time) inner.createSpan({ cls: "zb-time", text: t.time });
    const titleSpan = inner.createSpan({ cls: "zb-title" });
    const bodyEl = titleSpan.createSpan({ cls: "zb-body", text: t.body || "（无正文）" });
    for (const tag of t.tags) {
      const chip = titleSpan.createSpan({ cls: "zb-chip zb-chip-link", text: "#" + tag });
      chip.setAttr("title", "搜索该标签");
      chip.addEventListener("click", (e) => { e.stopPropagation(); this.openTagSearch(tag); });
    }
    for (const f of t.fields) titleSpan.createSpan({ cls: "zb-field", text: f.key + " :: " + f.value });
    if (!t.date) {
      const m = t.path.match(/(\d{4}-\d{2}-\d{2})/);
      if (m) inner.createSpan({ cls: "zb-date", text: m[1] });
    }
    // 打开定位只响应正文点击；标签走搜索，时间/属性/日期/复选框等其它区域不响应
    bodyEl.setAttr("title", t.raw.trim());
    this.bindTap(bodyEl, () => void this.openAndReveal(t));
    if (mobile) {
      // 移动端：左滑从右侧滑出操作按钮，不再使用弹出菜单
      this.attachRowSwipe(row, inner, t);
      return;
    }
    const moreBtn = row.createSpan({ cls: "zb-open zb-more" });
    setIcon(moreBtn, "more-vertical");
    moreBtn.setAttr("title", "操作");
    this.bindTap(moreBtn, () => {
      if (this.rowMenuEl && this.rowMenuBtn === moreBtn) { this.closeRowMenu(); return; }
      this.openRowMenu(moreBtn, t);
    });
    moreBtn.addEventListener("click", (e) => e.stopPropagation());
  }

  // 移动端左滑手势：上层卡片跟手左移、原地露出垫底操作按钮，松手按方向吸附；
  // 先纵向拖动判定为滚动立即让位；未锁定前露出的按钮不可点，轻点已展开的行可收起
  private attachRowSwipe(row: HTMLElement, inner: HTMLElement, t: Task): void {
    const actions = row.createDiv({ cls: "zb-swipe" });
    actions.addEventListener("pointerdown", (e) => e.stopPropagation()); // 操作区内按下不启动行拖拽
    actions.addEventListener("click", (e) => { if (e.target === actions) this.closeSwipes(); }); // 点露出的空白预留区同样收起
    // 操作区预留三个按钮位（当前放 移动+删除，靠右对齐；锁定位移按已排按钮组宽度自动适配）
    // 移动：收起滑开 → 弹出目标日期选择框（前一天/后一天/指定日期），目标日无日记时询问创建
    this.swipeBtn(actions, "move-right", "移动", async () => {
      if (!row.hasClass("zb-swipe-open")) return; // 未锁定滑开时按钮不可操作
      this.closeSwipes();
      await this.moveTask(t);
    }, "is-move");
    // 删除三段式：锁定露出 → 灰色确认提示期（点击无效）→ 变红后可点执行；
    // 两点式已足够防误触，并绕开移动端模态框被抽屉遮挡的历史问题
    let phase = 0, t1 = 0, t2 = 0;
    const del = this.swipeBtn(actions, "trash", "删除", async () => {
      if (!row.hasClass("zb-swipe-open")) return; // 未锁定滑开时按钮不可操作
      if (phase === 1) { this.notice("请待提示消失、按钮变红后再点确认", 1500); return; } // 灰色期点击不生效但有提示
      if (phase === 2) {
        this.closeSwipes();
        await this.plugin.writer.remove(t);
        return;
      }
      phase = 1;
      del.el.addClass("is-waiting");
      del.label.setText("确认…");
      this.notice("提示消失后点红色按钮确认删除", 2500);
      t1 = window.setTimeout(() => {
        if (phase !== 1) return;
        phase = 2;
        del.el.removeClass("is-waiting");
        del.label.setText("确认删除");
        t2 = window.setTimeout(armReset, 4000);
      }, 2500);
      this.swipeArmReset = armReset;
    }, "is-danger");
    const armReset = () => {
      window.clearTimeout(t1); window.clearTimeout(t2);
      phase = 0;
      del.el.removeClass("is-waiting");
      del.label.setText("删除");
      this.swipeArmReset = undefined;
    };

    let sx = 0, sy = 0, base = 0, dragging = false, decided = false, thr = 0;
    row.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "touch") return;
      // 防御自愈：上一次松手事件被 WebView 吞掉时卡片可能卡在半开位，重新按下先归位再起手
      if (this.swipeRowEl !== row && inner.style.transform) {
        inner.setCssStyles({ transform: "" });
        inner.removeClass("zb-row-lit");
      }
      try { row.setPointerCapture(e.pointerId); } catch { /* 捕获失败降级到隐式捕获 */ }
      sx = e.clientX; sy = e.clientY; dragging = true; decided = false;
      // 到位阈值 = 已排按钮组宽度：卡片右缘滑到按钮左侧即到位（当前移动+删除 2 钮 = 112px），
      // 拖拽最多滑到该位、不暴露未排按钮的空预留位
      thr = this.swipeReveal(row);
      base = this.swipeRowEl === row ? -thr : 0;
      inner.setCssStyles({ transition: "none" });
    });
    row.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!decided) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { dragging = false; inner.setCssStyles({ transition: "" }); return; }
        if (Math.abs(dx) < 6) return;
        decided = true;
      }
      // 露出式：只有上层卡片跟手左移，垫底按钮原地不动；最多滑到按钮左缘（不暴露空预留位）
      const x = Math.max(-thr, Math.min(0, base + dx));
      inner.setCssStyles({ transform: "translateX(" + x + "px)" });
      inner.toggleClass("zb-row-lit", x <= -thr); // 卡片右缘贴到按钮左侧即到位，亮卡片右侧边框作指示
    });
    const finish = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      try { if (row.hasPointerCapture(e.pointerId)) row.releasePointerCapture(e.pointerId); } catch { /* 已自动释放 */ }
      const x = base + (e.clientX - sx);
      inner.setCssStyles({ transition: "" });
      inner.removeClass("zb-row-lit"); // 到位亮灯只是过程提示，松手即熄
      if (decided) {
        // 未到位自动滑回关闭位（transition 恢复后 transform 归零即动画回弹），到位吸附全开
        const open = x <= -thr;
        this.setRowSwipe(row, inner, open);
        if (open) this.armSwipeOutside(row, inner);
      } else if (this.swipeRowEl === row && Math.abs(e.clientY - sy) < 12) {
        this.closeSwipes(); // 轻点展开中的行 = 收起
      }
    };
    row.addEventListener("pointerup", finish);
    row.addEventListener("pointercancel", (e) => {
      dragging = false;
      try { if (row.hasPointerCapture(e.pointerId)) row.releasePointerCapture(e.pointerId); } catch { /* 已自动释放 */ }
      inner.setCssStyles({ transition: "" });
      inner.removeClass("zb-row-lit");
      this.setRowSwipe(row, inner, this.swipeRowEl === row);
    });
    // 触摸劫持（v1.2.43）：判定为横向后 preventDefault + stopPropagation，抢在移动端右栏抽屉拖拽之前，
    // 阻止左滑任务项时抽屉跟手滑出（pointer 事件仍照常驱动卡片位移，两套并行互不影响）
    let tx0 = 0, ty0 = 0, tDec = 0; // 0=未定 1=横向接管 2=放行（纵向/多指）
    row.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 1) { tDec = 2; return; }
      tx0 = e.touches[0].clientX; ty0 = e.touches[0].clientY; tDec = 0;
    }, { passive: true });
    row.addEventListener("touchmove", (e) => {
      const t = e.touches[0]; if (!t) return;
      const dx = t.clientX - tx0, dy = t.clientY - ty0;
      if (tDec === 0 && Math.abs(dx) + Math.abs(dy) >= 8) tDec = Math.abs(dx) > Math.abs(dy) ? 1 : 2;
      if (tDec === 1) { e.preventDefault(); e.stopPropagation(); } // 横向滑动夺走手势，阻止右栏抽屉跟出
    }, { passive: false });
    const touchReset = () => { tDec = 0; };
    row.addEventListener("touchend", touchReset);
    row.addEventListener("touchcancel", touchReset);
  }

  // 左滑操作按钮：pointerup 轻点 + click 双通道触发（仅去重同一次轻点，不吞相邻真实点击），异常可见化提示
  private swipeBtn(parent: HTMLElement, icon: string, label: string, act: () => Promise<void>, cls: string): { el: HTMLElement; label: HTMLElement } {
    const btn = parent.createDiv({ cls: "zb-swipe-btn " + cls });
    setIcon(btn, icon);
    const lab = btn.createSpan({ cls: "zb-swipe-label", text: label });
    let lastPu = 0;
    const run = (viaClick: boolean) => {
      // 只去重同一次轻点 pointerup 之后紧跟的 click，不再做跨点击 700ms 拦截，
      // 避免无效点击（如灰色期）把紧随其后的第一次有效点击一起吞掉
      if (viaClick && Date.now() - lastPu < 700) return;
      if (!viaClick) lastPu = Date.now();
      void act().catch((err) => { this.notice("操作失败：" + (err instanceof Error ? err.message : String(err)), 6000); });
    };
    let sx = 0, sy = 0, st = 0;
    btn.addEventListener("pointerdown", (e) => { sx = e.clientX; sy = e.clientY; st = Date.now(); });
    btn.addEventListener("pointerup", (e) => {
      if (Date.now() - st < 800 && Math.abs(e.clientX - sx) < 15 && Math.abs(e.clientY - sy) < 15) run(false);
    });
    btn.addEventListener("click", (e) => { e.stopPropagation(); run(true); });
    return { el: btn, label: lab };
  }

  // 左滑锁定位移 = 已排按钮组的宽度（操作区靠右对齐，故 = 预留区宽 − 最左按钮的 offsetLeft）：
  // 卡片滑到右缘正好贴住按钮左侧即到位，不暴露未排按钮的空预留位（当前 1 个删除按钮 = 56px）
  private swipeReveal(row: HTMLElement): number {
    const btns = row.querySelectorAll<HTMLElement>(".zb-swipe-btn");
    if (!btns.length) return 0;
    let minLeft = Infinity;
    btns.forEach((b) => { if (b.offsetLeft < minLeft) minLeft = b.offsetLeft; });
    return Math.max(0, Math.min(XingzhiView.SWIPE_W, XingzhiView.SWIPE_W - minLeft));
  }

  private setRowSwipe(row: HTMLElement, inner: HTMLElement, open: boolean): void {
    row.toggleClass("zb-swipe-open", open);
    const reveal = open ? this.swipeReveal(row) : 0;
    inner.setCssStyles({ transform: reveal ? "translateX(-" + reveal + "px)" : "" });
    if (open) { this.swipeRowEl = row; this.swipeInnerEl = inner; }
    else if (this.swipeRowEl === row) { this.swipeRowEl = undefined; this.swipeInnerEl = undefined; }
  }

  // 滑开后点击"除操作按钮以外的任何位置"（卡片正文、复选框、标签、行外空白）都收回滑块，
  // 并吸收这次轻点（吞掉同一次 pointerup/click），避免误触发打开日记/勾选/标签搜索；
  // 捕获 pointerdown，不受内部 stopPropagation 影响
  private armSwipeOutside(row: HTMLElement, inner: HTMLElement): void {
    if (this.swipeCleanup) this.swipeCleanup();
    const outside = (e: Event) => {
      if (e.target instanceof Element && e.target.closest(".zb-swipe-btn")) return; // 点在滑开的按钮上：交给按钮处理，不收起
      this.closeSwipes();
      e.stopPropagation(); // 吸收本次按下
      const swallow = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
      document.addEventListener("pointerup", swallow, true);
      document.addEventListener("click", swallow, true);
      const clear = () => {
        document.removeEventListener("pointerup", swallow, true);
        document.removeEventListener("click", swallow, true);
        if (this.swipeSwallow === clear) this.swipeSwallow = undefined;
      };
      if (this.swipeSwallow) this.swipeSwallow();
      this.swipeSwallow = clear;
      window.setTimeout(clear, 500);
    };
    window.setTimeout(() => document.addEventListener("pointerdown", outside, true), 0);
    this.swipeCleanup = () => document.removeEventListener("pointerdown", outside, true);
    this.swipeRowEl = row;
    this.swipeInnerEl = inner;
  }

  // 刷新/关页/复用 DOM 前收起所有左滑展开态，避免幽灵偏移
  private closeSwipes(): void {
    if (this.swipeArmReset) { this.swipeArmReset(); this.swipeArmReset = undefined; }
    if (this.swipeCleanup) { this.swipeCleanup(); this.swipeCleanup = undefined; }
    if (this.swipeSwallow) { this.swipeSwallow(); this.swipeSwallow = undefined; }
    if (this.swipeRowEl && this.swipeInnerEl) {
      this.swipeRowEl.removeClass("zb-swipe-open");
      this.swipeInnerEl.setCssStyles({ transition: "", transform: "" });
    }
    this.swipeRowEl = undefined;
    this.swipeInnerEl = undefined;
  }
  // 点击任务正文：打开日记并把光标定位到该任务行
  private async openAndReveal(t: Task) {
    const f = this.plugin.app.vault.getAbstractFileByPath(t.path);
    if (!(f instanceof TFile)) { this.notice("找不到日记文件", 4000); return; }
    const leaf = this.plugin.app.workspace.getLeaf(false);
    await leaf.openFile(f);
    if (Platform.isMobileApp) this.keepRightDrawer();
    else this.plugin.app.workspace.revealLeaf(leaf);
    const apply = () => {
      const view = leaf.view as MarkdownView | null;
      const ed = view && view.editor;
      if (!ed || t.lineNo < 0) return;
      try {
        ed.setCursor({ line: t.lineNo, ch: 0 });
        ed.scrollIntoView({ from: { line: t.lineNo, ch: 0 }, to: { line: t.lineNo, ch: 0 } }, true);
      } catch { /* 预览模式等场景无法定位时忽略 */ }
    };
    apply();
    window.setTimeout(apply, 150);
  }

  private closeRowMenu() {
    if (this.rowMenuEl) { this.rowMenuEl.detach(); this.rowMenuEl = undefined; }
    if (this.rowMenuCleanup) { this.rowMenuCleanup(); this.rowMenuCleanup = undefined; }
    this.rowMenuBtn = undefined;
  }

  // 移动端可靠点击：以 pointerdown/up 合成轻点判定，绕过被 WebView 吞掉的 click
  private bindTap(el: HTMLElement, fn: () => unknown): void {
    let sx = 0, sy = 0, st = 0, last = 0;
    const go = () => {
      const now = Date.now();
      if (now - last < 700) return; // 双通道去重：pointerup 先到则 click 抑制，反之亦然
      last = now;
      void Promise.resolve(fn()).catch(() => { /* 异步操作异常不阻断界面 */ });
    };
    el.addEventListener("pointerdown", (e) => { sx = e.clientX; sy = e.clientY; st = Date.now(); });
    el.addEventListener("pointerup", (e) => {
      e.stopPropagation();
      if (Date.now() - st < 600 && Math.abs(e.clientX - sx) < 12 && Math.abs(e.clientY - sy) < 12) go();
    });
    // click 兜底：移动端 WebView 偶发吞掉 pointerup（如 ? 技巧入口点了没反应），双通道保证即时响应
    el.addEventListener("click", (e) => { e.stopPropagation(); go(); });
  }

  // 移动端：面板内打开文件时 Obsidian 会自动收起右栏抽屉，这里立即恢复——
  // 收起只应发生在左划或点击右栏区域之外（app.mobile 为非公开接口，做好探测降级）
  private keepRightDrawer(): void {
    if (!Platform.isMobileApp) return;
    // 主页签模式：面板不在右栏抽屉，恢复右栏反而与内容区手势（任务行左滑等）互相干扰，一律跳过
    if (this.plugin.settings.openIn === "main") return;
    const m = (this.app as unknown as { mobile?: { showRightDrawer?: () => void; openDrawer?: (s: string) => void } }).mobile;
    if (!m) return;
    const show = () => {
      if (typeof m.showRightDrawer === "function") { m.showRightDrawer(); return; }
      if (typeof m.openDrawer === "function") m.openDrawer("right");
    };
    window.setTimeout(show, 60);
    window.setTimeout(show, 300);
  }

  // —— 操作技巧浮条：视图打开期间不定时随机弹一则（≤2 行），10 秒自动收起，可刷新/关闭 ——
  // 输入框呼吸灯一次（v1.2.32 随机轮播 / v1.2.81 右栏展开触发共用）：焦点在框内不打扰，1 秒冷却防连发
  private pulseInput() {
    const el = this.inputEl;
    if (!el || !this.contentEl.isShown() || document.activeElement === el) return;
    const now = Date.now();
    if (now - this.lastPulseAt < 1000) return;
    this.lastPulseAt = now;
    el.removeClass("zb-pulse"); // 先摘再挂，保证动画可重复触发
    window.setTimeout(() => {
      el.addClass("zb-pulse");
      window.setTimeout(() => el.removeClass("zb-pulse"), 2800);
    }, 30);
  }

  private scheduleInputPulse() {
    window.clearTimeout(this.inputPulseTimer);
    this.inputPulseTimer = window.setTimeout(() => {
      this.pulseInput();
      this.scheduleInputPulse();
    }, 180000 + Math.random() * 300000);
  }

  private scheduleTip(minMs: number, maxMs: number) {
    window.clearTimeout(this.tipShowTimer);
    this.tipShowTimer = window.setTimeout(() => {
      if (this.plugin.settings.showTips && !this.tipEl && this.contentEl.isShown()) this.showTip();
      this.scheduleTip(120000, 360000); // 之后每 2~6 分钟随机一轮
    }, minMs + Math.random() * (maxMs - minMs));
  }

  private showTip() {
    let idx = Math.floor(Math.random() * TIPS.length);
    if (idx === this.lastTip && TIPS.length > 1) idx = (idx + 1) % TIPS.length; // 刷新/轮播不连续重样
    this.lastTip = idx;
    this.hideTip();
    // v1.2.58 起：技巧条作为页签内容容器 .zb-panel 的末子，正常流跟在内容之后、随列表滚动（不再 absolute 贴面板底）
    const bar = this.panelEl.createDiv({ cls: "zb-tip" });
    const ico = bar.createDiv({ cls: "zb-tip-ico" });
    setIcon(ico, "bulb");
    bar.createDiv({ cls: "zb-tip-text", text: TIPS[idx] });
    const close = bar.createDiv({ cls: "zb-tip-btn" });
    setIcon(close, "x");
    close.setAttr("title", "关闭本次提示");
    this.bindTap(close, () => { this.hideTip(); this.scheduleTip(60000, 240000); });
    // 桌面端 "?" 按钮仍 absolute 贴底、按状态栏可见高度抬高避让（技巧条已入流无需定位；移动端为 sticky）
    if (!Platform.isMobileApp) this.helpEl?.setCssStyles({ bottom: this.bottomClear() + "px" });
    this.tipEl = bar;
    window.clearTimeout(this.tipHideTimer);
    this.tipHideTimer = window.setTimeout(() => { this.hideTip(); this.scheduleTip(120000, 360000); }, 16000);
  }

  private hideTip() {
    window.clearTimeout(this.tipHideTimer);
    this.tipEl?.detach();
    this.tipEl = undefined;
  }

  // 设置开关即时联动：开→立刻浮出一条并继续轮播，关→收起并停止弹出（轮询仍在，开启即恢复）
  onTipsSettingChanged() {
    if (this.plugin.settings.showTips) { this.showTip(); this.scheduleTip(120000, 360000); }
    else this.hideTip();
  }

  // 竖三点操作菜单：低频操作收纳于此，避免误触
  private openRowMenu(btn: HTMLElement, t: Task) {
    this.closeRowMenu();
    const menu = document.body.createDiv({ cls: "zb-menu" });
    menu.addEventListener("pointerup", () => this.keepRightDrawer());
    const r = btn.getBoundingClientRect();
    menu.setCssStyles({ position: "fixed", top: (r.bottom + 4) + "px", left: Math.max(8, r.right - 132) + "px" });
    const mv = menu.createDiv({ cls: "zb-menu-item" });
    setIcon(mv, "move-right");
    mv.createSpan({ text: "移动任务" });
    this.bindTap(mv, async () => {
      this.closeRowMenu();
      await this.moveTask(t);
    });
    const del = menu.createDiv({ cls: "zb-menu-item" });
    setIcon(del, "trash");
    del.createSpan({ text: "删除任务" });
    this.bindTap(del, async () => {
      this.closeRowMenu();
      const ok = await zbConfirm(this.app, "删除任务", "确定删除这条任务？\n" + t.raw.trim());
      if (!ok) return;
      await this.plugin.writer.remove(t);
      this.plugin.refreshViews();
    });
    this.rowMenuEl = menu;
    this.rowMenuBtn = btn;
    const openedAt = Date.now();
    const outside = (e: Event) => {
      if (Date.now() - openedAt < 350) return;
      if (e.target instanceof Node && menu.contains(e.target)) return;
      this.closeRowMenu();
    };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") this.closeRowMenu(); };
    window.setTimeout(() => document.addEventListener("pointerdown", outside, true), 0);
    document.addEventListener("keydown", esc, true);
    this.rowMenuCleanup = () => { document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", esc, true); };
  }

  // 移动任务：弹目标日期选择框（前一天/后一天/指定日期）→ 该日无日记先询问创建 → 原文原样搬移写入
  private async moveTask(t: Task): Promise<void> {
    const srcDate = t.date || (t.path.match(/(\d{4}-\d{2}-\d{2})/)?.[1] ?? "");
    if (!srcDate) { this.notice("未能定位任务所在日记的日期", 4000); return; }
    // 延后开框已收进 zbMoveTarget/zbConfirm 自身（v1.2.65，坑17），此处直接 await；
    // 目标日无日记时的「创建日记」确认框同样受收口保护
    const target = await zbMoveTarget(this.app, srcDate, t.body || t.raw.trim());
    if (!target) return;
    const folder = this.plugin.settings.dailyFolder.replace(/\/+$/, "");
    const destPath = folder + "/" + target + ".md";
    if (destPath === t.path) { this.notice("任务已在这一天的日记里", 3000); return; }
    if (!(this.app.vault.getAbstractFileByPath(destPath) instanceof TFile)) {
      const ok = await zbConfirm(this.app, "创建日记", target + " 还没有日记。\n要先创建一篇，再把任务移过去吗？");
      if (!ok) return;
    }
    const done = await this.plugin.writer.move(t, target);
    if (done) {
      this.plugin.refreshViews();
      this.plugin.reminders.check();
    }
  }

  private dateNav(bar: HTMLElement, onNav: (delta: number) => void) {
    this.iconBtn(bar, "zb-nav", "chevron-left", "上一篇日记（Alt+,）", () => onNav(-1));
    const label = bar.createDiv({ cls: "zb-nav-label zb-date-link", text: this.selectedDate });
    label.setAttr("title", "打开该日日记");
    label.addEventListener("click", () => void this.openOrCreateDate(this.selectedDate));
    this.iconBtn(bar, "zb-nav", "chevron-right", "下一篇日记（Alt+.）", () => onNav(1));
    this.iconBtn(bar, "zb-today-btn", "locate", "回到今天（Alt+/）", () => this.backToday());
    return label;
  }

  private renderToday(host: HTMLElement) {
    const bar = host.createDiv({ cls: "zb-bar" });
    this.dateNav(bar, (d) => this.navDay(d));
    const tasks = this.plugin.index.tasksByDate(this.selectedDate);
    // 移动端横滑翻日记收进带边框的列表区（v1.2.62，框即滑动范围）：左滑=下一篇、右滑=上一篇「带未完成任务的日记」
    // （只有已完成的自动跳过，尽头自会 Notice）；起点落在任务行上时不介入，让位给任务行左滑操作
    const box = host.createDiv({ cls: "zb-listbox" });
    if (this.dateTint) box.addClass("zb-tint"); // 换日交替底色（v1.2.82）
    this.attachHSwipe(box, (t) => t instanceof Element && !!t.closest(".zb-task"), (dir) => {
      this.navDay(dir, "open");
      this.keepRightDrawer();
    });
    const stat = box.createDiv({ cls: "zb-sub" });
    const openN = tasks.filter((t) => !t.checked).length;
    stat.setText(`未完成 ${openN} · 已完成 ${tasks.length - openN}`);
    // v1.2.70 待办页只列未完成项（已完成数在统计行，明细去日历/完成页看）；全部完成时空列表不置占位文案，
    // 谚语改用 full 池收束（与日历同规则），尚有未完成时用 today 池行动节奏
    // v1.2.73 无任何任务时也不再置「今日行止，皆有其度。」——与谚语行叠成两句重复，谚语即空态文案
    box.createDiv({ cls: "zb-quote-line", text: dailyQuote(tasks.length && !openN ? "full" : "today", this.selectedDate) });
    this.renderTaskList(box, tasks.filter((t) => !t.checked));
  }

  // —— 日历（月/周双模式） ——
  private calMode: "month" | "week" = "week";
  private weekRef = moment();

  // 日历翻页统一入口（头部箭头与移动端滑动共用，遵守「改语义同步所有入口」）
  private calNav(delta: number) {
    if (this.calMode === "month") this.monthRef = this.monthRef.clone().add(delta, "months");
    else this.weekRef = this.weekRef.clone().add(delta * 7, "days");
    this.syncListToCalRange();
    this.refresh();
  }

  // 日历换周/换月（翻页或切模式）后，下方任务列表自动切近该时段第一篇日记；
  // 时段内无日记则落到时段首日（周一或当月 1 日），列表自然放空（v1.2.21，用户要求）
  private syncListToCalRange() {
    const diarySet = this.plugin.index.diaryDates();
    let start: Moment;
    let endStr: string;
    if (this.calMode === "month") {
      start = this.monthRef.clone().startOf("month");
      endStr = this.monthRef.clone().endOf("month").format("YYYY-MM-DD");
    } else {
      const d0 = this.weekRef.day();
      start = this.weekRef.clone().subtract(d0 === 0 ? 6 : d0 - 1, "days");
      endStr = start.clone().add(6, "days").format("YYYY-MM-DD");
    }
    const startStr = start.format("YYYY-MM-DD");
    let hit = startStr;
    for (let d = start.clone(); ; d.add(1, "days")) {
      const ds = d.format("YYYY-MM-DD");
      if (diarySet.has(ds)) { hit = ds; break; }
      if (ds >= endStr) break; // 无日记：保持时段首日，列表显示为空
    }
    this.selectedDate = hit;
    // 两视图引用交叉跟随（v1.2.22，用户要求滑动切日期时日历跟随、跨周/月切到相应时段）：
    // 滑动翻日记走 navDay→applyDate→syncCalRefs 已同步当前模式；这里补另一模式的引用，
    // 保证换周/月切近后（如跨月周落点）两视图与选中日指向同一时段
    if (this.calMode === "week") this.monthRef = moment(this.selectedDate, "YYYY-MM-DD").startOf("month");
    else this.weekRef = moment(this.selectedDate, "YYYY-MM-DD");
  }

  // 移动端日历横向滑动：左滑=下一周/月，右滑=上一周/月（attachHSwipe 通用实现）。
  // 判定为横向后立即 preventDefault + stopPropagation，抢在右栏抽屉拖拽之前，保证切换优先于收栏；
  // 松手再走一次 keepRightDrawer 兜底（第 28 条：右栏只能由区域外点击或约定手势收起）。
  private calSwipeSuppress = 0;

  // 横向滑动翻页通用：touchstart 记起点，|dx|+|dy|≥10 定主轴——横向接管（拦截右栏抽屉拖拽、
  // 整块 0.35 阻尼跟手），纵向放行页面滚动；幅度不足 max(48px, 宽/5) 只回弹不翻页。
  // skip 命中则本次触摸完全不介入（如任务行让位给左滑删除）。仅移动端生效。
  // 拖拽幅度一越过翻页阈值，整块面板对应侧即点亮柔和泛光（左滑亮左侧、右滑亮右侧），回落熄灭——用户不必猜"滑到哪算到位"。
  // 双通道（v1.2.54）：①滑到位——侧向泛光加在整块面板根容器 .zb-root（contentEl），非仅滑动区；
  // ②滑动过程中——上下柔和发散光晕加在本次滑动目标本身（待办 .zb-panel / 日历网格 .zb-cal / 日历详情 .zb-cal-detail），
  // 用它框出"是哪块区域在滑动"。dragging 为真即全程亮上下淡晕，side 非空才亮整块侧向泛光。
  private setEdgeFlash(el: HTMLElement, side: "l" | "r" | null, dragging: boolean) {
    el.toggleClass("zb-drag-vert", dragging);
    this.contentEl.toggleClass("zb-flash-l", side === "l");
    this.contentEl.toggleClass("zb-flash-r", side === "r");
  }
  // 横滑监听每个元素只保留一份：待办页把监听绑在复用的 panelEl 上，renderPanel 的 empty() 只清子节点、
  // 不清 panelEl 自身的监听，若不去重就会随刷新次数累积，导致一次滑动触发多次 navDay、弹出多个边界提示框。
  private swipeH = new WeakMap<HTMLElement, { start: EventListener; move: EventListener; end: EventListener; cancel: EventListener }>();
  private attachHSwipe(el: HTMLElement, skip: (t: EventTarget | null) => boolean, onSwipe: (dir: 1 | -1) => void) {
    if (!Platform.isMobileApp) return;
    const old = this.swipeH.get(el); // 先摘掉本元素上一轮的监听，保证同一手势只结算一次
    if (old) {
      el.removeEventListener("touchstart", old.start);
      el.removeEventListener("touchmove", old.move);
      el.removeEventListener("touchend", old.end);
      el.removeEventListener("touchcancel", old.cancel);
    }
    let sx = 0, sy = 0, dec = 0; // 0=未定 1=横向接管 2=放行
    const start: EventListener = (ev) => {
      const e = ev as TouchEvent;
      this.boundaryNotice?.noticeEl.remove(); this.boundaryNotice = undefined; // 松手后的边界提示不应残留到本次滑动过程中
      this.setEdgeFlash(el, null, false);
      if (e.touches.length !== 1 || skip(e.target)) { dec = 2; return; }
      sx = e.touches[0].clientX; sy = e.touches[0].clientY; dec = 0;
    };
    const move: EventListener = (ev) => {
      const e = ev as TouchEvent;
      const t = e.touches[0];
      if (!t) return;
      const dx = t.clientX - sx, dy = t.clientY - sy;
      if (dec === 0 && Math.abs(dx) + Math.abs(dy) >= 10) dec = Math.abs(dx) > Math.abs(dy) ? 1 : 2;
      if (dec !== 1) return;
      e.preventDefault();
      e.stopPropagation();
      el.setCssStyles({ transform: `translateX(${dx * 0.35}px)` });
      const th = Math.max(48, el.clientWidth / 5);
      this.setEdgeFlash(el, dx <= -th ? "l" : dx >= th ? "r" : null, true);
    };
    const end: EventListener = (ev) => {
      const e = ev as TouchEvent;
      const moved = dec === 1 && e.changedTouches[0] ? e.changedTouches[0].clientX - sx : 0;
      dec = 0;
      el.setCssStyles({ transform: "" });
      this.setEdgeFlash(el, null, false);
      if (Math.abs(moved) < Math.max(48, el.clientWidth / 5)) return;
      onSwipe(moved > 0 ? -1 : 1); // 左滑（moved<0）=下一（+1），右滑=上一（-1）；三处调用统一以此为准
    };
    const cancel: EventListener = () => { dec = 0; el.setCssStyles({ transform: "" }); this.setEdgeFlash(el, null, false); };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", cancel);
    this.swipeH.set(el, { start, move, end, cancel });
  }

  private renderCalendar(host: HTMLElement) {
    const bar = host.createDiv({ cls: "zb-bar zb-cal-bar" });
    // 模式切换
    const modeBox = bar.createDiv({ cls: "zb-cal-modes" });
    for (const mode of ["week", "month"] as const) {
      const b = modeBox.createDiv({ cls: "zb-cal-mode" + (mode === this.calMode ? " is-active" : "") });
      setIcon(b, mode === "month" ? "grid" : "rows");
      b.setAttr("title", mode === "month" ? "月视图" : "周视图");
      b.addEventListener("click", () => {
        this.calMode = mode;
        if (mode === "week") this.weekRef = moment(this.selectedDate, "YYYY-MM-DD");
        this.syncListToCalRange();
        this.refresh();
      });
    }
    this.iconBtn(bar, "zb-nav", "chevron-left", this.calMode === "month" ? "上个月" : "上一周（Alt+Shift+,）", () => this.calNav(-1));
    const label = bar.createDiv({ cls: "zb-nav-label" });
    this.iconBtn(bar, "zb-nav", "chevron-right", this.calMode === "month" ? "下个月" : "下一周（Alt+Shift+.）", () => this.calNav(1));
    this.iconBtn(bar, "zb-today-btn", "locate", (this.calMode === "month" ? "回到本月" : "回到本周") + "（Alt+Shift+/）", () => this.backThisWeek());

    // 按日期分组所有任务
    const byDate = new Map<string, Task[]>();
    for (const t of this.plugin.index.allTasks()) {
      if (!t.date) continue;
      const list = byDate.get(t.date) || [];
      list.push(t);
      byDate.set(t.date, list);
    }

    const showWn = this.plugin.settings.showWeekNumbers && this.calMode === "month";
    const grid = host.createDiv({ cls: "zb-cal" + (this.calMode === "week" ? " zb-cal--week" : "") + (showWn ? " zb-cal--wn" : "") });
    this.attachHSwipe(grid, () => false, (dir) => {
      this.calSwipeSuppress = Date.now(); // 滑动抬起触发的 click 不算点选日期
      this.calNav(dir);
      this.keepRightDrawer();
    }); // 移动端横向滑动翻页（桌面端内部直接返回）
    // 桌面端日历网格上滚鼠标滚轮切周/月（v1.2.71）：上滚=上一周/月、下滚=下一周/月，与头部箭头同走 calNav 单点；
    // 触控板惯性/高清滚轮 deltaY 碎而密，用累计阈值+冷却防止一次轻推连跳数页；preventDefault 兼防面板跟着滚
    let wheelAcc = 0;
    let wheelLock = 0;
    grid.addEventListener("wheel", (e: WheelEvent) => {
      e.preventDefault();
      const now = Date.now();
      if (now < wheelLock) return;
      wheelAcc += e.deltaY;
      if (Math.abs(wheelAcc) < 40) return;
      const dir = wheelAcc > 0 ? 1 : -1;
      wheelAcc = 0;
      wheelLock = now + 220;
      this.calNav(dir);
    }, { passive: false });
    if (showWn) grid.createDiv({ cls: "zb-cal-wd zb-cal-wn-hd", text: "周" });
    for (const wd of ["一", "二", "三", "四", "五", "六", "日"]) grid.createDiv({ cls: "zb-cal-wd", text: wd });
    const todayStr = fmtDate(new Date());
    const diarySet = this.plugin.index.diaryDates();

    // 单个日期格（月/周共用）
    const renderDay = (ds: string) => {
      const cell = grid.createDiv({ cls: "zb-cal-cell" });
      if (ds === todayStr) cell.addClass("is-today");
      if (ds === this.selectedDate) cell.addClass("is-sel");
      cell.addClass(diarySet.has(ds) ? "has-diary" : "no-diary");
      cell.createDiv({ cls: "zb-cal-day", text: ds.slice(8) });
      const tasks = byDate.get(ds) || [];
      const openN = tasks.filter((t) => !t.checked).length;
      const doneN = tasks.length - openN;
      const badge = cell.createDiv({ cls: "zb-cal-badge" });
      const names = (list: Task[]) => {
        const arr = list.slice(0, 8).map((tk) => tk.body || "\uFF08\u65E0\u6B63\u6587\uFF09");
        if (list.length > 8) arr.push("\u2026");
        return arr.join("\u3001");
      };
      if (openN) {
        const p = badge.createSpan({ cls: "zb-pill is-open", text: String(openN) });
        p.setAttr("title", "\u5F85\u529E\uFF1A" + names(tasks.filter((tk) => !tk.checked)));
      }
      if (doneN) {
        const p = badge.createSpan({ cls: "zb-pill is-done", text: String(doneN) });
        p.setAttr("title", "\u5B8C\u6210\uFF1A" + names(tasks.filter((tk) => tk.checked)));
      }
      cell.addEventListener("click", () => {
        if (Date.now() - this.calSwipeSuppress < 500) return; // 滑动翻页抬起后的合成 click 不点选日期
        this.selectedDate = ds; this.refresh(); void this.openOrCreateDate(ds);
      });
    };

    if (this.calMode === "month") {
      label.setText(this.monthRef.format("YYYY 年 M 月"));
      const first = this.monthRef.clone().startOf("month");
      const daysIn = this.monthRef.daysInMonth();
      let lead = first.day() - 1; if (lead < 0) lead = 6; // 周一起排
      const rowMonday = first.clone().subtract(lead, "days");
      const rows = Math.ceil((lead + daysIn) / 7);
      const curMonth = this.monthRef.format("YYYY-MM");
      for (let r = 0; r < rows; r++) {
        const monday = rowMonday.clone().add(r * 7, "days");
        if (showWn) {
          const wn = grid.createDiv({ cls: "zb-cal-wn", text: String(isoWeek(monday.toDate())) });
          wn.setAttr("title", "第 " + isoWeek(monday.toDate()) + " 周（周一起）");
        }
        for (let c = 0; c < 7; c++) {
          const dayDate = monday.clone().add(c, "days");
          if (dayDate.format("YYYY-MM") !== curMonth) { grid.createDiv({ cls: "zb-cal-cell is-blank" }); continue; }
          renderDay(dayDate.format("YYYY-MM-DD"));
        }
      }
    } else {
      // 周模式：weekRef 所在自然周（周一起），仅一行
      const d0 = this.weekRef.day();
      const monday = this.weekRef.clone().subtract(d0 === 0 ? 6 : d0 - 1, "days");
      const sunday = monday.clone().add(6, "days");
      label.empty();
      const wn = this.plugin.settings.showWeekNumbers ? isoWeek(monday.toDate()) : 0;
      const mk = (cls: string, text: string) => label.createSpan({ cls, text });
      const full = mk("zb-lb-full", monday.format("M月D日") + " – " + sunday.format("M月D日") + (wn ? " · " + "\u7b2c" + wn + "\u5468" : ""));
      const mid = mk("zb-lb-mid", monday.format("YYYY年M月") + (wn ? " · " + "\u7b2c" + wn + "\u5468" : ""));
      mk("zb-lb-mid2", monday.format("YYYY年M月"));
      const widthOf = (el: HTMLElement) => { const prev = el.style.display; el.setCssStyles({ display: "inline" }); const w = el.offsetWidth; el.setCssStyles({ display: prev }); return w; };
      const measure = () => {
        label.removeClass("zb-lb-t1"); label.removeClass("zb-lb-t2");
        const others = Array.from(bar.children).reduce((acc, c) => acc + (c as HTMLElement).offsetWidth, 0) - label.offsetWidth;
        const avail = bar.clientWidth - others - 16;
        if (widthOf(full) <= avail) return;
        if (widthOf(mid) <= avail) { label.addClass("zb-lb-t1"); return; }
        label.addClass("zb-lb-t2");
      };
      measure();
      this.calBarRO?.disconnect();
      this.calBarRO = new ResizeObserver(() => measure());
      this.calBarRO.observe(bar);
      for (let i = 0; i < 7; i++) renderDay(monday.clone().add(i, "days").format("YYYY-MM-DD"));
    }

    const sec = host.createDiv({ cls: "zb-cal-detail" });
    // 日历页下方任务列表区同样套边框（v1.2.62，框即滑动范围）横滑翻页，但凡是「带任务的日记」都可跳
    // （含全部完成的日子，便于复盘）；起点在任务卡片上不介入，与上方网格的周/月翻页互不干扰
    const box = sec.createDiv({ cls: "zb-listbox" });
    if (this.dateTint) box.addClass("zb-tint"); // 换日交替底色（v1.2.82）
    this.attachHSwipe(box, (t) => t instanceof Element && !!t.closest(".zb-task"), (dir) => {
      this.navDay(dir, "any");
      this.keepRightDrawer();
    });
    box.createDiv({ cls: "zb-sub", text: this.selectedDate + " 的任务" });
    // 列表项正上方的应景谚语（v1.2.69 按用户截图定位到框内、标题行之下）：
    // 全部完成用 full 池（收束告捷，含"止于此，亦是分寸"），尚有未完用 part 池（留口待续），无任务不显示
    const dayTasks = byDate.get(this.selectedDate) || [];
    if (dayTasks.length) {
      box.createDiv({ cls: "zb-quote-line", text: dailyQuote(dayTasks.every((t) => t.checked) ? "full" : "part", this.selectedDate) });
    }
    const emptyText = this.selectedDate === todayStr ? EMPTY_TODAY_TEXT : "这一天暂无任务";
    // 日历详情照旧列全部任务项（未完成在前，v1.2.70 仅去掉「止于此」分隔语，收束交给上方谚语）
    this.renderTaskList(box, dayTasks, emptyText);
  }

  // —— 统计 ——
  // 点击标签：打开全局搜索视图并以 tag:#标签 搜索
  private openTagSearch(tag: string) {
    const q = "tag:#" + tag;
    try {
      const ws = this.app.workspace;
      const leaf = ws.getLeavesOfType("search")[0] || ws.getLeaf(true);
      void leaf.setViewState({ type: "search", active: true, state: { query: q } });
      void ws.revealLeaf(leaf);
      // 搜索视图已打开时 setViewState 可能不重新触发搜索，延时用内部接口补一次
      window.setTimeout(() => {
        const sc = (leaf.view as unknown as { searchComponent?: { setQuery?: (s: string) => void; search?: () => void; onSearch?: () => void } }).searchComponent;
        if (sc && typeof sc.setQuery === "function") {
          sc.setQuery(q);
          if (typeof sc.search === "function") sc.search();
          else if (typeof sc.onSearch === "function") sc.onSearch();
        }
      }, 120);
    } catch {
      this.notice("打开全局搜索失败，请手动搜索：" + q, 5000);
    }
  }

  // 快选区间计算（v1.2.76）：周以周一为首，与日历视图口径一致
  private quickRange(which: "lm" | "lmt" | "tm" | "tw"): [string, string] {
    const now = moment();
    if (which === "lm") return [now.clone().subtract(1, "months").startOf("month").format("YYYY-MM-DD"), now.clone().subtract(1, "months").endOf("month").format("YYYY-MM-DD")];
    if (which === "lmt") return [now.clone().subtract(1, "months").startOf("month").format("YYYY-MM-DD"), now.format("YYYY-MM-DD")];
    if (which === "tm") return [now.clone().startOf("month").format("YYYY-MM-DD"), now.clone().endOf("month").format("YYYY-MM-DD")];
    const d0 = now.day();
    const mon = now.clone().subtract(d0 === 0 ? 6 : d0 - 1, "days");
    return [mon.format("YYYY-MM-DD"), mon.clone().add(6, "days").format("YYYY-MM-DD")];
  }

  // 快选区间下拉（v1.2.78，替代 v1.2.76/77 的四按钮）：复用 selPill 原生下拉，
  // 默认占位「快选区间」，选中即设定起止并刷新，随后跳回占位，避免与手改的日期框状态错位
  private quickSel(form: HTMLElement, apply: (f: string, t: string) => void) {
    const sel = this.selPill(form);
    this.addOption(sel, "快选区间", "");
    this.addOption(sel, "上月", "lm");
    this.addOption(sel, "上月至今", "lmt");
    this.addOption(sel, "本月", "tm");
    this.addOption(sel, "本周", "tw");
    sel.addEventListener("change", () => {
      const key = sel.value as "lm" | "lmt" | "tm" | "tw";
      sel.value = "";
      if (key) {
        const r = this.quickRange(key);
        apply(r[0], r[1]);
      }
    });
  }

  private renderStats(host: HTMLElement) {
    const tasks = this.plugin.index.allTasks();
    // 起止日期置顶，同时过滤标签统计与属性求和
    const rangeForm = host.createDiv({ cls: "zb-stats-form" });
    const from = rangeForm.createEl("input", { cls: "zb-date-input", type: "date" });
    from.value = this.statsFrom;
    const to = rangeForm.createEl("input", { cls: "zb-date-input", type: "date" });
    to.value = this.statsTo;
    // 快选区间（v1.2.78 下拉版）：设好起止后整页重绘，标签统计与属性求和一起联动
    this.quickSel(rangeForm, (f, t) => {
      from.value = f;
      to.value = t;
      this.statsFrom = f;
      this.statsTo = t;
      this.renderPanel();
    });
    const inRange = tasks.filter(
      (t) => t.date && (!this.statsFrom || t.date >= this.statsFrom) && (!this.statsTo || t.date <= this.statsTo),
    );

    host.createDiv({ cls: "zb-sub zb-sub-gap", text: "标签统计（" + (this.statsFrom || "起·不限") + " ~ " + (this.statsTo || "止·不限") + "）" });
    // 标签列表项正上方的应景谚语（v1.2.69）：标题与标签卡片之间，stats 池随当天
    host.createDiv({ cls: "zb-quote-line", text: dailyQuote("stats", fmtDate(new Date())) });
    const tags = countTags(inRange);
    const tagBox = host.createDiv({ cls: "zb-tagbox" });
    if (!tags.length) tagBox.createDiv({ cls: "zb-empty", text: "区间内暂无标签" });
    const max = tags.length ? tags[0].total : 1;
    for (const sl of tags.slice(0, 30)) {
      const chip = tagBox.createDiv({ cls: "zb-tagstat" });
      chip.createSpan({ cls: "zb-tag-name", text: "#" + sl.tag });
      chip.createSpan({ cls: "zb-tag-num", text: String(sl.total) });
      const bar = chip.createDiv({ cls: "zb-tag-bar" });
      bar.createDiv({ cls: "zb-tag-fill is-open" }).setCssStyles({ width: Math.round((sl.open / max) * 100) + "%" });
      bar.createDiv({ cls: "zb-tag-fill is-done" }).setCssStyles({ width: Math.round((sl.done / max) * 100) + "%" });
      const mini = chip.createDiv({ cls: "zb-tag-mini" });
      mini.createSpan({ cls: "zb-mini-open", text: String(sl.open) });
      mini.createSpan({ cls: "zb-mini-done", text: String(sl.done) });
      chip.setAttr("title", "未完成 " + sl.open + " · 已完成 " + sl.done + "\n点击搜索该标签");
      chip.addEventListener("click", () => this.openTagSearch(sl.tag));
    }

    host.createDiv({ cls: "zb-sub zb-sub-gap", text: "属性求和（如 加班时长:: 2h）" });
    const form = host.createDiv({ cls: "zb-stats-form" });
    const keySel = this.selPill(form);
    const go = form.createEl("button", { cls: "zb-ibtn zb-go", attr: { title: "重新求和" } });
    setIcon(go, "sigma");
    const result = host.createDiv({ cls: "zb-stats-result" });
    const keys: string[] = [];
    for (const tk of inRange) for (const fd of tk.fields) if (!keys.includes(fd.key)) keys.push(fd.key);
    if (!keys.includes(this.statsKey)) this.statsKey = keys[0] || "";
    this.addOption(keySel, "-- 选择属性 --", "");
    for (const k of keys) {
      const o = this.addOption(keySel, k, k);
      if (k === this.statsKey) o.selected = true;
    }
    const run = () => {
      this.statsKey = keySel.value;
      result.empty();
      if (!this.statsKey) { result.createDiv({ cls: "zb-empty", text: "所选区间内没有可统计的属性" }); return; }
      const r = sumField(tasks, this.statsKey, this.statsFrom, this.statsTo);
      const fmtV = (min: number | null, num: number | null) =>
        min !== null ? fmtMinutes(min) : num !== null ? String(Math.round(num * 100) / 100) : "0";
      const card = result.createDiv({ cls: "zb-total-card" });
      card.createDiv({ cls: "zb-total-label", text: this.statsKey + " 合计（" + this.statsFrom + " ~ " + this.statsTo + "）" });
      card.createDiv({ cls: "zb-total-num", text: fmtV(r.totalMinutes, r.totalNumeric) });
      const split = card.createDiv({ cls: "zb-total-split" });
      split.createSpan({ cls: "zb-split is-done", text: "已完成 " + fmtV(r.doneMinutes, r.doneNumeric) });
      split.createSpan({ cls: "zb-split is-open", text: "未完成 " + fmtV(r.openMinutes, r.openNumeric) });
      for (const it of r.items) {
        card.createDiv({ cls: "zb-total-row", text: (it.checked ? "✓" : "○") + " " + it.date + " · " + it.display });
      }
      if (r.skipped.length) {
        card.createDiv({ cls: "zb-skip", text: "无法换算（未计入）：" + r.skipped.map((x) => x.date + " " + x.value).join("，") });
      }
    };
    const onDates = () => {
      this.statsFrom = from.value || this.statsFrom;
      this.statsTo = to.value || this.statsTo;
      this.renderPanel();
    };
    from.addEventListener("change", onDates);
    to.addEventListener("change", onDates);
    go.addEventListener("click", run);
    keySel.addEventListener("change", run);
    run();
  }
  // —— 已完成 ——
  private renderDone(host: HTMLElement) {
    const form = host.createDiv({ cls: "zb-stats-form" });
    const from = form.createEl("input", { cls: "zb-date-input", type: "date" });
    from.value = this.doneFrom;
    const to = form.createEl("input", { cls: "zb-date-input", type: "date" });
    to.value = this.doneTo;
    // 快选区间（v1.2.78 下拉版，与统计页同款）：写回日期框后 run() 会同步 doneFrom/doneTo 并重建列表
    this.quickSel(form, (f, t) => {
      from.value = f;
      to.value = t;
      run();
    });
    const tagSel = this.selPill(form);
    this.addOption(tagSel, "全部标签", "");
    for (const s of countTags(this.plugin.index.allTasks())) {
      const o = this.addOption(tagSel, "#" + s.tag + " (" + s.done + ")", s.tag);
      if (s.tag === this.doneTag) o.selected = true;
    }
    const copyBtn = form.createEl("button", { cls: "zb-ibtn zb-copy-btn", attr: { title: "复制选中项（按日期分组，未选中则复制全部）" } });
    setIcon(copyBtn, "copy");
    const saveBtn = form.createEl("button", { cls: "zb-ibtn zb-save-btn", attr: { title: "将选中项按日期分组追加保存到 笔记/行止存档.md（未选中则保存全部）" } });
    setIcon(saveBtn, "save");
    const allBtn = form.createEl("button", { cls: "zb-ibtn zb-all-btn", attr: { title: "全选 / 全消" } });
    setIcon(allBtn, "list-checks");
    let shown: Task[] = [];
    // 复制/保存格式（v1.2.85，替代 v1.2.84 的逐行日期前缀）：按日期分组——
    // 日期行在前，其后逐行跟该日任务原文，组间空行；日期降序与列表展示一致
    const doneGrouped = (list: Task[]): string => {
      const map = new Map<string, string[]>();
      for (const t of list) {
        const arr = map.get(t.date) || [];
        arr.push(t.raw.trim());
        map.set(t.date, arr);
      }
      return [...map.keys()].sort().reverse()
        .map((d) => d + "\n" + map.get(d)!.join("\n"))
        .join("\n\n");
    };
    const targets = (): Task[] => {
      const sel = shown.filter((t) => this.doneSel.has(XingzhiView.selKey(t)));
      return sel.length ? sel : shown;
    };
    const toClipboard = async (text: string, n: number) => {
      try {
        await navigator.clipboard.writeText(text);
        this.notice("已复制 " + n + " 条任务", 2500);
      } catch {
        this.notice("复制失败，请在日记中手动复制");
      }
    };
    copyBtn.addEventListener("click", () => {
      const items = targets();
      if (!items.length) { this.notice("当前没有可复制的任务", 2500); return; }
      void toClipboard(doneGrouped(items), items.length);
    });
    const onSave = async () => {
      const items = targets();
      if (!items.length) { this.notice("当前没有可保存的任务", 2500); return; }
      const path = "笔记/行止存档.md";
      const existing = this.plugin.app.vault.getAbstractFileByPath(path);
      const range = (this.doneFrom || "起·不限") + " ~ " + (this.doneTo || "止·不限");
      const head = "## 保存于 " + moment().format("YYYY-MM-DD HH:mm") + "（筛选 " + range + "）\n\n";
      const bodyText = doneGrouped(items) + "\n";
      if (existing instanceof TFile) {
        await this.plugin.app.vault.process(existing, (c) => (c.trimEnd() ? c.trimEnd() + "\n\n" : "") + head + bodyText);
      } else {
        await this.plugin.app.vault.create(path, "# 行止存档\n\n" + head + bodyText);
      }
      this.doneSel.clear();
      this.notice("已保存 " + items.length + " 条到 " + path, 3000);
      const f = this.plugin.app.vault.getAbstractFileByPath(path);
      if (f instanceof TFile) await this.plugin.app.workspace.getLeaf(false).openFile(f);
    };
    saveBtn.addEventListener("click", () => { void onSave(); });
    allBtn.addEventListener("click", () => {
      const allSel = shown.length > 0 && shown.every((t) => this.doneSel.has(XingzhiView.selKey(t)));
      this.doneSel.clear();
      if (!allSel) for (const t of shown) this.doneSel.add(XingzhiView.selKey(t));
      this.renderPanel();
    });
    const list = host.createDiv({ cls: "zb-donelist" });
    const run = () => {
      this.doneFrom = from.value;
      this.doneTo = to.value;
      this.doneTag = tagSel.value;
      list.empty();
      let tasks = this.plugin.index.allTasks().filter(
        (t) => t.checked && t.date
          && (!this.doneFrom || t.date >= this.doneFrom)
          && (!this.doneTo || t.date <= this.doneTo),
      );
      if (this.doneTag) tasks = tasks.filter((t) => t.tags.includes(this.doneTag));
      list.createDiv({
        cls: "zb-sub",
        text: `筛选：${this.doneFrom || "起·不限"} ~ ${this.doneTo || "止·不限"} · ${this.doneTag ? "#" + this.doneTag : "全部标签"} · 全库已完成 ${this.plugin.index.allTasks().filter((x) => x.checked).length} 条 · 命中 ${tasks.length} 条`,
      });
      // 列表项正上方的应景谚语（v1.2.69 按用户截图定位）：筛选行与首批卡片之间，done 池随当天
      list.createDiv({ cls: "zb-quote-line", text: dailyQuote("done", fmtDate(new Date())) });
      tasks.sort((a, b) => (a.date === b.date ? a.lineNo - b.lineNo : a.date < b.date ? 1 : -1));
      shown = tasks;
      if (!tasks.length) list.createDiv({ cls: "zb-empty", text: "当前筛选条件下没有已完成任务" });
      let lastDate = "";
      for (const t of tasks) {
        if (t.date !== lastDate) {
          lastDate = t.date;
          const dh = list.createDiv({ cls: "zb-date-head zb-date-link", text: t.date });
          dh.setAttr("title", "打开该日日记");
          dh.addEventListener("click", () => void this.openOrCreateDate(t.date));
        }
        this.renderTaskRow(list, t, {
          checked: this.doneSel.has(XingzhiView.selKey(t)),
          onToggle: (on) => { if (on) this.doneSel.add(XingzhiView.selKey(t)); else this.doneSel.delete(XingzhiView.selKey(t)); },
        });
      }
    };
    [from, to, tagSel].forEach((el) => el.addEventListener("change", run));
    run();
  }
}
