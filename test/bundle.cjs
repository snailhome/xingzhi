"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// test/entry.ts
var entry_exports = {};
__export(entry_exports, {
  cn2num: () => cn2num,
  countTags: () => countTags,
  dateFromFileName: () => dateFromFileName,
  fieldKeys: () => fieldKeys,
  fmtDate: () => fmtDate,
  fmtMinutes: () => fmtMinutes,
  isNumeric: () => isNumeric,
  isoWeek: () => isoWeek,
  pad2: () => pad2,
  parseDurationToMinutes: () => parseDurationToMinutes,
  parseLine: () => parseLine,
  parseNatural: () => parseNatural,
  parseNote: () => parseNote,
  sumField: () => sumField
});
module.exports = __toCommonJS(entry_exports);

// src/nl-date.ts
var CN_DIGITS = {
  \u96F6: 0,
  \u4E00: 1,
  \u4E8C: 2,
  \u4E24: 2,
  \u4E09: 3,
  \u56DB: 4,
  \u4E94: 5,
  \u516D: 6,
  \u4E03: 7,
  \u516B: 8,
  \u4E5D: 9
};
function pad2(n) {
  return n < 10 ? "0" + n : "" + n;
}
function fmtDate(d) {
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}
function cn2num(s) {
  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  if (s === "\u534A") return 0.5;
  if (s.length === 1 && CN_DIGITS[s] !== void 0) return CN_DIGITS[s];
  const m = s.match(/^(?:([一二三四五六七八九])?十(?:([一二三四五六七八九]))?)$/);
  if (m) {
    const t = m[1] ? CN_DIGITS[m[1]] : 1;
    const o = m[2] ? CN_DIGITS[m[2]] : 0;
    return t * 10 + o;
  }
  return null;
}
function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function addDays(d, n) {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}
function protectFields(text) {
  const saved = [];
  const out = text.replace(/[^\s:#][^\s:#]*::\s*[^\s#][^\n#]*/g, (m) => {
    saved.push(m.trim());
    return "\uE000" + (saved.length - 1) + "\uE001";
  });
  return { text: out, saved };
}
function restoreFields(text, saved) {
  return text.replace(/\uE000(\d+)\uE001/g, (_m, i) => " " + saved[+i] + " ");
}
var EN_MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
var EN_WEEKDAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
var EN_NUMS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
var EN_PERIODS = { morning: "\u4E0A\u5348", noon: "\u4E2D\u5348", afternoon: "\u4E0B\u5348", evening: "\u665A\u4E0A", night: "\u665A\u4E0A" };
function enNum(s) {
  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  return EN_NUMS[s.toLowerCase()] ?? null;
}
function yearSmart(now, mo, d) {
  const DAY = 864e5;
  let cand = new Date(now.getFullYear(), mo, d);
  if (cand.getTime() - now.getTime() > 182 * DAY) cand = new Date(now.getFullYear() - 1, mo, d);
  else if (startOfDay(now).getTime() - cand.getTime() > 182 * DAY) cand = new Date(now.getFullYear() + 1, mo, d);
  return cand;
}
var PERIOD = "(\u51CC\u6668|\u6E05\u6668|\u65E9\u4E0A|\u4E0A\u5348|\u4E2D\u5348|\u6B63\u5348|\u4E0B\u5348|\u508D\u665A|\u665A\u4E0A|\u665A\u95F4)?";
var NUM3 = "([0-9]{1,2}|[\u4E00\u4E8C\u4E09\u56DB\u4E94\u516D\u4E03\u516B\u4E5D\u5341\u4E24\u534A]{1,3})";
var MIN_PART = "(?:\\s*(\u534A|\u4E00\u523B|\u4E24\u523B|\u4E09\u523B|[0-9\u4E00\u4E8C\u4E09\u56DB\u4E94\u516D\u4E03\u516B\u4E5D\u5341]{1,3})\u5206?)?(?:\u949F)?";
var TAGW = "[\\u4e00-\\u9fa5A-Za-z0-9][\\u4e00-\\u9fa5A-Za-z0-9-]*";
var TAGS = "(" + TAGW + "(?:\\s*[\u3001,\uFF0C\u548C]\\s*" + TAGW + ")*)";
function parseNatural(input, now = /* @__PURE__ */ new Date()) {
  const matched = [];
  const warnings = [];
  const extras = [];
  const prot = protectFields(input.trim());
  let text = prot.text;
  let date = null;
  let time = null;
  let periodHint = null;
  const take = (re, handler) => {
    const m = re.exec(text);
    if (m && m[0].trim() !== "" && handler(m) !== false) {
      matched.push(m[0].replace(/\s+/g, " ").trim());
      text = text.slice(0, m.index) + " " + text.slice(m.index + m[0].length);
      return true;
    }
    return false;
  };
  const applyPeriod = (h, p) => {
    if (p === "\u4E2D\u5348" || p === "\u6B63\u5348") return h < 11 ? 12 : h;
    if (p === "\u4E0B\u5348" || p === "\u508D\u665A" || p === "\u665A\u4E0A" || p === "\u665A\u95F4") return h < 12 ? h + 12 : h;
    return h;
  };
  const applyOffset = (n, unit) => {
    const lu = unit.toLowerCase();
    const u = lu.includes("\u5C0F\u65F6") || /^h/.test(lu) ? "h" : lu.includes("\u5929") || /^d/.test(lu) ? "d" : "m";
    if (u === "d") {
      date = addDays(startOfDay(now), Math.round(n));
      time = { h: now.getHours(), m: now.getMinutes() };
      return;
    }
    const base = new Date(now);
    base.setMinutes(base.getMinutes() + (u === "h" ? Math.round(n * 60) : Math.round(n)));
    date = base;
    time = { h: base.getHours(), m: base.getMinutes() };
  };
  take(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/, (m) => {
    date = new Date(+m[1], +m[2] - 1, +m[3]);
  });
  take(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i, (m) => {
    const mo = EN_MONTHS[m[1].toLowerCase()];
    if (mo === void 0 || +m[2] < 1 || +m[2] > 31) return false;
    date = yearSmart(now, mo, +m[2]);
  });
  take(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i, (m) => {
    const mo = EN_MONTHS[m[2].toLowerCase()];
    if (mo === void 0 || +m[1] < 1 || +m[1] > 31) return false;
    date = yearSmart(now, mo, +m[1]);
  });
  take(/(\d{1,2})月(\d{1,2})[日号]/, (m) => {
    const mo = +m[1] - 1, d = +m[2];
    if (mo > 11 || d > 31) return false;
    date = yearSmart(now, mo, d);
  });
  take(/(半|[0-9一二三四五六七八九十两]+)\s*(?:个)?(小时|分钟|天)(?:之)?后/, (m) => {
    const n = cn2num(m[1]);
    if (n === null) return false;
    applyOffset(n, m[2]);
  });
  take(/\bin\s+(half an?\s+|an?\s+|a\s+)?([0-9.]+|[a-z]+)?\s*(minutes?|mins?|hours?|hrs?|days?)\b/i, (m) => {
    const head = (m[2] || "").trim();
    const hasHalf = /^half\b/i.test(m[0]);
    let n;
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
  take(/(下下|下|这|本|上)?(?:周|星期|礼拜)(天|日|[0-7一二三四五六日天])/, (m) => {
    const wmap = { \u5929: 0, \u65E5: 0, "0": 0, "7": 0, \u4E00: 1, \u4E8C: 2, \u4E09: 3, \u56DB: 4, \u4E94: 5, \u516D: 6 };
    let w = wmap[m[2]];
    if (w === void 0) {
      const n = cn2num(m[2]);
      if (n === null || n < 1 || n > 6) return false;
      w = n;
    }
    const d0 = now.getDay();
    const monday = addDays(startOfDay(now), -(d0 === 0 ? 6 : d0 - 1));
    let offset = w === 0 ? 6 : w - 1;
    if (m[1] === "\u4E0B") offset += 7;
    else if (m[1] === "\u4E0B\u4E0B") offset += 14;
    else if (m[1] === "\u4E0A") offset -= 7;
    date = addDays(monday, offset);
  });
  take(/\b(next|last|this|on|coming)?\s*(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues|tue|weds|wed|thurs|thur|thu|fri|sat|sun)\b/i, (m) => {
    const w = EN_WEEKDAYS[m[2].toLowerCase().slice(0, 3)];
    if (w === void 0) return false;
    if (m[2].length <= 3 && !m[1]) return false;
    const d0 = now.getDay();
    const monday = addDays(startOfDay(now), -(d0 === 0 ? 6 : d0 - 1));
    let offset = w === 0 ? 6 : w - 1;
    const q = (m[1] || "").toLowerCase();
    if (q === "next" || q === "coming") offset += 7;
    else if (q === "last") offset -= 7;
    date = addDays(monday, offset);
  });
  take(/(今天|今日|明天|明日|后天|大后天|昨天|昨日|前天)/, (m) => {
    const off = { \u4ECA\u5929: 0, \u4ECA\u65E5: 0, \u660E\u5929: 1, \u660E\u65E5: 1, \u540E\u5929: 2, \u5927\u540E\u5929: 3, \u6628\u5929: -1, \u6628\u65E5: -1, \u524D\u5929: -2 };
    date = addDays(startOfDay(now), off[m[1]] ?? 0);
  });
  take(/\b(the day after tomorrow|day after tomorrow|tomorrow|today|yesterday|tonight)\b/i, (m) => {
    const w = m[1].toLowerCase();
    if (w === "tomorrow") date = addDays(startOfDay(now), 1);
    else if (w === "yesterday") date = addDays(startOfDay(now), -1);
    else if (w.includes("after tomorrow")) date = addDays(startOfDay(now), 2);
    else if (w === "tonight") {
      date = startOfDay(now);
      periodHint = "\u665A\u4E0A";
    } else date = startOfDay(now);
  });
  take(/(今晚|今夜|明晚|明晚些)/, (m) => {
    if (!date) date = m[1].startsWith("\u4ECA") ? startOfDay(now) : addDays(startOfDay(now), 1);
    periodHint = "\u665A\u4E0A";
  });
  take(/\b(?:this|in\s+the)\s+(morning|afternoon|evening|night)\b/i, (m) => {
    periodHint = EN_PERIODS[m[1].toLowerCase()] || periodHint;
  });
  take(new RegExp(PERIOD + "\\s*" + NUM3 + "\\s*[\u70B9\u65F6]" + MIN_PART), (m) => {
    let h = cn2num(m[2]);
    if (h === null || h < 0 || h > 23) return false;
    let mi = 0;
    if (m[3] === "\u534A") mi = 30;
    else if (m[3] === "\u4E00\u523B") mi = 15;
    else if (m[3] === "\u4E24\u523B" || m[3] === "\u4E09\u523B") mi = 45;
    else if (m[3] !== void 0 && m[3] !== "") {
      const mm = cn2num(m[3]);
      if (mm === null || mm < 0 || mm >= 60) return false;
      mi = mm;
    }
    time = { h: applyPeriod(h, m[1] || periodHint), m: mi };
  });
  take(/\b(?:at\s+)?([01]?\d|2[0-3])(?::([0-5]\d))?\s*(a|p)\s*\.?\s*m\.?\b/i, (m) => {
    let h = +m[1];
    if (h > 23) return false;
    const mi = m[2] ? +m[2] : 0;
    if (m[3].toLowerCase() === "p") {
      if (h < 12) h += 12;
    } else if (h === 12) h = 0;
    time = { h, m: mi };
  });
  take(/\bat\s+([01]?\d|2[0-3])(?::([0-5]\d))?\b(?![:.])/i, (m) => {
    const h0 = +m[1];
    if (h0 > 23) return false;
    const mi = m[2] ? +m[2] : 0;
    time = { h: applyPeriod(h0, periodHint), m: mi };
  });
  take(/\bnoon\b/i, () => {
    time = { h: 12, m: 0 };
  });
  take(/(^|[^:\d])([01]?\d|2[0-3]):([0-5]\d)(?!\d)/, (m) => {
    time = { h: +m[2], m: +m[3] };
  });
  text = text.replace(/^\s*(?:请你?帮我|帮我|请?提醒我|记得|别忘了|切记|备忘(?:录)?|安排一下|计划一下|安排|计划|记得要|要|得|去|准备|着手)\s*/g, " ");
  text = text.replace(/^\s*(?:please\s+)?(?:remind me to|remind me|remember to|don't forget to|do not forget to|add(?: a)? task[:：]?|to-?do[:：]?|task[:：])\s+/gi, " ");
  text = restoreFields(text, prot.saved);
  take(new RegExp("(?:\u52A0|\u6253|\u8D34)?\u6807\u7B7E[\\s\u662F\u4E3A:\uFF1A\uFF0C,]+" + TAGS), (m) => {
    for (const raw of m[1].split(/[、,，和\s]+/)) {
      const w = raw.replace(/^#/, "");
      if (w && !extras.includes("#" + w)) extras.push("#" + w);
    }
  });
  take(new RegExp("(?:\u5206\u7C7B|\u5F52\u7C7B)[\u662F\u4E3A:\uFF1A\uFF0C,]+" + TAGS), (m) => {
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
  take(/(?:时长|耗时|预计时长|预计)[\s是为:：]*([0-9.]+|[一二三四五六七八九十两半]+)\s*(个半小时|(?:个\s*)?(?:小时|分钟|分))(?:\s*([0-9一二三四五六七八九十半]+)\s*(?:分钟|分))?/, (m) => {
    const n = cn2num(m[1]);
    if (n === null) return false;
    let total;
    if (m[2] === "\u4E2A\u534A\u5C0F\u65F6") total = Math.round((n + 0.5) * 60);
    else if (m[2].includes("\u5C0F\u65F6")) total = Math.round(n * 60);
    else total = Math.round(n);
    if (m[3]) {
      const ex = cn2num(m[3]);
      if (ex !== null) total += Math.round(ex);
    }
    if (total <= 0 || total > 24 * 60) return false;
    extras.push("\u65F6\u957F:: " + (total % 60 === 0 ? total / 60 + "h" : total + "min"));
  });
  take(/\bfor\s+(half an|an|a|[0-9.]+)\s*(hours?|hrs?|minutes?|mins?)\b/i, (m) => {
    const q = m[1].toLowerCase();
    const n = q === "half an" ? 0.5 : q === "an" || q === "a" ? 1 : parseFloat(q);
    if (!isFinite(n) || n <= 0) return false;
    const total = Math.round(m[2][0].toLowerCase() === "h" ? n * 60 : n);
    if (total <= 0 || total > 24 * 60) return false;
    extras.push("\u65F6\u957F:: " + (total % 60 === 0 ? total / 60 + "h" : total + "min"));
  });
  take(/(高|中|低)\s*优先级/, (m) => {
    if (!extras.includes("\u4F18\u5148\u7EA7:: " + m[1])) extras.push("\u4F18\u5148\u7EA7:: " + m[1]);
  });
  take(/优先级\s*[是为:：]\s*(高|中|低)/, (m) => {
    if (!extras.includes("\u4F18\u5148\u7EA7:: " + m[1])) extras.push("\u4F18\u5148\u7EA7:: " + m[1]);
  });
  let title = text.replace(/^[的在于，。、;；:：\s]+/g, "").replace(/[，。、;；\s]+$/g, "").replace(/[ \t]+/g, " ").trim();
  if (extras.length) title = (title + " " + extras.join(" ")).replace(/\s+/g, " ").trim();
  if (time && !date) date = startOfDay(now);
  const tt = time;
  if (date && tt) {
    const at = new Date(date);
    at.setHours(tt.h, tt.m, 0, 0);
    if (at.getTime() < now.getTime() - 60 * 1e3) warnings.push("\u8BE5\u65F6\u95F4\u5DF2\u8FC7\u53BB\uFF0C\u4ECD\u4F1A\u8BB0\u5F55\u4E3A\u4EFB\u52A1");
  }
  if (!title && prot.saved.length === 0 && extras.length === 0) warnings.push("\u672A\u8BC6\u522B\u51FA\u4EFB\u52A1\u5185\u5BB9");
  return {
    date: date ? fmtDate(date) : null,
    time: tt ? pad2(tt.h) + ":" + pad2(tt.m) : null,
    title,
    matched,
    warnings
  };
}

// src/parser.ts
var TASK_RE = /^(\s*)-\s+\[([ xX])\]\s+(.*)$/;
var TIME_RE = /⏰\s*(\d{1,2}):(\d{2})/;
var TAG_RE = /(^|[\s(（【])#([\p{L}\p{N}_\-/]+)/gu;
var FIELD_RE = /([^\s:#][^\s:#]*?)::\s*([^\s#][^\n]*?)(?=(?:\s+#|\s*$))/g;
function dateFromFileName(name) {
  const m = name.match(/(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}
function parseLine(path, lineNo, line) {
  const m = line.match(TASK_RE);
  if (!m) return null;
  let rest = m[3];
  let time = null;
  const tm = rest.match(TIME_RE);
  if (tm) {
    time = (tm[1].length === 1 ? "0" + tm[1] : tm[1]) + ":" + tm[2];
    rest = rest.replace(TIME_RE, " ");
  }
  const tags = [];
  rest = rest.replace(TAG_RE, (_full, pre, tag) => {
    tags.push(tag);
    return pre + " ";
  });
  const fields = [];
  rest = rest.replace(FIELD_RE, (_full, key, value) => {
    fields.push({
      key: String(key).replace(/^\[/, "").trim(),
      value: String(value).replace(/\]\s*$/, "").trim()
    });
    return " ";
  });
  const body = rest.replace(/\s+/g, " ").trim();
  return {
    path,
    date: dateFromFileName(path.split("/").pop() || "") || "",
    lineNo,
    raw: line,
    checked: m[2].toLowerCase() === "x",
    time,
    tags,
    fields,
    body
  };
}
function parseNote(path, content) {
  const tasks = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const t = parseLine(path, i, lines[i]);
    if (!t) continue;
    let j = i + 1;
    while (j < lines.length && /^\s{2,}\S/.test(lines[j]) && !/^\s*-\s/.test(lines[j])) {
      t.raw += "\n" + lines[j];
      const extra = lines[j].trim().replace(/\s+/g, " ");
      if (extra) t.body = (t.body ? t.body + "\n" : "") + extra;
      j++;
    }
    i = j - 1;
    tasks.push(t);
  }
  return tasks;
}

// src/stats.ts
function countTags(tasks) {
  const map = /* @__PURE__ */ new Map();
  for (const t of tasks) {
    for (const tag of t.tags) {
      let s = map.get(tag);
      if (!s) {
        s = { tag, total: 0, open: 0, done: 0 };
        map.set(tag, s);
      }
      s.total++;
      if (t.checked) s.done++;
      else s.open++;
    }
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}
function fieldKeys(tasks) {
  const set = /* @__PURE__ */ new Set();
  for (const t of tasks) for (const f of t.fields) set.add(f.key);
  return [...set].sort();
}
function parseDurationToMinutes(raw) {
  const s = raw.trim().toLowerCase().replace(/\s+/g, "");
  let m = s.match(/^(\d+(?:\.\d+)?)(?:h|hr|hour|hours|小时)(?:(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes|分钟|分))?$/);
  if (m) return Math.round(parseFloat(m[1]) * 60 + (m[2] ? parseFloat(m[2]) : 0));
  m = s.match(/^(\d+(?:\.\d+)?)(?:m|min|mins|minute|minutes|分钟|分)$/);
  if (m) return Math.round(parseFloat(m[1]));
  m = s.match(/^(\d+(?:\.\d+)?)(?:h|hr|小时)(\d+(?:\.\d+)?)(?:小时|h)?$/);
  if (m) return Math.round(parseFloat(m[1]) * 60 + parseFloat(m[2]));
  m = s.match(/^(\d+(?:\.\d+)?)小时(\d+)分$/);
  if (m) return Math.round(parseFloat(m[1]) * 60 + parseFloat(m[2]));
  return null;
}
function isNumeric(raw) {
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)\s*(?:个|次|天|页|篇|元|km|公里)?$/);
  return m ? parseFloat(m[1]) : null;
}
function fmtMinutes(min) {
  const h = Math.floor(min / 60), r = min % 60;
  if (h === 0) return r + " \u5206\u949F";
  if (r === 0) return h + " \u5C0F\u65F6";
  return h + " \u5C0F\u65F6 " + r + " \u5206\u949F";
}
function sumField(tasks, key, from, to) {
  const items = [];
  const skipped = [];
  let minutes = 0, numeric = 0, hasMin = false, hasNum = false;
  let doneMin = 0, openMin = 0, doneNum = 0, openNum = 0;
  for (const t of tasks) {
    if (!t.date || t.date < from || t.date > to) continue;
    for (const f of t.fields) {
      if (f.key !== key) continue;
      const dm = parseDurationToMinutes(f.value);
      const dn = isNumeric(f.value);
      if (dm !== null) {
        minutes += dm;
        hasMin = true;
        if (t.checked) doneMin += dm;
        else openMin += dm;
        items.push({ date: t.date, display: f.value, minutes: dm, numeric: null, checked: t.checked });
      } else if (dn !== null) {
        numeric += dn;
        hasNum = true;
        if (t.checked) doneNum += dn;
        else openNum += dn;
        items.push({ date: t.date, display: f.value, minutes: null, numeric: dn, checked: t.checked });
      } else {
        skipped.push({ date: t.date, value: f.value, checked: t.checked });
      }
    }
  }
  items.sort((x, y) => x.date === y.date ? 0 : x.date < y.date ? -1 : 1);
  return {
    key,
    totalMinutes: hasMin ? minutes : null,
    totalNumeric: hasNum ? numeric : null,
    doneMinutes: hasMin ? doneMin : null,
    doneNumeric: hasNum ? doneNum : null,
    openMinutes: hasMin ? openMin : null,
    openNumeric: hasNum ? openNum : null,
    items,
    skipped
  };
}
function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 864e5 + 1) / 7);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  cn2num,
  countTags,
  dateFromFileName,
  fieldKeys,
  fmtDate,
  fmtMinutes,
  isNumeric,
  isoWeek,
  pad2,
  parseDurationToMinutes,
  parseLine,
  parseNatural,
  parseNote,
  sumField
});
