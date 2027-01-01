// 到期提醒：轮询 + fired 持久化 + 启动补提醒

import { Notice, Platform, TFile } from "obsidian";
import { setIcon } from "./icons";
import type { TaskIndex } from "./indexer";
import type { Task } from "./parser";
import { fmtDate } from "./nl-date";
import type XingzhiPlugin from "./main";

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

// Web Audio 合成提示音，无需外部音频资源；missed（补提醒）用更低沉的双音
let audioCtx: AudioContext | null = null;
export function playChime(missed: boolean): void {
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    if (!audioCtx) audioCtx = new Ctor();
    if (audioCtx.state === "suspended") void audioCtx.resume();
    const ctx = audioCtx;
    const freqs = missed ? [523.25, 392.0] : [880.0, 1174.66];
    freqs.forEach((freq, i) => {
      const t0 = ctx.currentTime + i * 0.18;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.22, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.6);
    });
  } catch { /* 环境不支持时静默 */ }
}

// 提醒声音引擎：优先播放 Windows 系统提示音并循环到设定时长，失败回退合成钟声
// 移动端要求用户手势后才允许发声：首次触摸/点击时创建并唤醒 AudioContext
let unlockBound = false;
export function bindAudioUnlock(): void {
  if (unlockBound) return;
  unlockBound = true;
  const unlock = () => {
    try {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      if (!audioCtx) audioCtx = new Ctor();
      if (audioCtx.state === "suspended") void audioCtx.resume();
      if (audioCtx.state === "running") {
        document.removeEventListener("pointerdown", unlock, true);
        document.removeEventListener("touchstart", unlock, true);
      }
    } catch { /* 忽略 */ }
  };
  document.addEventListener("pointerdown", unlock, true);
  document.addEventListener("touchstart", unlock, true);
}

let activeAudio: HTMLAudioElement | null = null;
let stopTimer: number | null = null;
let chimeTimer: number | null = null;

export function stopReminderSound(): void {
  if (stopTimer !== null) { window.clearTimeout(stopTimer); stopTimer = null; }
  if (chimeTimer !== null) { window.clearInterval(chimeTimer); chimeTimer = null; }
  if (activeAudio) {
    try { activeAudio.pause(); activeAudio.currentTime = 0; } catch { /* 忽略 */ }
    activeAudio = null;
  }
}

function loopChime(seconds: number, missed: boolean): void {
  playChime(missed);
  const until = Date.now() + seconds * 1000;
  chimeTimer = window.setInterval(() => {
    if (Date.now() >= until) { stopReminderSound(); return; }
    playChime(missed);
  }, 1400);
}

export function playReminderSound(seconds: number, missed: boolean): void {
  stopReminderSound();
  const secs = Math.max(1, seconds);
  if (Platform.isMobileApp) { loopChime(secs, missed); return; }
  const file = missed ? "Alarm01.wav" : "Windows Notify System Generic.wav";
  try {
    const a = new Audio("file:///C:/Windows/Media/" + encodeURIComponent(file));
    a.loop = true;
    a.volume = 0.9;
    let fell = false;
    const fallback = () => {
      if (fell) return;
      fell = true;
      if (stopTimer !== null) { window.clearTimeout(stopTimer); stopTimer = null; }
      loopChime(secs, missed);
    };
    a.addEventListener("error", fallback, { once: true });
    const p = a.play();
    if (p && typeof p.catch === "function") p.catch(fallback);
    activeAudio = a;
    stopTimer = window.setTimeout(() => stopReminderSound(), secs * 1000);
  } catch {
    loopChime(secs, missed);
  }
}

export class ReminderService {
  private timer: number | null = null;
  private wakeCleanup: (() => void) | null = null;
  private plugin: XingzhiPlugin;

  constructor(plugin: XingzhiPlugin, private index: TaskIndex) { this.plugin = plugin; }

  start() {
    this.stop();
    if (!this.plugin.settings.remindEnabled) return;
    bindAudioUnlock();
    this.bindWake();
    this.catchUp();
    this.timer = window.setInterval(() => this.check(), Math.max(5, this.plugin.settings.pollSeconds) * 1000);
  }

