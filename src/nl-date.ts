// 中文自然语言日期时间解析（纯规则，无外部依赖，可独立单测）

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

const PERIOD = "(凌晨|清晨|早上|上午|中午|正午|下午|傍晚|晚上|晚间)?";
const NUM3 = "([0-9]{1,2}|[一二三四五六七八九十两半]{1,3})";
const MIN_PART = "(?:\\s*(半|一刻|两刻|三刻|[0-9一二三四五六七八九十]{1,3})分?)?(?:钟)?";

export function parseNatural(input: string, now: Date = new Date()): NlParseResult {
  const matched: string[] = [];
  const warnings: string[] = [];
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

  // 1. 完整日期 2027-01-01 / 2027/1/1
  take(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/, (m) => {
    date = new Date(+m[1], +m[2] - 1, +m[3]);
  });
  // 2. X月X日/号（跨年智能归属）
  take(/(\d{1,2})月(\d{1,2})[日号]/, (m) => {
    const mo = +m[1] - 1, d = +m[2];
    if (mo > 11 || d > 31) return false;
    let cand = new Date(now.getFullYear(), mo, d);
    const DAY = 86400000;
    if (cand.getTime() - now.getTime() > 182 * DAY) cand = new Date(now.getFullYear() - 1, mo, d);
    else if (startOfDay(now).getTime() - cand.getTime() > 182 * DAY) cand = new Date(now.getFullYear() + 1, mo, d);
    date = cand;
  });
  // 3. 相对偏移：半小时后 / 3小时后 / 2天后
  take(/(半|[0-9一二三四五六七八九十两]+)\s*(?:个)?(小时|分钟|天)(?:之)?后/, (m) => {
    const n = cn2num(m[1]);
    if (n === null) return false;
    const base = new Date(now.getTime());
    if (m[2] === "小时") { base.setMinutes(base.getMinutes() + Math.round(n * 60)); }
    else if (m[2] === "分钟") { base.setMinutes(base.getMinutes() + Math.round(n)); }
    else { date = addDays(startOfDay(base), Math.round(n)); time = { h: base.getHours(), m: base.getMinutes() }; return; }
    date = base;
    time = { h: base.getHours(), m: base.getMinutes() };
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
  // 5. 相对日
  take(/(今天|今日|明天|明日|后天|大后天|昨天|昨日|前天)/, (m) => {
    const off: Record<string, number> = { 今天: 0, 今日: 0, 明天: 1, 明日: 1, 后天: 2, 大后天: 3, 昨天: -1, 昨日: -1, 前天: -2 };
    date = addDays(startOfDay(now), off[m[1]] ?? 0);
  });
  // 6. 今晚 / 明晚：日期 + 晚间暗示
  take(/(今晚|今夜|明晚|明晚些)/, (m) => {
    if (!date) date = m[1].startsWith("今") ? startOfDay(now) : addDays(startOfDay(now), 1);
    periodHint = "晚上";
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
    const p = m[1] || periodHint;
    if (p === "中午" || p === "正午") { if (h < 11) h = 12; }
    else if (p === "下午" || p === "傍晚" || p === "晚上" || p === "晚间") { if (h < 12) h += 12; }
    time = { h, m: mi };
  });
  // 8. 数字时间 9:30 / 09:00（避免伤到日期与字段）
  take(/(^|[^:\d])([01]?\d|2[0-3]):([0-5]\d)(?!\d)/, (m) => {
    time = { h: +m[2], m: +m[3] };
  });

  // 9. 剥离动词前缀
  text = text.replace(/^\s*(?:请你?帮我|帮我|请?提醒我|记得|别忘了|切记|备忘(?:录)?|安排一下|计划一下|安排|计划|记得要|要|得|去|准备|着手)\s*/g, " ");

  // 组装正文：还原被保护的字段，清理残留标点/连接词
  let title = restoreFields(text, prot.saved);
  title = title
    .replace(/^[的在于，。、;；:：\s]+/g, "")
    .replace(/[，。、;；\s]+$/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();

  if (time && !date) date = startOfDay(now);
  const tt: { h: number; m: number } | null = time as { h: number; m: number } | null;
  if (date && tt) {
    const at = new Date(date); at.setHours(tt.h, tt.m, 0, 0);
    if (at.getTime() < now.getTime() - 60 * 1000) warnings.push("该时间已过去，仍会记录为任务");
  }
  if (!title && prot.saved.length === 0) warnings.push("未识别出任务内容");

  return {
    date: date ? fmtDate(date) : null,
    time: tt ? pad2(tt.h) + ":" + pad2(tt.m) : null,
    title,
    matched,
    warnings,
  };
}
