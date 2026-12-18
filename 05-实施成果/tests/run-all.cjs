/**
 * 自测脚本：不依赖浏览器、不联网，验证 A1/A4/A5 三块核心逻辑。
 * 运行：node tests/run-all.cjs
 * 退出码 0 = 全部通过；非 0 = 有用例失败（可直接接入 CI 或课堂现场演示）。
 */
'use strict';

const path = require('path');
const Roster = require(path.join(__dirname, '..', 'src', 'roster.js'));
const Stats = require(path.join(__dirname, '..', 'src', 'stats.js'));
const Archive = require(path.join(__dirname, '..', 'src', 'archive.js'));

let pass = 0;
const fails = [];
function ok(cond, name, detail) {
  if (cond) { pass += 1; console.log(`  ✓ ${name}`); }
  else { fails.push(name); console.log(`  ✗ ${name}${detail ? ' → ' + detail : ''}`); }
}
function eq(actual, expected, name) {
  ok(JSON.stringify(actual) === JSON.stringify(expected), name, `实际 ${JSON.stringify(actual)}，期望 ${JSON.stringify(expected)}`);
}

console.log('\n[A1] 名单导入校验');

const sample = [
  '学号,姓名,专业',
  '2504408016,王涛,档案学',
  '2504408017,李雷,',
  '2504408016,王涛,档案学',
  '1234,坏数据,档案学',
  '2504408019,韩梅梅,图情',
].join('\n');

const r = Roster.validate(sample);
eq(r.summary, { success: 3, skipped: 2, total: 5 }, '汇总：成功 3 行 / 跳过 2 行');
eq(r.summaryText, '成功 3 行 / 跳过 2 行', '汇总文案与口径一致');
ok(r.rows.length === 5, '表头不计入数据行');
ok(r.rows[1].major === '未填写' && r.rows[1].majorFilled === true, '专业为空填「未填写」并标注');
ok(r.rows[2].status === 'dup' && r.rows[2].isDuplicate, '重复学号被识别为 dup');
ok(r.rows[0].isDuplicate === true, '重复学号的首条也被标记（两行同时高亮）');
ok(r.warnings.some((w) => w.code === 'DUP_ID' && w.message.includes('第 4 行')), '重复提示带行号');
ok(r.warnings.some((w) => w.code === 'BAD_ID' && w.message.includes('第 5 行') && w.message.includes('8–12')), '非法学号提示带行号与规则');
ok(r.rows[3].status === 'bad_id', '1234 被判为学号非法');

const boundary = Roster.validate('12345678,a,\n123456789012,b,\n1234567890123,c,');
eq(boundary.summary, { success: 2, skipped: 1, total: 3 }, '边界：8 位与 12 位通过，13 位跳过');
ok(Roster.validate('').summary.total === 0, '空输入不抛异常');
ok(Roster.validate('\n\n\n').summary.total === 0, '纯空行不抛异常');

const html = Roster.renderPreviewRows(r);
ok(html.includes('row-bad') && html.includes('row-dup'), '预览含问题行样式类');
ok(html.includes('data-line="4"'), '预览行带原始行号');

console.log('\n[A4] 答题统计增强');

const q = { id: 7, stem: '档案鉴定首要依据', options: ['凭证价值', '历史价值', '情报价值', '现实价值'], answer: 'B' };
const ans = [
  { question_id: 7, student_id: 's1', choice: 'B' },
  { question_id: 7, student_id: 's2', choice: 'B' },
  { question_id: 7, student_id: 's3', choice: 'A' },
  { question_id: 7, student_id: 's4', choice: 'C' },
];
const st = Stats.buildStats(q, ans);
eq(st.perOption.map((o) => o.count), [1, 2, 1, 0], '各选项人数');
eq(st.perOption.map((o) => o.percent), [25, 50, 25, 0], '各选项占比（保留 1 位）');
eq(st.accuracy, 50, '正确率 50%');
ok(st.perOption.reduce((s, o) => s + o.count, 0) === st.total, '人数之和等于总人数');

const emptySt = Stats.buildStats(q, []);
ok(emptySt.empty === true && emptySt.accuracy === null && emptySt.perOption[0].percent === null, '无作答：empty=true，占比为 null 不产生 NaN');
ok(Stats.renderStatsHtml([emptySt]).includes('暂无作答'), '空状态渲染「暂无作答」而非报错');

const csv = Stats.toCsv([st, emptySt]);
const lines = csv.split('\r\n');
ok(lines[0].startsWith('题号,题干,选项'), 'CSV 表头正确');
eq(lines.length, 1 + 4 + 1, 'CSV 行数 = 表头 + 4 个选项 + 1 行空状态');
ok(lines[1].includes('25') && lines[1].includes('50'), 'CSV 含占比与正确率');
ok(Stats.toCsv([{ ...st, stem: '含,逗号"引号' }]).includes('"含,逗号""引号"'), 'CSV 转义逗号与引号');

const orStats = Stats.buildStats({ id: 8, options: [{ key: 'A', label: '甲' }, { key: 'B', label: '乙' }], answer: 'A' },
  [{ question_id: 8, student_id: 's1', choice: 'a' }]);
