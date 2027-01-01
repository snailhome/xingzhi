# 行止 · Xingzhi

**简体中文** · [English](README.en.md)

**行止有度，动静不失其时。**  
*Move and pause in time.*

行有其时，止有其度。

行止是一款 Obsidian 待办插件，以「行止有度」为理念，帮你梳理待办、安排节奏、标记完成与搁置，让清单既有行动力，也有分寸感。

> 时止则止，时行则行，动静不失其时。——《周易·艮卦》

## 能做什么

- **一句话录入**：用中文写下日期与时间，输入时实时预览解析结果，回车写入对应日记。
- **今日行止**：按日查看待办，打勾即回写日记；今日无任务时留白，全部完成时收束。
- **日历**：周视图与月视图切换，一眼看清每天的未完成与已完成数量。
- **统计**：按日期区间统计标签分布，汇总数值与时长属性。
- **完成**：按日期与标签筛选，选中后可复制，或追加保存到归档。
- **提醒**：到点在 Obsidian 内提醒；桌面端可同时发出系统通知与提示音，重新打开后补提醒错过的任务。
- **技巧提示**：面板打开时不定时在底部随机浮出一则操作技巧，10 秒自动收起，可刷新换一条或关闭。
- **日记即数据**：任务保存在 `日记/YYYY-MM-DD.md` 的 Markdown 任务行里，不锁在插件内部。

## 任务行格式

```markdown
- [ ] ⏰ 09:00 提醒我开会 #工作 时长:: 1h
- [x] ⏰ 14:00 牙复诊 #生活
- [ ] 写周报 #工作 加班时长:: 2h
```

- 任务记录在它「发生或到期那一天」的日记里（明天 9 点的会，写进明天的日记）。
- `⏰ HH:mm` 为提醒时间；没有 `⏰` 视为全天任务。
- `#标签` 与 `属性:: 值` 供统计使用，也兼容 Dataview 的 `[属性:: 值]` 写法。
- 多行任务由 Shift+回车录入，续行缩进两格，仍属同一条任务。

## 安装

1. 将 `manifest.json`、`main.js`、`styles.css` 放入 `<文库>/.obsidian/plugins/xingzhi/`。
2. 在 Obsidian 的第三方插件设置中启用「行止」。
3. 按需在「行止」设置中确认日记目录、日记模板、提醒方式与标题名称。

## 使用

- 点击左侧栏图标，或在命令列表中搜索「打开行止」。
- 常用快捷键：`F7` 聚焦输入框；`Alt+T / C / S / D` 切换待办、日历、统计、完成；`Alt+,` / `Alt+.` 切换相邻日记；`Alt+/` 回到今天。
- 已完成的归档默认追加保存到 `笔记/行止存档.md`。

## 开发

```bash
npm install
npm run build
npm test
```

源码位于 `src/`，纯逻辑模块（自然语言日期解析、任务行解析、统计）通过 `test/run.mjs` 做回归测试。

---

## English

**Xingzhi (行止)** is a diary-based task manager for Obsidian. Tasks live as plain Markdown task lines inside your daily notes — nothing is hidden in a private database, and the notes stay fully readable and editable without the plugin.

Highlights:

- Natural-language capture, e.g. `明天上午9点提醒我开会 #工作 时长:: 1h` (date / time / tag / field parsing with a live preview)
- Four tabs: Today, Calendar (week-first, month view optional), Stats (date-range filter over tags and numeric fields), Done (select, copy, or append to an archive note)
- Due-time reminders: in-app notice with chime (system sound on desktop), catch-up for missed reminders, per-device dedupe
- Rotating usage tips: a random hint surfaces at the panel bottom every few minutes and auto-dismisses in 10 seconds
- Mobile-friendly: right-drawer stays open when opening a diary, touch-probe button handling, keyboard-safe layout
- Full English guide: [README.en.md](README.en.md)
