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
var PERIOD = "(\u51CC\u6668|\u6E05\u6668|\u65E9\u4E0A|\u4E0A\u5348|\u4E2D\u5348|\u6B63\u5348|\u4E0B\u5348|\u508D\u665A|\u665A\u4E0A|\u665A\u95F4)?";
var NUM3 = "([0-9]{1,2}|[\u4E00\u4E8C\u4E09\u56DB\u4E94\u516D\u4E03\u516B\u4E5D\u5341\u4E24\u534A]{1,3})";
var MIN_PART = "(?:\\s*(\u534A|\u4E00\u523B|\u4E24\u523B|\u4E09\u523B|[0-9\u4E00\u4E8C\u4E09\u56DB\u4E94\u516D\u4E03\u516B\u4E5D\u5341]{1,3})\u5206?)?(?:\u949F)?";
function parseNatural(input, now = /* @__PURE__ */ new Date()) {
  const matched = [];
  const warnings = [];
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
  take(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/, (m) => {
    date = new Date(+m[1], +m[2] - 1, +m[3]);
  });
  take(/(\d{1,2})月(\d{1,2})[日号]/, (m) => {
    const mo = +m[1] - 1, d = +m[2];
    if (mo > 11 || d > 31) return false;
    let cand = new Date(now.getFullYear(), mo, d);
    const DAY = 864e5;
    if (cand.getTime() - now.getTime() > 182 * DAY) cand = new Date(now.getFullYear() - 1, mo, d);
    else if (startOfDay(now).getTime() - cand.getTime() > 182 * DAY) cand = new Date(now.getFullYear() + 1, mo, d);
    date = cand;
  });
  take(/(半|[0-9一二三四五六七八九十两]+)\s*(?:个)?(小时|分钟|天)(?:之)?后/, (m) => {
    const n = cn2num(m[1]);
    if (n === null) return false;
    const base = new Date(now.getTime());
    if (m[2] === "\u5C0F\u65F6") {
      base.setMinutes(base.getMinutes() + Math.round(n * 60));
    } else if (m[2] === "\u5206\u949F") {
      base.setMinutes(base.getMinutes() + Math.round(n));
    } else {
      date = addDays(startOfDay(base), Math.round(n));
      time = { h: base.getHours(), m: base.getMinutes() };
      return;
    }
    date = base;
    time = { h: base.getHours(), m: base.getMinutes() };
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
  take(/(今天|今日|明天|明日|后天|大后天|昨天|昨日|前天)/, (m) => {
    const off = { \u4ECA\u5929: 0, \u4ECA\u65E5: 0, \u660E\u5929: 1, \u660E\u65E5: 1, \u540E\u5929: 2, \u5927\u540E\u5929: 3, \u6628\u5929: -1, \u6628\u65E5: -1, \u524D\u5929: -2 };
    date = addDays(startOfDay(now), off[m[1]] ?? 0);
  });
  take(/(今晚|今夜|明晚|明晚些)/, (m) => {
    if (!date) date = m[1].startsWith("\u4ECA") ? startOfDay(now) : addDays(startOfDay(now), 1);
    periodHint = "\u665A\u4E0A";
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
    const p = m[1] || periodHint;
    if (p === "\u4E2D\u5348" || p === "\u6B63\u5348") {
      if (h < 11) h = 12;
    } else if (p === "\u4E0B\u5348" || p === "\u508D\u665A" || p === "\u665A\u4E0A" || p === "\u665A\u95F4") {
      if (h < 12) h += 12;
    }
    time = { h, m: mi };
  });
  take(/(^|[^:\d])([01]?\d|2[0-3]):([0-5]\d)(?!\d)/, (m) => {
    time = { h: +m[2], m: +m[3] };
  });
  text = text.replace(/^\s*(?:请你?帮我|帮我|请?提醒我|记得|别忘了|切记|备忘(?:录)?|安排一下|计划一下|安排|计划|记得要|要|得|去|准备|着手)\s*/g, " ");
  let title = restoreFields(text, prot.saved);
  title = title.replace(/^[的在于，。、;；:：\s]+/g, "").replace(/[，。、;；\s]+$/g, "").replace(/[ \t]+/g, " ").trim();
  if (time && !date) date = startOfDay(now);
  const tt = time;
  if (date && tt) {
    const at = new Date(date);
    at.setHours(tt.h, tt.m, 0, 0);
    if (at.getTime() < now.getTime() - 60 * 1e3) warnings.push("\u8BE5\u65F6\u95F4\u5DF2\u8FC7\u53BB\uFF0C\u4ECD\u4F1A\u8BB0\u5F55\u4E3A\u4EFB\u52A1");
  }
  if (!title && prot.saved.length === 0) warnings.push("\u672A\u8BC6\u522B\u51FA\u4EFB\u52A1\u5185\u5BB9");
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