eq([orStats.total, orStats.accuracy, orStats.perOption[0].count], [1, 100, 1], '对象型选项 + 小写 choice 归一');

console.log('\n[A5] 归档入仓与可复现点名');

const students = [
  { student_id: '2504408016', name: '王涛', major: '档案学', row: 2 },
  { student_id: '2504408017', name: '李雷', major: '未填写', row: 3 },
  { student_id: '2504408019', name: '韩梅梅', major: '图情', row: 4 },
];
const attendance = [
  { student_id: '2504408016', status: '迟到', note: '地铁延误', updated_at: '2026-12-18T08:12:00+08:00' },
  { student_id: '2504408017', status: '请假', note: '', updated_at: '2026-12-18T08:05:00+08:00' },
];
const danmaku = [
  { id: 41, student_id: '2504408016', content: '这题能再讲一遍吗', hidden: false, created_at: '2026-12-18T08:20:11+08:00' },
  { id: 42, student_id: '2504408019', content: '老师好', hidden: true, created_at: '2026-12-18T08:21:00+08:00' },
];
const questions = [{ id: 7, stem: '档案鉴定首要依据', options: q.options, answer: 'B', status: 'live', created_at: '2026-12-18T08:24:00+08:00' }];
const answers = [
  { question_id: 7, student_id: '2504408016', choice: 'B', created_at: '2026-12-18T08:25:03+08:00' },
  { question_id: 7, student_id: '2504408019', choice: 'A', created_at: '2026-12-18T08:25:20+08:00' },
];

const arc = Archive.buildArchiveFiles({ classroomId: '8306-20261218', students, attendance, danmaku, questions, answers, drawSeed: 12345 });
eq(Object.keys(arc.files).length, 6, '生成 6 个文件（含 meta.json）');
ok(arc.files['data/8306-20261218/roster.json'] !== undefined, '路径符合 data/<classroomId>/ 规范');

const rosterText = arc.files['data/8306-20261218/roster.json'];
ok(!rosterText.includes('王涛') && !rosterText.includes('李雷'), '归档不含姓名');
ok(!rosterText.includes('2504408016'), '归档不含完整学号');
ok(rosterText.includes('"id_tail": "8016"') && rosterText.includes('"seq": "001"'), '以 seq 为主键、学号留后 4 位');

const rosterJson = JSON.parse(rosterText);
eq(rosterJson.length, 3, '名单 3 行');
eq(Object.keys(rosterJson[0]).sort(), ['id_tail', 'major', 'row', 'seq'], '名单字段与规范一致');

const attLines = arc.files['data/8306-20261218/attendance.csv'].split('\n');
eq(attLines[0], 'seq,id_tail,status,note,updated_at', '考勤表头符合规范');
ok(attLines[1] === '001,8016,迟到,地铁延误,2026-12-18T08:12:00+08:00', '考勤行按 seq 对齐');
ok(attLines[3].includes('正常'), '未标记的学生默认「正常」而非缺行');

const dmLines = arc.files['data/8306-20261218/danmaku.jsonl'].split('\n');
eq(dmLines.length, 2, '弹幕一行一条（JSONL）');
ok(JSON.parse(dmLines[1]).hidden === true, '被隐藏的弹幕仍保留，不删除');

const ansLines = arc.files['data/8306-20261218/answers.csv'].split('\n');
eq(ansLines[0], 'question_id,seq,choice,created_at', '答卷表头符合规范');
ok(!arc.files['data/8306-20261218/answers.csv'].includes('2504408016'), '答卷不含完整学号');

eq(arc.counts, { roster: 3, attendance: 2, danmaku: 2, questions: 1, answers: 2 }, 'meta.counts 与实际条数一致');
eq(arc.meta.schemaVersion, '1.0', 'meta 带 schemaVersion');

ok(Archive.precheckSize(arc.files).ok === true, '体积预检：正常文件通过');
ok(Archive.precheckSize(arc.files, 10).ok === false, '体积预检：超限时拒发');

const d1 = Archive.drawNames(students, 2, '8306', 2968781);
const d2 = Archive.drawNames(students, 2, '8306', 2968781);
eq(d1.names.map((s) => s.student_id), d2.names.map((s) => s.student_id), '同课堂同时间片：点名结果完全一致');
eq(d1.seed, d2.seed, '同课堂同时间片：种子一致（可复算）');

const big = Array.from({ length: 20 }, (_, i) => ({ student_id: String(2504408000 + i) }));
const a1 = Archive.drawNames(big, 5, '8306', 100);
const a2 = Archive.drawNames(big, 5, '8306', 200);
ok(a1.names.map((s) => s.student_id).join() !== a2.names.map((s) => s.student_id).join(), '不同时间片：点名结果不同');
eq(Archive.drawNames(students, 99, '8306', 1).names.length, 3, '抽取数超过人数时返回全部');
eq(Archive.timeSlice(new Date('2026-12-18T08:01:00+08:00')) , Archive.timeSlice(new Date('2026-12-18T08:09:59+08:00')), '10 分钟内属同一时间片');

console.log(`\n结果：通过 ${pass} 项，失败 ${fails.length} 项`);
if (fails.length) { console.log('失败用例：\n  - ' + fails.join('\n  - ')); process.exit(1); }
console.log('全部通过 ✓');
