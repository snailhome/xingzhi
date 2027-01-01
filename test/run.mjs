// 纯逻辑单元测试（node test/run.mjs）
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const M = require("./bundle.cjs");

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; }
  else { fail++; console.log("FAIL:", name, detail !== undefined ? "=> " + JSON.stringify(detail) : ""); }
}
function p(input, extra) { return M.parseNatural(input, new Date(2026, 11, 31, 14, 5, 0)); }
function t(input) { const r = p(input); return { date: r.date, time: r.time, title: r.title }; }

let r = p("明天上午9点提醒我开会 #工作");
check("明天上午9点", r.date === "2027-01-01" && r.time === "09:00", r);
check("正文保留标签", r.title.includes("开会") && r.title.includes("#工作") && !r.title.includes("明天"), r.title);

r = p("今天下午3点半写周报 加班时长:: 2h");
check("下午3点半", r.date === "2026-12-31" && r.time === "15:30", r);
check("字段保留", r.title.includes("写周报") && r.title.includes("加班时长:: 2h"), r.title);

r = p("下周一 10:00 交材料 #工作");
check("下周一=2027-01-04", r.date === "2027-01-04" && r.time === "10:00", r);

r = p("1月5日 体检 #生活");
check("1月5日跨年", r.date === "2027-01-05", r);

r = p("半小时后 喝水");
check("半小时后", r.time === "14:35", r);

r = p("2027-02-03 19:00 抢票 #生活");
check("完整日期+时间", r.date === "2027-02-03" && r.time === "19:00", r);

r = p("晚上8点30分 瑜伽 #健康");
check("晚上8点30", r.date === "2026-12-31" && r.time === "20:30", r);

r = p("买咖啡豆 #生活");
check("无日期", r.date === null && r.time === null && r.title.includes("买咖啡豆"), r);

r = p("下下周三晚上7点 复盘 #成长");
check("下下周三19点", r.date === "2027-01-13" && r.time === "19:00", r);

r = p("明天 9点15分 提醒我 开会");
check("9点15分", r.date === "2027-01-01" && r.time === "09:15", r);

r = p("今晚9点 看展 #生活");
check("今晚9点", r.date === "2026-12-31" && r.time === "21:00", r);

r = p("周五 提交报销 #财务 额度:: 300元");
check("周内周五", r.date === "2027-01-01", r);
check("数字字段保护", r.title.includes("额度:: 300元"), r.title);

// parser
const task = M.parseLine("日记/2027-01-01.md", 3, "- [ ] ⏰ 09:00 开会 #工作 时长:: 1h");
check("任务行解析", task && task.time === "09:00" && task.checked === false
  && task.tags.join(",") === "工作"
  && task.fields.length === 1 && task.fields[0].key === "时长" && task.fields[0].value === "1h"
  && task.body === "开会" && task.date === "2027-01-01", task);
const task2 = M.parseLine("日记/2027-01-01.md", 0, "- [x] ⏰ 14:00 牙复诊 #生活");
check("已完成解析", task2 && task2.checked === true && task2.time === "14:00", task2);

// stats
check("2h30min", M.parseDurationToMinutes("2h30min") === 150);
check("1.5小时", M.parseDurationToMinutes("1.5小时") === 90);
check("90分钟", M.parseDurationToMinutes("90分钟") === 90);
check("2小时30分", M.parseDurationToMinutes("2小时30分") === 150);
check("30min", M.parseDurationToMinutes("30min") === 30);
check("非法时长", M.parseDurationToMinutes("两小时") === null);
const tasks = [
  M.parseLine("日记/2027-01-02.md", 0, "- [ ] 加班 加班时长:: 2h"),
  M.parseLine("日记/2027-01-03.md", 0, "- [ ] 加班 加班时长:: 30分钟"),
  M.parseLine("日记/2026-12-30.md", 0, "- [ ] 加班 加班时长:: 1h"),
  M.parseLine("日记/2027-01-04.md", 0, "- [ ] 杂务 加班时长:: 乱写"),
];
const sum = M.sumField(tasks, "加班时长", "2027-01-01", "2027-01-31");
check("区间求和=150", sum.totalMinutes === 150, sum);
check("跳过非法值", sum.skipped.length === 1, sum.skipped);
check("分钟格式化", M.fmtMinutes(150) === "2 小时 30 分钟", M.fmtMinutes(150));


const bracketed = M.parseLine("日记/2027-01-02.md", 0, "- [x] 完成1 #同安分部 [加班时长:: 2h]");
check("括号属性键值清洗", bracketed && bracketed.checked === true
  && bracketed.fields.length === 1
  && bracketed.fields[0].key === "加班时长" && bracketed.fields[0].value === "2h"
  && bracketed.tags.join(",") === "同安分部", bracketed && bracketed.fields);
const sum2 = M.sumField([bracketed, tasks[0]], "加班时长", "2027-01-01", "2027-01-31");
check("括号属性参与求和", sum2.totalMinutes === 240, sum2); // 2h + 2h


check("分桶-完成120", sum2.doneMinutes === 120, sum2.doneMinutes);
check("分桶-未完成120", sum2.openMinutes === 120, sum2.openMinutes);

console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
process.exit(fail ? 1 : 0);