  stop() {
    if (this.timer !== null) { window.clearInterval(this.timer); this.timer = null; }
    if (this.wakeCleanup) { this.wakeCleanup(); this.wakeCleanup = null; }
  }

  // 移动端切后台/锁屏时 Android 会冻结 WebView 定时器：回到前台立即补查一次，避免到点无提醒
  private bindWake(): void {
    if (this.wakeCleanup) return;
    const onWake = () => {
      if (document.visibilityState !== "visible") return;
      window.setTimeout(() => { this.check(); this.catchUp(); }, 1200);
    };
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("pageshow", onWake);
    this.wakeCleanup = () => {
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("pageshow", onWake);
    };
  }

  restart() { this.stop(); this.start(); }

  private key(date: string, t: Task): string {
    return `${date}|${t.time}|${hash(t.raw)}`;
  }

  private fire(t: Task, date: string, missed: boolean, withSound = true) {
    const fired = this.plugin.getFired();
    const k = this.key(date, t);
    if (fired[k]) return;
    fired[k] = Date.now();
    this.plugin.persistData();
    const prefix = missed ? "补提醒 · " : "⏰ ";
    const title = t.body || "待办任务";
    const secs = Math.max(1, this.plugin.settings.reminderDuration || 10);
    const notice = new Notice("", secs * 1000);
    const nel = notice.noticeEl;
    nel.empty();
    nel.addClass("zb-notice");
    const nbody = nel.createDiv({ cls: "zb-notice-body" });
    nbody.createDiv({ cls: "zb-notice-line1", text: prefix + t.time + " · " + title });
    nbody.createDiv({ cls: "zb-notice-line2", text: "来自 " + date + " 的日记" });
    const nclose = nel.createDiv({ cls: "zb-notice-close" });
    setIcon(nclose, "x");
    nclose.setAttr("title", "关闭提醒");
    nclose.addEventListener("click", () => { stopReminderSound(); notice.hide(); });
    if (withSound && this.plugin.settings.soundEnabled) playReminderSound(secs, missed);
    if (this.plugin.settings.systemNotification && !Platform.isMobileApp) {
      try {
        const n = new Notification("行止提醒", { body: `${t.time} ${title}`, tag: k });
        n.onclick = () => {
          const f = this.plugin.app.vault.getAbstractFileByPath(t.path);
          if (f instanceof TFile) this.plugin.app.workspace.getLeaf(false).openFile(f);
        };
      } catch { /* 移动端或环境不支持时静默 */ }
    }
  }

  check() {
    if (!this.plugin.settings.remindEnabled) return;
    const now = new Date();
    const today = fmtDate(now);
    const nowMin = now.getHours() * 60 + now.getMinutes();
    for (const t of this.index.tasksByDate(today)) {
      if (t.checked || !t.time) continue;
      const [h, m] = t.time.split(":").map(Number);
      if (h * 60 + m <= nowMin) this.fire(t, today, false);
    }
  }

  // 补提醒：过去 missedWindowHours 内未勾选的到期任务
  catchUp() {
    const fired = this.plugin.getFired();
    const now = new Date();
    const windowMs = this.plugin.settings.missedWindowHours * 3600 * 1000;
    const due: { t: Task; date: string }[] = [];
    for (const t of this.index.allTasks()) {
      if (t.checked || !t.time || !t.date) continue;
      const [y, mo, d] = t.date.split("-").map(Number);
      const [h, mi] = t.time.split(":").map(Number);
      const at = new Date(y, mo - 1, d, h, mi, 0, 0);
      if (at.getTime() <= now.getTime() && now.getTime() - at.getTime() <= windowMs && !fired[this.key(t.date, t)]) {
        due.push({ t, date: t.date });
      }
    }
    due.sort((a, b) => (a.date + a.t.time) < (b.date + b.t.time) ? -1 : 1);
    due.slice(0, 5).forEach(({ t, date }, i) => this.fire(t, date, true, i === 0));
  }
}
