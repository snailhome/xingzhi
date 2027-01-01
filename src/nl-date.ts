// 自然语言日期时间解析（中文 + 英文，纯规则，无外部依赖，可独立单测）

export interface NlParseResult {
  date: string | null;   // YYYY-MM-DD，未识别则为 null（调用方默认今天）
  time: string | null;   // HH:mm
  title: string;         // 去掉日期/时间词后的任务正文（保留 #标签 与 k:: v 字段）
  matched: string[];     // 命中的短语（用于录入预览提示）
  warnings: string[];    // 解析警告
}

const CN_DIGITS: Record<string, number> = {
  零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};

export function pad2(n: number): string { return n < 10 ? "0" + n : "" + n; }

export function fmtDate(d: Date): string {
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}

export function cn2num(s: string): number | null {
  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  if (s === "半") return 0.5;
  if (s.length === 1 && CN_DIGITS[s] !== undefined) return CN_DIGITS[s];
  const m = s.match(/^(?:([一二三四五六七八九])?十(?:([一二三四五六七八九]))?)$/);
  if (m) {
    const t = m[1] ? CN_DIGITS[m[1]] : 1;
    const o = m[2] ? CN_DIGITS[m[2]] : 0;
    return t * 10 + o;
  }
  return null;
}

function startOfDay(d: Date): Date { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function addDays(d: Date, n: number): Date { const r = new Date(d); r.setDate(r.getDate() + n); return r; }

// 保护 k:: v 内联字段不被日期解析误伤
function protectFields(text: string): { text: string; saved: string[] } {
  const saved: string[] = [];
  const out = text.replace(/[^\s:#][^\s:#]*::\s*[^\s#][^\n#]*/g, (m) => {
    saved.push(m.trim());
    return "\uE000" + (saved.length - 1) + "\uE001";
  });
  return { text: out, saved };
}
function restoreFields(text: string, saved: string[]): string {
  return text.replace(/\uE000(\d+)\uE001/g, (_m, i) => " " + saved[+i] + " ");
}

const EN_MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const EN_WEEKDAYS: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const EN_NUMS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const EN_PERIODS: Record<string, string> = { morning: "上午", noon: "中午", afternoon: "下午", evening: "晚上", night: "晚上" };

function enNum(s: string): number | null {
  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  return EN_NUMS[s.toLowerCase()] ?? null;
}

// 月份-日期智能归年：太远的前半年归到去年，太远的过去日归到明年
function yearSmart(now: Date, mo: number, d: number): Date {
  const DAY = 86400000;
  let cand = new Date(now.getFullYear(), mo, d);
  if (cand.getTime() - now.getTime() > 182 * DAY) cand = new Date(now.getFullYear() - 1, mo, d);
  else if (startOfDay(now).getTime() - cand.getTime() > 182 * DAY) cand = new Date(now.getFullYear() + 1, mo, d);
  return cand;
}

const PERIOD = "(凌晨|清晨|早上|上午|中午|正午|下午|傍晚|晚上|晚间)?";
const NUM3 = "([0-9]{1,2}|[一二三四五六七八九十两半]{1,3})";
const MIN_PART = "(?:\\s*(半|一刻|两刻|三刻|[0-9一二三四五六七八九十]{1,3})分?)?(?:钟)?";
const TAGW = "[\\u4e00-\\u9fa5A-Za-z0-9][\\u4e00-\\u9fa5A-Za-z0-9-]*";
const TAGS = "(" + TAGW + "(?:\\s*[、,，和]\\s*" + TAGW + ")*)";

export function parseNatural(input: string, now: Date = new Date()): NlParseResult {
  const matched: string[] = [];
  const warnings: string[] = [];
  const extras: string[] = [];
  const prot = protectFields(input.trim());
  let text = prot.text;
  let date: Date | null = null;
  let time: { h: number; m: number } | null = null;
  let periodHint: string | null = null;

  // 按命中顺序依次从文本中消费匹配片段
  const take = (re: RegExp, handler: (m: RegExpExecArray) => boolean | void): boolean => {
    const m = re.exec(text);
    if (m && m[0].trim() !== "" && handler(m) !== false) {
      matched.push(m[0].replace(/\s+/g, " ").trim());
      text = text.slice(0, m.index) + " " + text.slice(m.index + m[0].length);
      return true;
    }
    return false;
  };

  // 时段词修正：下午/晚上等把上午数字抬到 PM
  const applyPeriod = (h: number, p: string | null): number => {
    if (p === "中午" || p === "正午") return h < 11 ? 12 : h;
    if (p === "下午" || p === "傍晚" || p === "晚上" || p === "晚间") return h < 12 ? h + 12 : h;
    return h;
  };

  // 相对偏移统一入口：分钟/小时 = 当下推移；天 = 日历日 + 当前时刻
  const applyOffset = (n: number, unit: string): void => {
    const lu = unit.toLowerCase();
    const u = lu.includes('\u5c0f\u65f6') || /^h/.test(lu) ? 'h' : lu.includes('\u5929') || /^d/.test(lu) ? 'd' : 'm';
    if (u === "d") { date = addDays(startOfDay(now), Math.round(n)); time = { h: now.getHours(), m: now.getMinutes() }; return; }
    const base = new Date(now);
    base.setMinutes(base.getMinutes() + (u === "h" ? Math.round(n * 60) : Math.round(n)));
    date = base;
    time = { h: base.getHours(), m: base.getMinutes() };
  };

  // 1. 完整日期 2027-01-01 / 2027/1/1
  take(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/, (m) => {
    date = new Date(+m[1], +m[2] - 1, +m[3]);
  });
  // 1b. 英文月日：Jan 5 / January 5th / 5 Jan(uary)
  take(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i, (m) => {
    const mo = EN_MONTHS[m[1].toLowerCase()];
    if (mo === undefined || +m[2] < 1 || +m[2] > 31) return false;
    date = yearSmart(now, mo, +m[2]);
  });
  take(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i, (m) => {
    const mo = EN_MONTHS[m[2].toLowerCase()];
    if (mo === undefined || +m[1] < 1 || +m[1] > 31) return false;
    date = yearSmart(now, mo, +m[1]);
  });
  // 2. X月X日/号（跨年智能归属）
  take(/(\d{1,2})月(\d{1,2})[日号]/, (m) => {
    const mo = +m[1] - 1, d = +m[2];
    if (mo > 11 || d > 31) return false;
    date = yearSmart(now, mo, d);
  });
  // 3. 相对偏移：半小时后 / 3小时后 / 2天后
  take(/(半|[0-9一二三四五六七八九十两]+)\s*(?:个)?(小时|分钟|天)(?:之)?后/, (m) => {
    const n = cn2num(m[1]);
    if (n === null) return false;
    applyOffset(n, m[2]);
  });
  // 3b. 英文偏移：in 2 hours / in half an hour / 2 days from now
  take(/\bin\s+(half an?\s+|an?\s+|a\s+)?([0-9.]+|[a-z]+)?\s*(minutes?|mins?|hours?|hrs?|days?)\b/i, (m) => {
    const head = (m[2] || "").trim();
    const hasHalf = /^half\b/i.test(m[0]);
    let n: number | null;
    if (head) n = enNum(head);
    else n = hasHalf ? 0.5 : 1;
    if (n === null) return false;
    applyOffset(n, m[3]);
  });
  take(/\b([0-9.]+|one|two|three|four|five|six|seven|eight|nine|ten|half an?)\s*(minutes?|mins?|hours?|hrs?|days?)\s+(?:later|from now|hence)\b/i, (m) => {
    const q = m[1].toLowerCase();
    const n = q === "half an" ? 0.5 : enNum(q);
    if (n === null) return false;
    applyOffset(n, m[2]);
  });
  // 4. 周X / 星期X / 礼拜X（含 下/下下/上）
  take(/(下下|下|这|本|上)?(?:周|星期|礼拜)(天|日|[0-7一二三四五六日天])/, (m) => {
    const wmap: Record<string, number> = { 天: 0, 日: 0, "0": 0, "7": 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
    let w = wmap[m[2]];
    if (w === undefined) { const n = cn2num(m[2]); if (n === null || n < 1 || n > 6) return false; w = n; }
    const d0 = now.getDay();
    const monday = addDays(startOfDay(now), -(d0 === 0 ? 6 : d0 - 1)); // 本周一
    let offset = (w === 0 ? 6 : w - 1); // 本周内目标日
    if (m[1] === "下") offset += 7;
    else if (m[1] === "下下") offset += 14;
    else if (m[1] === "上") offset -= 7;
    date = addDays(monday, offset);
  });
  // 4b. 英文星期：Friday / next Friday / on Mon(缩写需限定词，避免误伤 sat 等常见词)
  take(/\b(next|last|this|on|coming)?\s*(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues|tue|weds|wed|thurs|thur|thu|fri|sat|sun)\b/i, (m) => {
    const w = EN_WEEKDAYS[m[2].toLowerCase().slice(0, 3)];
    if (w === undefined) return false;
    if (m[2].length <= 3 && !m[1]) return false;
    const d0 = now.getDay();
    const monday = addDays(startOfDay(now), -(d0 === 0 ? 6 : d0 - 1));
    let offset = w === 0 ? 6 : w - 1;
    const q = (m[1] || "").toLowerCase();
    if (q === "next" || q === "coming") offset += 7;
    else if (q === "last") offset -= 7;
    date = addDays(monday, offset);
  });
  // 5. 相对日
  take(/(今天|今日|明天|明日|后天|大后天|昨天|昨日|前天)/, (m) => {
    const off: Record<string, number> = { 今天: 0, 今日: 0, 明天: 1, 明日: 1, 后天: 2, 大后天: 3, 昨天: -1, 昨日: -1, 前天: -2 };
    date = addDays(startOfDay(now), off[m[1]] ?? 0);
  });
  // 5b. 英文相对日：today / tomorrow / yesterday / the day after tomorrow / tonight
  take(/\b(the day after tomorrow|day after tomorrow|tomorrow|today|yesterday|tonight)\b/i, (m) => {
    const w = m[1].toLowerCase();
    if (w === "tomorrow") date = addDays(startOfDay(now), 1);
    else if (w === "yesterday") date = addDays(startOfDay(now), -1);
    else if (w.includes("after tomorrow")) date = addDays(startOfDay(now), 2);
    else if (w === "tonight") { date = startOfDay(now); periodHint = "晚上"; }
    else date = startOfDay(now);
  });
  // 6. 今晚 / 明晚：日期 + 晚间暗示
  take(/(今晚|今夜|明晚|明晚些)/, (m) => {
    if (!date) date = m[1].startsWith("今") ? startOfDay(now) : addDays(startOfDay(now), 1);
    periodHint = "晚上";
  });
  // 6b. 英文时段暗示：this afternoon / in the evening
  take(/\b(?:this|in\s+the)\s+(morning|afternoon|evening|night)\b/i, (m) => {
    periodHint = EN_PERIODS[m[1].toLowerCase()] || periodHint;
  });
  // 7. 时间点：上午9点 / 8点半 / 3点20分
  take(new RegExp(PERIOD + "\\s*" + NUM3 + "\\s*[点时]" + MIN_PART), (m) => {
    let h = cn2num(m[2]);
    if (h === null || h < 0 || h > 23) return false;
    let mi: number = 0;
    if (m[3] === "半") mi = 30;
    else if (m[3] === "一刻") mi = 15;
    else if (m[3] === "两刻" || m[3] === "三刻") mi = 45;
    else if (m[3] !== undefined && m[3] !== "") {
      const mm = cn2num(m[3]);
      if (mm === null || mm < 0 || mm >= 60) return false;
      mi = mm;
    }
    time = { h: applyPeriod(h, m[1] || periodHint), m: mi };
  });
  // 7b. 英文 am/pm：9am / 9:30 p.m. / at 10 am
  take(/\b(?:at\s+)?([01]?\d|2[0-3])(?::([0-5]\d))?\s*(a|p)\s*\.?\s*m\.?\b/i, (m) => {
    let h = +m[1];
    if (h > 23) return false;
    const mi = m[2] ? +m[2] : 0;
    if (m[3].toLowerCase() === "p") { if (h < 12) h += 12; } else if (h === 12) h = 0;
    time = { h, m: mi };
  });
  // 7c. at 9 / at 9:30（无 am/pm 时按时段暗示修正）
  take(/\bat\s+([01]?\d|2[0-3])(?::([0-5]\d))?\b(?![:.])/i, (m) => {
    const h0 = +m[1];
    if (h0 > 23) return false;
    const mi = m[2] ? +m[2] : 0;
    time = { h: applyPeriod(h0, periodHint), m: mi };
  });
  // 7d. noon
  take(/\bnoon\b/i, () => { time = { h: 12, m: 0 }; });
  // 8. 数字时间 9:30 / 09:00（避免伤到日期与字段）
  take(/(^|[^:\d])([01]?\d|2[0-3]):([0-5]\d)(?!\d)/, (m) => {
    time = { h: +m[2], m: +m[3] };
  });

  // 9. 剥离动词前缀（中英文）
  text = text.replace(/^\s*(?:请你?帮我|帮我|请?提醒我|记得|别忘了|切记|备忘(?:录)?|安排一下|计划一下|安排|计划|记得要|要|得|去|准备|着手)\s*/g, " ");
  text = text.replace(/^\s*(?:please\s+)?(?:remind me to|remind me|remember to|don't forget to|do not forget to|add(?: a)? task[:：]?|to-?do[:：]?|task[:：])\s+/gi, " ");

  // 还原被保护的字段后，再做标签/属性的自然语言识别（此时 k:: v 原文可见）
  text = restoreFields(text, prot.saved);

  // 10. 自然语言标签：标签是A、B / 加标签 A / 分类::A / tag: a, b
  take(new RegExp("(?:加|打|贴)?标签[\\s是为:：，,]+" + TAGS), (m) => {
    for (const raw of m[1].split(/[、,，和\s]+/)) {
      const w = raw.replace(/^#/, "");
      if (w && !extras.includes("#" + w)) extras.push("#" + w);
    }
  });
  take(new RegExp("(?:分类|归类)[是为:：，,]+" + TAGS), (m) => {
    for (const raw of m[1].split(/[、,，和\s]+/)) {
      const w = raw.replace(/^#/, "");
      if (w && !extras.includes("#" + w)) extras.push("#" + w);
    }
  });
  take(/\b(?:tags?|labels?|categories|category)\s*[::]\s*([\w-]+(?:\s*[、,，,]\s*[\w-]+)*)/i, (m) => {
    for (const raw of m[1].split(/[、,，\s]+/)) {
      const w = raw.replace(/^#/, "");
      if (w && !extras.includes("#" + w)) extras.push("#" + w);
    }
  });

  // 11. 自然语言时长：时长1小时30分钟 / 预计一个半小时 / for 2 hours → 时长:: 字段
  take(/(?:时长|耗时|预计时长|预计)[\s是为:：]*([0-9.]+|[一二三四五六七八九十两半]+)\s*(个半小时|(?:个\s*)?(?:小时|分钟|分))(?:\s*([0-9一二三四五六七八九十半]+)\s*(?:分钟|分))?/, (m) => {
    const n = cn2num(m[1]);
    if (n === null) return false;
    let total: number;
    if (m[2] === "个半小时") total = Math.round((n + 0.5) * 60);
    else if (m[2].includes("小时")) total = Math.round(n * 60);
    else total = Math.round(n);
    if (m[3]) { const ex = cn2num(m[3]); if (ex !== null) total += Math.round(ex); }
    if (total <= 0 || total > 24 * 60) return false;
    extras.push("时长:: " + (total % 60 === 0 ? total / 60 + "h" : total + "min"));
  });
  take(/\bfor\s+(half an|an|a|[0-9.]+)\s*(hours?|hrs?|minutes?|mins?)\b/i, (m) => {
    const q = m[1].toLowerCase();
    const n = q === "half an" ? 0.5 : q === "an" || q === "a" ? 1 : parseFloat(q);
    if (!isFinite(n) || n <= 0) return false;
    const total = Math.round(m[2][0].toLowerCase() === "h" ? n * 60 : n);
    if (total <= 0 || total > 24 * 60) return false;
    extras.push("时长:: " + (total % 60 === 0 ? total / 60 + "h" : total + "min"));
  });

  // 12. 自然语言优先级：高优先级 / 优先级是中 → 优先级:: 字段
  take(/(高|中|低)\s*优先级/, (m) => {
    if (!extras.includes("优先级:: " + m[1])) extras.push("优先级:: " + m[1]);
  });
  take(/优先级\s*[是为:：]\s*(高|中|低)/, (m) => {
    if (!extras.includes("优先级:: " + m[1])) extras.push("优先级:: " + m[1]);
  });

  // 组装正文：清理残留标点/连接词，再追加自然语言识别出的标签与字段
  let title = text
    .replace(/^[的在于，。、;；:：\s]+/g, "")
    .replace(/[，。、;；\s]+$/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();
  if (extras.length) title = (title + " " + extras.join(" ")).replace(/\s+/g, " ").trim();

  if (time && !date) date = startOfDay(now);
  const tt: { h: number; m: number } | null = time as { h: number; m: number } | null;
  if (date && tt) {
    const at = new Date(date); at.setHours(tt.h, tt.m, 0, 0);
    if (at.getTime() < now.getTime() - 60 * 1000) warnings.push("该时间已过去，仍会记录为任务");
  }
  if (!title && prot.saved.length === 0 && extras.length === 0) warnings.push("未识别出任务内容");

  return {
    date: date ? fmtDate(date) : null,
    time: tt ? pad2(tt.h) + ":" + pad2(tt.m) : null,
    title,
    matched,
    warnings,
  };
}
