'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { decompress } = require('fzstd');

const DSH_DIR = path.join(os.homedir(), '.dsh');

/** 解压并解析一个 session.jsonl.zstd，返回事件数组 */
function readSessionFile(filePath) {
  const comp = fs.readFileSync(filePath);
  const raw = decompress(comp);
  const text = Buffer.from(raw).toString('utf8');
  const events = [];
  for (const line of text.split('\n')) {
    const l = line.trim();
    if (!l) continue;
    try { events.push(JSON.parse(l)); } catch { /* skip */ }
  }
  return events;
}

/** 列出所有会话文件 */
function listSessionFiles() {
  const out = [];
  const sessionsRoot = path.join(DSH_DIR, 'sessions');
  if (!fs.existsSync(sessionsRoot)) return out;
  const cwdDirs = fs.readdirSync(sessionsRoot, { withFileTypes: true });
  for (const cd of cwdDirs) {
    if (!cd.isDirectory()) continue;
    const cwdPath = path.join(sessionsRoot, cd.name);
    let subs = [];
    try { subs = fs.readdirSync(cwdPath, { withFileTypes: true }); } catch { continue; }
    for (const s of subs) {
      if (!s.isDirectory()) continue;
      const sessionDir = path.join(cwdPath, s.name);
      const zstdPath = path.join(sessionDir, 'session.jsonl.zstd');
      if (fs.existsSync(zstdPath)) {
        const st = fs.statSync(zstdPath);
        out.push({ dir: sessionDir, file: zstdPath, size: st.size, mtime: st.mtimeMs, cwdKey: cd.name });
      }
    }
  }
  return out;
}

/** 解析单个会话的所有 usage 记录 */
function parseSessionUsage(sessionFile) {
  const events = readSessionFile(sessionFile);
  const usages = [];
  const requests = [];
  let sessionMeta = null;
  for (const ev of events) {
    if (ev.type === 'session') {
      sessionMeta = { id: ev.id, createdAt: ev.createdAt, cwd: ev.cwd, agentPreset: ev.agentPreset };
    } else if (ev.type === 'assistant/chunk' && ev.data && ev.data.chunk && ev.data.chunk.type === 'usage') {
      const u = ev.data.chunk.usage || {};
      usages.push({
        time: ev.time || ev.data.time,
        turn: ev.data.turn,
        step: ev.data.step,
        inputTokens: u.inputTokens || 0,
        outputTokens: u.outputTokens || 0,
        cacheReadTokens: u.cacheReadTokens || 0,
        reasoningTokens: u.reasoningTokens || 0
      });
    } else if (ev.type === 'request/header' && ev.data && ev.data.header && ev.data.header.config) {
      requests.push({
        time: ev.time,
        provider: ev.data.header.config.provider,
        model: ev.data.header.config.model,
        reasoningEffort: ev.data.header.config.reasoningEffort,
        maxTokens: ev.data.header.config.maxTokens
      });
    }
  }
  return { meta: sessionMeta, usages, requests };
}

/** 解析所有会话，聚合统计数据 */
function loadAllStats() {
  const sessions = listSessionFiles();
  const sessionsData = [];
  let grandTotal = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, reasoningTokens: 0, cacheWriteTokens: 0, requests: 0 };
  const byDay = {};
  const byHour = {};
  const byModel = {};

  for (const s of sessions) {
    try {
      const parsed = parseSessionUsage(s.file);
      const sessionTotal = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, reasoningTokens: 0, requests: 0 };
      for (const u of parsed.usages) {
        sessionTotal.inputTokens += u.inputTokens;
        sessionTotal.outputTokens += u.outputTokens;
        sessionTotal.cacheReadTokens += u.cacheReadTokens;
        sessionTotal.reasoningTokens += u.reasoningTokens;
        sessionTotal.requests += 1;

        const d = new Date(u.time);
        const dayKey = d.toISOString().slice(0, 10);
        const hourKey = dayKey + 'T' + String(d.getHours()).padStart(2, '0');
        if (!byDay[dayKey]) byDay[dayKey] = { input: 0, output: 0, cacheRead: 0, reasoning: 0, requests: 0 };
        byDay[dayKey].input += u.inputTokens;
        byDay[dayKey].output += u.outputTokens;
        byDay[dayKey].cacheRead += u.cacheReadTokens;
        byDay[dayKey].reasoning += u.reasoningTokens;
        byDay[dayKey].requests += 1;
        if (!byHour[hourKey]) byHour[hourKey] = { input: 0, output: 0, cacheRead: 0, reasoning: 0, requests: 0 };
        byHour[hourKey].input += u.inputTokens;
        byHour[hourKey].output += u.outputTokens;
        byHour[hourKey].cacheRead += u.cacheReadTokens;
        byHour[hourKey].reasoning += u.reasoningTokens;
        byHour[hourKey].requests += 1;
      }
      if (parsed.requests.length) {
        const model = parsed.requests[parsed.requests.length - 1].model || 'unknown';
        if (!byModel[model]) byModel[model] = { input: 0, output: 0, cacheRead: 0, requests: 0 };
        byModel[model].input += sessionTotal.inputTokens;
        byModel[model].output += sessionTotal.outputTokens;
        byModel[model].cacheRead += sessionTotal.cacheReadTokens;
        byModel[model].requests += sessionTotal.requests;
      }

      grandTotal.inputTokens += sessionTotal.inputTokens;
      grandTotal.outputTokens += sessionTotal.outputTokens;
      grandTotal.cacheReadTokens += sessionTotal.cacheReadTokens;
      grandTotal.reasoningTokens += sessionTotal.reasoningTokens;
      grandTotal.requests += sessionTotal.requests;

      sessionsData.push({
        id: parsed.meta ? parsed.meta.id : path.basename(s.dir),
        cwd: parsed.meta ? parsed.meta.cwd : s.cwdKey,
        createdAt: parsed.meta ? parsed.meta.createdAt : s.mtime,
        fileSize: s.size,
        ...sessionTotal
      });
    } catch (e) {
      // 会话可能正在写入，跳过
    }
  }

  sessionsData.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  return {
    generatedAt: Date.now(),
    sessions: sessionsData,
    totals: grandTotal,
    byDay: Object.keys(byDay).sort().map(k => ({ date: k, ...byDay[k] })),
    byHour: Object.keys(byHour).sort().map(k => ({ hour: k, ...byHour[k] })),
    byModel: Object.entries(byModel).map(([model, v]) => ({ model, ...v }))
  };
}

module.exports = { loadAllStats, listSessionFiles, parseSessionUsage, DSH_DIR };
