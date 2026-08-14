'use strict';

const charts = {};
let stats = null;
let selectedDay = 'all';
let refreshing = false;

const FMT = new Intl.NumberFormat('zh-CN');
const PALETTE = ['#4f8cff', '#34d399', '#fbbf24', '#a78bfa', '#f87171', '#22d3ee', '#f472b6', '#fb923c'];

function fmtTokens(n) {
  if (!n) return '0';
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return String(n);
}

function fmtDate(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function renderCards() {
  const t = stats.totals || { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, reasoningTokens: 0, requests: 0 };
  const empty = !stats.byDay || stats.byDay.length === 0;
  if (empty) {
    const cards = document.querySelector('.cards');
    if (cards && !document.getElementById('emptyHint')) {
      const hint = document.createElement('div');
      hint.id = 'emptyHint';
      hint.className = 'empty-hint';
      hint.innerHTML = '暂无使用数据 —— 运行 DeepSeek Harness 并完成一些对话后，用量统计会自动出现';
      cards.parentNode.insertBefore(hint, cards.nextSibling);
    }
  } else {
    const hint = document.getElementById('emptyHint');
    if (hint) hint.remove();
  }
  const totalInput = t.inputTokens + t.cacheReadTokens;
  const hitRate = totalInput > 0 ? (t.cacheReadTokens / totalInput * 100) : 0;
  const savedPct = totalInput > 0 ? (t.cacheReadTokens / totalInput * 100) : 0;
  document.getElementById('totalInput').textContent = fmtTokens(totalInput);
  document.getElementById('subUncached').textContent = fmtTokens(t.inputTokens);
  document.getElementById('totalOutput').textContent = fmtTokens(t.outputTokens);
  document.getElementById('subReasoning').textContent = fmtTokens(t.reasoningTokens);
  document.getElementById('totalCacheRead').textContent = fmtTokens(t.cacheReadTokens);
  document.getElementById('subSaved').textContent = savedPct.toFixed(1) + '%';
  document.getElementById('cacheHitRate').textContent = hitRate.toFixed(1) + '%';
  document.getElementById('totalRequests').textContent = FMT.format(t.requests);
  document.getElementById('totalSessions').textContent = FMT.format(stats.sessions.length);
}

function mkChart(id, config) {
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart(document.getElementById(id), config);
}

const LEGEND = { labels: { color: '#8b96ab', boxWidth: 10, boxHeight: 10, usePointStyle: true, pointStyle: 'circle', font: { size: 11 }, padding: 14 } };
const PIE_TOOLTIP = {
  color: '#e8ecf4', backgroundColor: 'rgba(15,20,29,.95)', borderColor: '#232c3d', borderWidth: 1,
  padding: 10, cornerRadius: 8, boxPadding: 4,
  callbacks: { label: ctx => {
    const total = ctx.dataset.data.reduce((a, b) => a + (b || 0), 0);
    const val = ctx.parsed;
    return ' ' + ctx.label + ': ' + fmtTokens(val) + ' (' + (total ? (val / total * 100).toFixed(1) : 0) + '%)';
  }}
};

/** 环形图中心文字插件 */
const centerText = {
  id: 'centerText',
  afterDraw(chart) {
    const meta = chart.getDatasetMeta(0);
    if (!meta.data.length) return;
    const x = meta.data[0].x, y = meta.data[0].y;
    const { ctx } = chart;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#8b96ab';
    ctx.font = '11px "Segoe UI", "Microsoft YaHei"';
    ctx.fillText(chart.options.plugins.centerText.top || '', x, y - 12);
    ctx.fillStyle = '#e8ecf4';
    ctx.font = 'bold 16px "Segoe UI", "Microsoft YaHei"';
    ctx.fillText(chart.options.plugins.centerText.value || '', x, y + 11);
    ctx.restore();
  }
};

/** 获取选中日期的聚合数据 */
function getDayData() {
  if (selectedDay === 'all') {
    return stats.byDay.reduce((acc, d) => {
      acc.cacheRead += d.cacheRead; acc.input += d.input; acc.output += d.output; acc.reasoning += d.reasoning; acc.requests += d.requests;
      return acc;
    }, { cacheRead: 0, input: 0, output: 0, reasoning: 0, requests: 0 });
  }
  return stats.byDay.find(d => d.date === selectedDay) || { cacheRead: 0, input: 0, output: 0, reasoning: 0, requests: 0 };
}

/** 填充日期选择器 */
function fillDaySelect() {
  const sel = document.getElementById('daySelect');
  if (!sel) return;
  const prev = sel.value || 'all';
  sel.innerHTML = '';
  const optAll = document.createElement('option');
  optAll.value = 'all';
  optAll.textContent = '全部日期';
  sel.appendChild(optAll);
  for (const d of stats.byDay) {
    const o = document.createElement('option');
    o.value = d.date;
    o.textContent = d.date;
    sel.appendChild(o);
  }
  sel.value = stats.byDay.some(d => d.date === prev) ? prev : 'all';
  selectedDay = sel.value;
}

function onDayChange() {
  selectedDay = document.getElementById('daySelect').value;
  renderDaily();
  renderCost();
}

/** Token 构成 —— 环形图 */
function renderDaily() {
  const d = getDayData();
  const total = d.cacheRead + d.input + d.output;
  mkChart('dailyChart', {
    type: 'doughnut',
    data: {
      labels: ['缓存命中', '未缓存输入', '输出'],
      datasets: [{
        data: [d.cacheRead, d.input, d.output],
        backgroundColor: ['#34d399', '#4f8cff', '#fbbf24'],
        borderColor: '#141a26', borderWidth: 2, hoverOffset: 8
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '62%',
      plugins: {
        centerText: { top: '总 Token', value: fmtTokens(total) },
        legend: LEGEND,
        tooltip: PIE_TOOLTIP
      }
    },
    plugins: [centerText]
  });
}

/** 实际消耗构成 —— 环形图 */
function renderCost() {
  const d = getDayData();
  const total = d.input + d.output;
  mkChart('costChart', {
    type: 'doughnut',
    data: {
      labels: ['未缓存输入', '输出'],
      datasets: [{
        data: [d.input, d.output],
        backgroundColor: ['#4f8cff', '#fbbf24'],
        borderColor: '#141a26', borderWidth: 2, hoverOffset: 8
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '62%',
      plugins: {
        centerText: { top: '实际消耗', value: fmtTokens(total) },
        legend: LEGEND,
        tooltip: PIE_TOOLTIP
      }
    },
    plugins: [centerText]
  });
}

/** 缓存命中率趋势 */
function renderHitRate() {
  const days = stats.byDay.slice(-14);
  const labels = days.map(d => d.date.slice(5));
  const rates = days.map(d => {
    const total = d.input + d.cacheRead;
    return total > 0 ? +(d.cacheRead / total * 100).toFixed(1) : null;
  });
  mkChart('hitChart', {
    type: 'line',
    data: { labels, datasets: [{
      label: '命中率 %', data: rates,
      borderColor: '#34d399', borderWidth: 2,
      backgroundColor: ctx => {
        const c = ctx.chart.ctx, g = c.createLinearGradient(0, 0, 0, 260);
        g.addColorStop(0, 'rgba(52,211,153,.25)'); g.addColorStop(1, 'rgba(52,211,153,0)');
        return g;
      },
      fill: true, tension: .35, pointRadius: 4, pointBackgroundColor: '#34d399', spanGaps: true
    }]},
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: {
        x: { ticks: { color: '#5c6679', font: { size: 11 } }, grid: { display: false } },
        y: { min: 0, max: 100, ticks: { color: '#5c6679', font: { size: 11 }, callback: v => v + '%' }, grid: { color: '#1c2332' } }
      },
      plugins: {
        legend: { display: false },
        tooltip: { ...PIE_TOOLTIP, callbacks: { label: ctx => ' 命中率: ' + ctx.parsed.y + '%' } }
      }
    }
  });
}

/** 模型分布 */
function renderModel() {
  const models = stats.byModel.filter(m => (m.input + m.output + m.cacheRead) > 0);
  const labels = models.map(m => m.model.length > 26 ? m.model.slice(0, 24) + '…' : m.model);
  const data = models.map(m => m.input + m.output + m.cacheRead);
  mkChart('modelChart', {
    type: 'doughnut',
    data: { labels, datasets: [{ data, backgroundColor: PALETTE, borderColor: '#141a26', borderWidth: 2, hoverOffset: 6 }] },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '62%',
      plugins: {
        centerText: { top: '总 Token', value: fmtTokens(data.reduce((a, b) => a + b, 0)) },
        legend: { position: 'bottom', labels: { color: '#8b96ab', boxWidth: 10, boxHeight: 10, font: { size: 11 }, padding: 12 } },
        tooltip: PIE_TOOLTIP
      }
    },
    plugins: [centerText]
  });
}

/** 每小时请求量 —— 细柱 + 渐变 */
function renderHourly() {
  const hours = stats.byHour.slice(-24);
  const labels = hours.map(h => h.hour.slice(11) + ':00');
  const reqs = hours.map(h => h.requests);
  const input = hours.map(h => h.input);
  const grad = ctx => {
    const c = ctx.chart.ctx;
    const g = c.createLinearGradient(0, 0, 0, 260);
    g.addColorStop(0, 'rgba(167,139,250,.9)');
    g.addColorStop(1, 'rgba(167,139,250,.25)');
    return g;
  };
  mkChart('hourChart', {
    type: 'bar',
    data: { labels, datasets: [
      { label: '请求数', data: reqs, backgroundColor: grad, borderRadius: 6, borderSkipped: false, barPercentage: .45, categoryPercentage: .6, yAxisID: 'y' },
      { label: '输入 token', data: input, backgroundColor: 'rgba(79,140,255,.15)', borderColor: '#4f8cff', borderWidth: 2, borderRadius: 6, borderSkipped: false, barPercentage: .45, categoryPercentage: .6, yAxisID: 'y1', type: 'line', tension: .35, pointRadius: 2.5, pointBackgroundColor: '#4f8cff' }
    ]},
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: {
        x: { ticks: { color: '#5c6679', font: { size: 10 }, maxRotation: 45 }, grid: { display: false } },
        y: { position: 'left', beginAtZero: true, ticks: { color: '#5c6679', font: { size: 10 } }, grid: { color: '#1c2332' }, title: { display: true, text: '请求数', color: '#5c6679', font: { size: 10 } } },
        y1: { position: 'right', beginAtZero: true, ticks: { color: '#5c6679', font: { size: 10 }, callback: v => fmtTokens(v) }, grid: { drawOnChartArea: false }, title: { display: true, text: '输入 token', color: '#5c6679', font: { size: 10 } } }
      },
      plugins: {
        legend: LEGEND,
        tooltip: { ...PIE_TOOLTIP, callbacks: { label: ctx => ' ' + ctx.dataset.label + ': ' + fmtTokens(ctx.parsed.y) } }
      }
    }
  });
}

function renderSessions() {
  const tb = document.querySelector('#sessionTable tbody');
  tb.innerHTML = '';
  for (const s of stats.sessions) {
    const totalIn = s.inputTokens + s.cacheReadTokens;
    const hit = totalIn > 0 ? (s.cacheReadTokens / totalIn * 100).toFixed(0) + '%' : '—';
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${fmtDate(s.createdAt)}</td>
      <td title="${s.id}">${s.id.slice(0, 20)}…</td>
      <td title="${s.cwd}">${s.cwd || '—'}</td>
      <td class="num">${s.requests}</td>
      <td class="num">${fmtTokens(s.inputTokens)}</td>
      <td class="num">${fmtTokens(s.outputTokens)}</td>
      <td class="num">${fmtTokens(s.cacheReadTokens)}</td>
      <td class="num">${fmtTokens(s.reasoningTokens)}</td>
      <td class="num">${hit}</td>`;
    tb.appendChild(tr);
  }
  document.getElementById('sessionCount').textContent = stats.sessions.length + ' 个会话';
}

async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
  const res = await window.dshStats.load();
  if (res.error) {
    document.getElementById('errorBox').textContent = '加载失败: ' + res.error;
    document.getElementById('errorBox').classList.remove('hidden');
    return;
  }
  document.getElementById('errorBox').classList.add('hidden');
  stats = res;
  fillDaySelect();
  renderCards();
  renderDaily();
  renderCost();
  renderHitRate();
  renderModel();
  renderHourly();
  renderSessions();
  } finally {
    refreshing = false;
    const t = document.getElementById('refreshTime');
    if (t) t.textContent = '最后刷新: ' + new Date().toLocaleTimeString('zh-CN');
  }
}

/* ============ 工具栏逻辑 ============ */

function setHarnessStatus(state, text) {
  const dot = document.getElementById('statusDot');
  if (dot) dot.className = 'status-dot ' + state;
  const t = document.getElementById('statusText');
  if (t) t.textContent = text;
}

function setHarnessButtons(startDisabled, stopDisabled) {
  const bs = document.getElementById('btnStart');
  const bp = document.getElementById('btnStop');
  if (bs) bs.disabled = startDisabled;
  if (bp) bp.disabled = stopDisabled;
}

async function refreshHarnessStatus() {
  try {
    const s = await window.dshStats.harnessStatus();
    if (s && s.running) {
      setHarnessStatus('on', 'Harness 运行中');
      setHarnessButtons(true, false);
    } else {
      setHarnessStatus('off', 'Harness 未运行');
      setHarnessButtons(false, true);
    }
  } catch (e) {
    setHarnessStatus('off', '状态获取失败');
    setHarnessButtons(false, true);
  }
}

async function switchView(name) {
  try {
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === name));
    await window.dshStats.switchView(name);
  } catch (e) {
    console.error('switch view failed', e);
  }
}

async function startHarness() {
  setHarnessButtons(true, true);
  setHarnessStatus('busy', '正在启动 Harness…');
  try {
    const res = await window.dshStats.harnessStart();
    if (res && res.ok) {
      setHarnessStatus('on', res.already ? 'Harness 已在运行' : '启动成功');
      setHarnessButtons(true, false);
      switchView('web');
    } else {
      setHarnessStatus('off', '启动失败: ' + ((res && res.error) || '未知错误'));
      setHarnessButtons(false, true);
    }
  } catch (e) {
    setHarnessStatus('off', '启动失败: ' + e.message);
    setHarnessButtons(false, true);
  }
}

async function stopHarness() {
  setHarnessButtons(true, true);
  setHarnessStatus('busy', '正在停止 Harness…');
  try {
    const res = await window.dshStats.harnessStop();
    if (res && res.ok) {
      setHarnessStatus('off', 'Harness 已停止');
      setHarnessButtons(false, true);
    } else {
      setHarnessStatus('on', (res && res.error) || '停止失败');
      setHarnessButtons(true, false);
    }
  } catch (e) {
    setHarnessStatus('on', '停止失败: ' + e.message);
    setHarnessButtons(true, false);
  }
}

/* ============ 启动 ============ */
(async () => {
  const dir = await window.dshStats.dataDir();
  document.getElementById('dataDir').textContent = '数据目录: ' + dir;
  await refresh();
  refreshHarnessStatus();
  // 手动刷新：仅状态灯每 15 秒轻量检测（不做数据重载），数据刷新全靠按钮
  setInterval(refreshHarnessStatus, 15000);
})();
