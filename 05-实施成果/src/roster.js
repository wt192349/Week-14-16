/**
 * CFRoster —— 名单导入校验（A1 改进的核心逻辑）
 *
 * 设计约定：
 *  - 纯函数，无 DOM 依赖，浏览器与 Node 共用同一份文件（UMD 包装）；
 *  - 浏览器中挂到 window.CFRoster，由 classflow.js 的 parseRosterText() 调用；
 *  - Node 中通过 module.exports 供自测脚本导入。
 *
 * 对应需求：FR-01；对应用例：UC02、UC03；对应测试：TC-01…TC-04。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CFRoster = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ID_RE = /^\d{8,12}$/;          // 学号：8–12 位纯数字
  const MAJOR_PLACEHOLDER = '未填写';

  /** 按制表符或逗号切分一行；含制表符时以制表符为准（Excel 粘贴的常见形态） */
  function splitLine(line) {
    return (line.indexOf('\t') >= 0 ? line.split('\t') : line.split(',')).map((c) => c.trim());
  }

  /** 判断首行是否为表头，避免把「学号 姓名 专业」当成数据行 */
  function isHeader(cells) {
    const a = cells[0] || '';
    const b = cells[1] || '';
    return /学号|student|^id$/i.test(a) || /姓名|name/i.test(b);
  }

  /**
   * 校验名单文本。
   * @param {string} text 粘贴文本 / CSV 文本
   * @returns {{rows:Array, warnings:Array, summary:{success:number, skipped:number, total:number}, summaryText:string}}
   *   rows[].status: 'ok' | 'bad_id' | 'dup'
   *   rows[].isDuplicate: 该学号出现多次时为 true（首条也标，便于两行同时高亮）
   */
  function validate(text) {
    const lines = String(text == null ? '' : text).split(/\r?\n/);
    const rows = [];
    const warnings = [];
    const firstSeenAt = Object.create(null);   // student_id -> 首次出现的行号
    const counts = Object.create(null);        // student_id -> 出现次数
    let success = 0;
    let skipped = 0;
    let start = 0;

    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      if (isHeader(splitLine(lines[i]))) start = i + 1;
      break;
    }

    for (let i = start; i < lines.length; i++) {
      const raw = lines[i];
      if (!raw.trim()) continue;                // 空行不计入跳过，避免统计噪声
      const lineNo = i + 1;
      const cells = splitLine(raw);
      const studentId = cells[0] || '';
      const name = cells[1] || '';
      const majorRaw = cells[2] || '';
      const majorFilled = majorRaw === '';

      if (!studentId) {
        warnings.push({ line: lineNo, code: 'EMPTY_ID', message: `第 ${lineNo} 行学号为空，已跳过` });
        rows.push({ line: lineNo, student_id: '', name, major: MAJOR_PLACEHOLDER, status: 'bad_id', majorFilled, isDuplicate: false });
        skipped += 1;
        continue;
      }

      counts[studentId] = (counts[studentId] || 0) + 1;

      if (!ID_RE.test(studentId)) {
        warnings.push({ line: lineNo, code: 'BAD_ID', message: `第 ${lineNo} 行学号格式非法（需 8–12 位数字）：${studentId}` });
        rows.push({ line: lineNo, student_id: studentId, name, major: majorRaw || MAJOR_PLACEHOLDER, status: 'bad_id', majorFilled, isDuplicate: false });
        skipped += 1;
        continue;
      }

      if (firstSeenAt[studentId]) {
        warnings.push({ line: lineNo, code: 'DUP_ID', message: `第 ${lineNo} 行学号重复（与第 ${firstSeenAt[studentId]} 行相同），已跳过：${studentId}` });
        rows.push({ line: lineNo, student_id: studentId, name, major: majorRaw || MAJOR_PLACEHOLDER, status: 'dup', majorFilled, isDuplicate: true });
        skipped += 1;
        continue;
      }

      firstSeenAt[studentId] = lineNo;
      rows.push({ line: lineNo, student_id: studentId, name, major: majorRaw || MAJOR_PLACEHOLDER, status: 'ok', majorFilled, isDuplicate: false });
      success += 1;
    }

    // 重复学号：把首条也标记出来，界面才能两行一起高亮
    rows.forEach((r) => {
      if (r.student_id && counts[r.student_id] > 1) r.isDuplicate = true;
    });

    const total = success + skipped;
    return {
      rows,
      warnings,
      summary: { success, skipped, total },
      summaryText: `成功 ${success} 行 / 跳过 ${skipped} 行`,
    };
  }

  /** 生成预览行 HTML：问题行加 .row-bad 高亮，并带行号与提示 */
  function renderPreviewRows(result, escapeHtml) {
    const esc = escapeHtml || ((s) => String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
    return result.rows.map((r) => {
      const cls = r.status === 'ok' && !r.isDuplicate ? 'row-ok'
        : (r.isDuplicate ? 'row-bad row-dup' : 'row-bad');
      const flag = r.isDuplicate ? '重复学号' : (r.status === 'bad_id' ? '学号非法' : '');
      const majorCls = r.majorFilled ? ' major-empty' : '';
      return `<tr class="${cls}" data-line="${r.line}">`
        + `<td class="col-line">${r.line}</td>`
        + `<td>${esc(r.student_id)}</td>`
        + `<td>${esc(r.name)}</td>`
        + `<td class="${majorCls.trim()}">${esc(r.major)}</td>`
        + `<td class="col-flag">${esc(flag)}</td>`
        + '</tr>';
    }).join('');
  }

  return { validate, renderPreviewRows, ID_RE, MAJOR_PLACEHOLDER };
});
