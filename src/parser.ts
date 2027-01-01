// 任务行解析：把日记里的 markdown 任务行解析成结构化数据

export interface TaskField { key: string; value: string }

export interface Task {
  path: string;
  date: string;      // YYYY-MM-DD，来自日记文件名
  lineNo: number;    // 0 基行号
  raw: string;       // 原始行
  checked: boolean;
  time: string | null; // ⏰ HH:mm
  tags: string[];
  fields: TaskField[];
  body: string;      // 去掉时间/标签/字段后的正文
}

const TASK_RE = /^(\s*)-\s+\[([ xX])\]\s+(.*)$/;
const TIME_RE = /⏰\s*(\d{1,2}):(\d{2})/;
const TAG_RE = /(^|[\s(（【])#([\p{L}\p{N}_\-/]+)/gu;
const FIELD_RE = /([^\s:#][^\s:#]*?)::\s*([^\s#][^\n]*?)(?=(?:\s+#|\s*$))/g;

export function dateFromFileName(name: string): string | null {
  const m = name.match(/(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

export function parseLine(path: string, lineNo: number, line: string): Task | null {
  const m = line.match(TASK_RE);
  if (!m) return null;
  let rest = m[3];

  let time: string | null = null;
  const tm = rest.match(TIME_RE);
  if (tm) {
    time = (tm[1].length === 1 ? "0" + tm[1] : tm[1]) + ":" + tm[2];
    rest = rest.replace(TIME_RE, " ");
  }

  const tags: string[] = [];
  rest = rest.replace(TAG_RE, (_full, pre, tag) => { tags.push(tag); return pre + " "; });

  const fields: TaskField[] = [];
  rest = rest.replace(FIELD_RE, (_full, key, value) => {
    // 兼容 [属性:: 值] 括号写法（与 Dataview 语法一致）
    fields.push({
      key: String(key).replace(/^\[/, "").trim(),
      value: String(value).replace(/\]\s*$/, "").trim(),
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
    body,
  };
}

export function parseNote(path: string, content: string): Task[] {
  const tasks: Task[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const t = parseLine(path, i, lines[i]);
    if (!t) continue;
    // 合并缩进的续行（Shift+Enter 多行输入）到同一个任务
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
