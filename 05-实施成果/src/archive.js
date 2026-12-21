/**
 * CFArchive —— 过程化课堂数据入仓（A5 自拟改进的核心逻辑）
 *
 * 设计约定：
 *  - 只负责"把内存数据变成规范文本"，不负责网络提交；提交由 archiveBatch() 调 putOnline()；
 *  - 伪名化在此完成：姓名不出现，学号只留后 4 位，主键是课程内序号 seq；
 *  - 生成前做体积预检（Contents API 单文件 1 MB 上限）。
 *
 * 对应需求：FR-03、FR-04、FR-05、FR-14；对应用例：UC09；对应测试：TC-06、TC-11。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CFArchive = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SCHEMA_VERSION = '1.0';
  const ONE_MB = 1024 * 1024;

  /** 课程内序号：按名单顺序 001、002…，作为归档文件的主键 */
  function assignSeq(students) {
    const byId = Object.create(null);
    const list = [];
    (students || []).forEach((s, i) => {
      const seq = String(i + 1).padStart(3, '0');
      byId[s.student_id] = seq;
      list.push({ seq, student_id: s.student_id });
    });
    return { byId, list };
  }

  /** 伪名化：只保留学号后 4 位 */
  function maskStudent(studentId) {
    const s = String(studentId || '');
    return s.length <= 4 ? s : s.slice(-4);
  }

  function byteSize(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str).length;
    return Buffer.byteLength(str, 'utf8');
  }

  function csvEscape(v) {
    const s = String(v == null ? '' : v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  // ── 五个文件的构建 ────────────────────────────────────────────────

  function buildRoster(students, seqMap) {
    const arr = (students || []).map((s) => ({
      seq: seqMap.byId[s.student_id],
      id_tail: maskStudent(s.student_id),
      major: s.major || '未填写',
      row: s.row == null ? null : s.row,
    }));
    return JSON.stringify(arr, null, 2);
  }

  /**
   * 考勤表。
   * 基础五列（与 SCHEMA 1.0 对齐）；若调用方带上了课堂过程字段
   * （dwell_seconds / left_at / left_reason / rejoin_count / device_count / rollcall_hit / rollcall_miss），
   * 则追加为扩展列——版本记为 1.1，便于同一套归档兼容 v1 与 v2 的 live 原型。
   */
  function buildAttendanceCsv(students, attendance, seqMap) {
    const map = Object.create(null);
    (attendance || []).forEach((a) => { map[a.student_id] = a; });
    const EXT = ['first_join_at', 'last_seen_at', 'left_at', 'left_reason',
      'dwell_seconds', 'rejoin_count', 'device_count', 'rollcall_hit', 'rollcall_miss'];
    const extended = (attendance || []).some((a) => a && a.dwell_seconds != null);
    const lines = [['seq', 'id_tail', 'status', 'note', 'updated_at'].concat(extended ? EXT : []).join(',')];
    (students || []).forEach((s) => {
      const a = map[s.student_id] || {};
      const row = [
        seqMap.byId[s.student_id],
        maskStudent(s.student_id),
        a.status || '正常',
        csvEscape(a.note || ''),
        a.updated_at || '',
      ];
      if (extended) {
        row.push(csvEscape(a.first_join_at || ''), csvEscape(a.last_seen_at || ''),
          csvEscape(a.left_at || ''), csvEscape(a.left_reason || ''),
          a.dwell_seconds == null ? '' : a.dwell_seconds,
          a.rejoin_count == null ? '' : a.rejoin_count,
          a.device_count == null ? '' : a.device_count,
          a.rollcall_hit == null ? '' : a.rollcall_hit,
          a.rollcall_miss == null ? '' : a.rollcall_miss);
      }
      lines.push(row.join(','));
    });
    return lines.join('\n');
  }

  function buildDanmakuJsonl(danmaku, seqMap) {
    return (danmaku || []).map((d) => JSON.stringify({
      id: d.id,
      seq: seqMap.byId[d.student_id] || null,
      content: d.content,
      hidden: !!d.hidden,
      created_at: d.created_at,
    })).join('\n');
  }

  function buildQuestionsJson(questions) {
    const arr = (questions || []).map((q) => ({
      id: q.id,
      stem: q.stem,
      options: q.options,
      answer: q.answer,
      status: q.status || 'live',
      created_at: q.created_at,
    }));
    return JSON.stringify(arr, null, 2);
  }

  function buildAnswersCsv(answers, seqMap) {
    const lines = ['question_id,seq,choice,created_at'];
    (answers || []).forEach((a) => {
      lines.push([a.question_id, seqMap.byId[a.student_id] || '', a.choice, a.created_at || ''].join(','));
    });
    return lines.join('\n');
  }

  /**
   * 组装整个 data/<classroomId>/ 目录的内容。
   * @returns {{files:Object<string,string>, counts:Object, meta:Object, paths:Object}}
   */
  function buildArchiveFiles(input) {
    const students = input.students || [];
    const seqMap = assignSeq(students);
    const counts = {
      roster: students.length,
      attendance: (input.attendance || []).length,
      danmaku: (input.danmaku || []).length,
      questions: (input.questions || []).length,
      answers: (input.answers || []).length,
    };
    const meta = {
      classroomId: input.classroomId,
      archivedAt: input.archivedAt || new Date().toISOString(),
      drawSeed: input.drawSeed == null ? null : input.drawSeed,
      counts,
      schemaVersion: SCHEMA_VERSION,
    };
    const base = `data/${input.classroomId}/`;
    const paths = {
      roster: `${base}roster.json`,
      attendance: `${base}attendance.csv`,
      danmaku: `${base}danmaku.jsonl`,
      questions: `${base}questions.json`,
      answers: `${base}answers.csv`,
      meta: `${base}meta.json`,
    };
    const files = {};
    files[paths.roster] = buildRoster(students, seqMap);
    files[paths.attendance] = buildAttendanceCsv(students, input.attendance, seqMap);
    files[paths.danmaku] = buildDanmakuJsonl(input.danmaku, seqMap);
    files[paths.questions] = buildQuestionsJson(input.questions);
    files[paths.answers] = buildAnswersCsv(input.answers, seqMap);
    files[paths.meta] = JSON.stringify(meta, null, 2);
    return { files, counts, meta, paths };
  }

  /** 体积预检：任一文件超过 1 MB 则整体拒发，避免中途失败留下半套文件 */
  function precheckSize(files, limit) {
    const cap = limit || ONE_MB;
    const oversize = [];
    Object.keys(files || {}).forEach((p) => {
      const n = byteSize(files[p]);
      if (n > cap) oversize.push({ path: p, bytes: n });
    });
    return { ok: oversize.length === 0, oversize, limit: cap };
  }

  // ── 可复现点名 ────────────────────────────────────────────────────

  /** FNV-1a 32 位：把「课堂码 + 时间片」压成整数种子 */
  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return h >>> 0;
  }

  /** mulberry32：小而确定的伪随机数生成器，同种子必得同序列 */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** 时间片：默认 10 分钟粒度，同一课堂同一时间片内的点名结果必然相同 */
  function timeSlice(date, minutes) {
    const step = (minutes || 10) * 60 * 1000;
    return Math.floor((date ? date.getTime() : Date.now()) / step);
  }

  /**
   * 抽取点名对象。
   * @param {Array} students 参与名单
   * @param {number} count 抽取人数
   * @param {string} classroomId
   * @param {number} slice timeSlice() 的返回值
   * @returns {{names:Array, seed:number, participants:number, slice:number}}
   */
  function drawNames(students, count, classroomId, slice) {
    const list = (students || []).slice();
    const participants = list.length;
    const seed = fnv1a(`${classroomId}|${slice}`);
    const rng = mulberry32(seed);
    for (let i = list.length - 1; i > 0; i--) {         // Fisher–Yates，用固定种子洗牌
      const j = Math.floor(rng() * (i + 1));
      const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    const n = Math.max(0, Math.min(count == null ? 1 : count, participants));
    return { names: list.slice(0, n), seed, participants, slice };
  }

  return {
    SCHEMA_VERSION, ONE_MB,
    assignSeq, maskStudent, byteSize,
    buildRoster, buildAttendanceCsv, buildDanmakuJsonl, buildQuestionsJson, buildAnswersCsv,
    buildArchiveFiles, precheckSize,
    fnv1a, mulberry32, timeSlice, drawNames,
  };
});
