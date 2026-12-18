/**
 * CFStats —— 答题统计增强（A4 改进的核心逻辑）
 *
 * 设计约定：
 *  - 纯函数，无 DOM 依赖；浏览器挂 window.CFStats，Node 供自测脚本导入；
 *  - 无作答时返回 empty=true，占比与正确率为 null（不产生 NaN）；
 *  - 占比与正确率统一保留 1 位小数，且各选项人数之和必等于 total。
 *
 * 对应需求：FR-10；对应用例：UC11、UC13；对应测试：TC-10。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CFStats = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /** 选项统一成 {key,label}：字符串数组 → A/B/C/D；对象数组则取 key/label */
  function normalizeOptions(options) {
    return (options || []).map((opt, i) => {
      if (typeof opt === 'string') return { key: String.fromCharCode(65 + i), label: opt };
      const key = opt.key || String.fromCharCode(65 + i);
      return { key, label: opt.label != null ? opt.label : (opt.text || '') };
    });
  }

  /**
   * 计算单题统计。
   * @param {{id:*, stem:string, options:Array, answer:string}} question
   * @param {Array<{question_id:*, student_id:string, choice:string}>} answers 可传全班答卷，内部按 question_id 过滤
   */
  function buildStats(question, answers) {
    const opts = normalizeOptions(question.options);
    const mine = (answers || []).filter((a) => String(a.question_id) === String(question.id));
    const total = mine.length;

    const perOption = opts.map((o) => {
      const count = mine.filter((a) => String(a.choice).toUpperCase() === o.key.toUpperCase()).length;
      return {
        key: o.key,
        label: o.label,
        count,
        percent: total === 0 ? null : Math.round((count / total) * 1000) / 10,
      };
    });

    const correctCount = question.answer
      ? mine.filter((a) => String(a.choice).toUpperCase() === String(question.answer).toUpperCase()).length
      : 0;

    return {
      questionId: question.id,
      stem: question.stem || '',
      answer: question.answer || '',
      total,
      empty: total === 0,
      perOption,
      correctCount,
      accuracy: total === 0 ? null : Math.round((correctCount / total) * 1000) / 10,
    };
  }

  /** 空状态判断：页面据此渲染「暂无作答」，而不是显示 0% */
  function isEmpty(stats) {
    return !stats || stats.total === 0;
  }

  function csvEscape(v) {
    const s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  /**
   * 导出 CSV：一行一个选项，正确率在该题的每一行重复，便于透视表直接聚合。
   * @param {Array} statList buildStats 的返回值数组
   */
  function toCsv(statList) {
    const head = ['题号', '题干', '选项', '选项内容', '人数', '占比(%)', '正确率(%)'];
    const lines = [head.map(csvEscape).join(',')];
    (statList || []).forEach((s) => {
      if (s.empty) {
        lines.push([s.questionId, s.stem, '', '', 0, '', ''].map(csvEscape).join(','));
        return;
      }
      s.perOption.forEach((o) => {
        lines.push([s.questionId, s.stem, o.key, o.label, o.count, o.percent, s.accuracy].map(csvEscape).join(','));
      });
    });
    return lines.join('\r\n');          // Excel 对 CRLF 更友好
  }

  /** 渲染统计表 HTML；空状态走 .empty 分支 */
  function renderStatsHtml(statList, escapeHtml) {
    const esc = escapeHtml || ((s) => String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
    if (!statList || statList.length === 0) return '<p class="empty">暂无题目</p>';
    return statList.map((s) => {
      if (s.empty) {
        return `<section class="stat-card" data-qid="${esc(s.questionId)}">`
          + `<h4>Q${esc(s.questionId)} ${esc(s.stem)}</h4>`
          + '<p class="empty">暂无作答</p></section>';
      }
      const rows = s.perOption.map((o) => {
        const isRight = String(o.key).toUpperCase() === String(s.answer).toUpperCase();
        return `<tr class="${isRight ? 'opt-right' : ''}">`
          + `<td>${esc(o.key)}</td><td>${esc(o.label)}</td>`
          + `<td>${o.count}</td><td>${o.percent}%</td>`
          + `<td>${isRight ? '正确答案' : ''}</td></tr>`;
      }).join('');
      return `<section class="stat-card" data-qid="${esc(s.questionId)}">`
        + `<h4>Q${esc(s.questionId)} ${esc(s.stem)}</h4>`
        + `<p class="stat-meta">作答 ${s.total} 人 · 正确率 ${s.accuracy}%</p>`
        + `<table class="stat-table"><thead><tr><th>选项</th><th>内容</th><th>人数</th><th>占比</th><th>备注</th></tr></thead>`
        + `<tbody>${rows}</tbody></table></section>`;
    }).join('');
  }

  return { buildStats, isEmpty, toCsv, renderStatsHtml, normalizeOptions };
});
