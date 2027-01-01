# Xingzhi

[简体中文](README.md) · **English**

**Move and pause in time.**

**Move in time, pause with measure.**

Xingzhi is a calm todo plugin for Obsidian. Move and pause with measure — organize tasks, set pace, mark what is done or set aside.

> 时止则止，时行则行，动静不失其时。——《周易·艮卦》
>
> Rest when it is time to rest; move when it is time to move. In movement and stillness, do not miss the right time. — *I Ching, Hexagram Gen*

## What it does

- **Quick capture**: write dates and times in natural Chinese; see the parsed result as you type, then press Enter to save it to the right daily note.
- **Today**: review tasks by day and check them off to write back to the note. Empty days stay quiet; finished days come to rest.
- **Calendar**: switch between week and month views to see open and completed counts at a glance.
- **Stats**: count tags over a date range, and sum numeric or duration fields.
- **Done**: filter completed tasks by date and tag, copy a selection, or append it to an archive.
- **Reminders**: get an in-app reminder when a task is due. On desktop, Xingzhi can also send a system notification and play a sound, and it catches up on missed reminders after reopening.
- **Usage tips**: while the panel is open, a random operation tip surfaces at the bottom every few minutes and auto-dismisses in 10 seconds; refresh for another or close it.
- **Notes are the source of truth**: tasks live as Markdown task lines in `日记/YYYY-MM-DD.md`, not inside the plugin.

## Task line format

```markdown
- [ ] ⏰ 09:00 提醒我开会 #工作 时长:: 1h
- [x] ⏰ 14:00 牙复诊 #生活
- [ ] 写周报 #工作 加班时长:: 2h
```

- A task lives in the daily note for the day it happens or is due.
- `⏰ HH:mm` sets a reminder time; without it, the task is for the whole day.
- `#tags` and `field:: value` feed the stats; Dataview-style `[field:: value]` is also supported.
- For multi-line tasks, press Shift+Enter and indent continuation lines by two spaces so they stay part of the same task.

## Installation

1. Copy `manifest.json`, `main.js`, and `styles.css` into `<vault>/.obsidian/plugins/xingzhi/`.
2. Enable **Xingzhi** in Obsidian's community plugins settings.
3. Adjust the daily folder, template, reminders, and display title in Xingzhi's settings if needed.

## Usage

- Click the ribbon icon, or search for “打开行止” in the command list.
- Default shortcuts: `F7` focuses the input; `Alt+T / C / S / D` switch between Today, Calendar, Stats, and Done; `Alt+,` / `Alt+.` move between daily notes; `Alt+/` returns to today.
- Archived completed tasks are appended to `笔记/行止存档.md`.

## Development

```bash
npm install
npm run build
npm test
```

The source lives in `src/`. Pure logic modules — natural-language date parsing, task line parsing, and stats — are covered by `test/run.mjs`.
