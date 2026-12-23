/**
 * dsh-session-tasks — a small host-only bridge for managing other top-level
 * DSH sessions from the current conversation.
 *
 * It deliberately does NOT own a UI, a registry, a database, a monitor, or any
 * derived state. Everything is a thin wrapper over the same host services the
 * sidebar and conversation controls use:
 *   sessionController, workspaceController/workspaceRegistry, goals,
 *   permissionPresets, fileUploads, sessionProjections, sessionQuery.
 */
import { createReadStream } from 'node:fs';
import { appendFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';

export const name = 'session-tasks';
export const inject = [
  'tools',
  'sessionController',
  'workspaceController',
  'workspaceRegistry',
  'goals',
  'permissionPresets',
  'modelController',
  'sessionProjections',
  'sessionQuery',
  'fileUploads',
];

const DEFAULT_CWD = 'D:\\hug_hunting';
const EXPORT_SUBDIR = ['bug-hunting', 'exports'];
const OUTPUT_SCHEMA = { type: 'object', additionalProperties: true };
/** Owner-only Client route that exposes the creator -> child Sideagent links. */
export const SIDEAGENTS_PATH = '/api/session-tasks/sideagents';
const SIDEAGENTS_DIR = join(homedir(), '.dsh', 'session-tasks');
const SIDEAGENTS_FILE = join(SIDEAGENTS_DIR, 'sideagents.json');
const PREAUTHORIZED_KEEPERS_FILE = join(SIDEAGENTS_DIR, 'preauthorized-keepers.json');
const PERMISSION_AUDIT_FILE = join(SIDEAGENTS_DIR, 'permission-audit.jsonl');

/** JSON round-trip so the output can only contain lossless JSON values. */
function clean(value) {
  return value === undefined ? null : JSON.parse(JSON.stringify(value));
}

function sendJson(res, status, payload) {
  const text = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Length', Buffer.byteLength(text, 'utf8'));
  res.end(text);
}

// The sideagent link registry lives outside the session logs: the Session API
// creates ordinary top-level Sessions and has no creator/parent field. Keep
// all reads/writes in one promise queue so route reads and record writes never
// observe a half-written file.
let sideagentQueue = Promise.resolve();
function queueSideagent(operation) {
  const result = sideagentQueue.then(operation, operation);
  sideagentQueue = result.then(() => undefined, () => undefined);
  return result;
}

async function readSideagentDoc() {
  try {
    const parsed = JSON.parse(await readFile(SIDEAGENTS_FILE, 'utf8'));
    if (!parsed || !Array.isArray(parsed.edges)) return { version: 1, edges: [] };
    return parsed;
  } catch (error) {
    if (error?.code === 'ENOENT') return { version: 1, edges: [] };
    throw error;
  }
}

async function recordSideagentEdge(ownerSessionId, childSessionId, title) {
  if (!ownerSessionId || !childSessionId || ownerSessionId === childSessionId) return false;
  await queueSideagent(async () => {
    const doc = await readSideagentDoc();
    if (doc.edges.some((edge) => edge.childSessionId === childSessionId)) return;
    doc.edges.push({ ownerSessionId, childSessionId, title: title ?? null, createdAt: Date.now() });
    await mkdir(SIDEAGENTS_DIR, { recursive: true });
    await writeFile(SIDEAGENTS_FILE, JSON.stringify(doc, null, 2) + '\n', 'utf8');
  });
  return true;
}

async function readPreauthorizedKeepers() {
  try {
    const parsed = JSON.parse(await readFile(PREAUTHORIZED_KEEPERS_FILE, 'utf8'));
    return new Set(Array.isArray(parsed?.watchKeepers) ? parsed.watchKeepers.map(String) : []);
  } catch (error) {
    if (error?.code === 'ENOENT') return new Set();
    throw error;
  }
}

async function appendPermissionAudit(entry) {
  await mkdir(SIDEAGENTS_DIR, { recursive: true });
  await appendFile(PERMISSION_AUDIT_FILE, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n', 'utf8');
}

function render(_args, value) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }];
}

function errMessage(error) {
  if (error && typeof error === 'object') {
    if (typeof error.message === 'string') return error.message;
    try { return JSON.stringify(error); } catch { /* ignore */ }
  }
  return String(error);
}

function unrefAgent(result, sessionId) {
  if (result && typeof result === 'object' && 'error' in result && result.error) {
    const e = result.error;
    throw new Error(`无法解析会话 ${sessionId}：${e.message ?? JSON.stringify(e)}`);
  }
  const agent = result?.agent ?? result;
  if (!agent?.session) throw new Error(`无法解析会话 ${sessionId}`);
  return agent;
}

function refOf(view) {
  return { id: view.id, revision: view.revision };
}

function goalView(view) {
  if (!view) return null;
  return clean(view);
}

function truncate(text, max) {
  const s = String(text ?? '');
  if (s.length <= max) return s;
  return `${s.slice(0, max)}\n…（已截断，共 ${s.length} 字符）`;
}

function blocksToText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return content == null ? '' : JSON.stringify(content);
  const parts = [];
  for (const block of content) {
    if (typeof block === 'string') { parts.push(block); continue; }
    if (!block || typeof block !== 'object') continue;
    switch (block.type) {
      case 'text':
        parts.push(block.text ?? '');
        break;
      case 'reasoning':
        break;
      case 'tool-call':
        parts.push(`[tool-call ${block.name}: ${String(block.arguments ?? '').slice(0, 400)}]`);
        break;
      case 'image':
        parts.push('[image]');
        break;
      case 'file':
        parts.push(`[file ${block.attachment?.name ?? ''}]`);
        break;
      default:
        parts.push(JSON.stringify(block).slice(0, 300));
    }
  }
  return parts.filter(Boolean).join('\n');
}

function messageOfEvent(event) {
  if (!event || typeof event !== 'object') return undefined;
  if (event.type === 'user/message') {
    const data = event.data ?? {};
    return { role: 'user', content: data.message?.content ?? data.content, source: data.source };
  }
  if (event.type === 'assistant/message') {
    const data = event.data ?? {};
    return {
      role: 'assistant',
      content: data.message?.content ?? data.content,
      interrupted: data.interrupted === true,
    };
  }
  return undefined;
}

function fallbackMarkdown(snapshot) {
  const lines = [`# Session ${snapshot?.session?.id ?? ''}`, ''];
  for (const event of snapshot?.events ?? []) {
    const msg = messageOfEvent(event);
    if (!msg) continue;
    const text = blocksToText(msg.content).trim();
    if (!text) continue;
    lines.push(msg.role === 'user' ? '## User' : '## Assistant', '', text, '');
    if (msg.interrupted) lines.push('_(interrupted)_', '');
  }
  return lines.join('\n').replace(/\n*$/, '\n');
}

function slugTitle(title) {
  const s = String(title ?? 'session')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return s || 'session';
}

async function importExportModule() {
  return import('@deepseek-ai/dsh-session-log-export');
}

export function apply(ctx) {
  const sc = ctx.sessionController;
  const wc = ctx.workspaceController;
  const wr = ctx.workspaceRegistry;

  async function getAgent(sessionId) {
    return unrefAgent(await sc.resolveAgent(sessionId), sessionId);
  }

  async function sideagentEdges() {
    return queueSideagent(async () => (await readSideagentDoc()).edges);
  }

  async function readTitle(sessionId) {
    try {
      const snap = await ctx.sessionQuery.readTitle(sessionId);
      return snap?.title ?? null;
    } catch {
      return null;
    }
  }

  async function workspaceFor(cwd) {
    const target = resolve(cwd || DEFAULT_CWD);
    const ws = await wr.resolveByPath(target);
    if (!ws) {
      throw new Error(`目录不是已登记的 DSH 工作区：${target}。请先在侧边栏把它添加为工作区。`);
    }
    return ws;
  }

  async function stageFile(sessionId, filePath, signal) {
    if (typeof filePath !== 'string' || filePath.trim() === '') throw new Error('文件路径不能为空');
    if (!/^(?:[A-Za-z]:[\\/]|\\\\|[\\/])/.test(filePath)) throw new Error(`请给绝对路径：${filePath}`);
    const source = resolve(filePath);
    const info = await stat(source);
    if (!info.isFile()) throw new Error(`不是普通文件：${source}`);
    const upload = await ctx.fileUploads.uploadStream({
      sessionId,
      data: createReadStream(source),
      name: basename(source),
      signal,
    });
    return upload.receiptId;
  }

  async function sendPrompt(sessionId, text, files, mode, signal) {
    const content = [];
    if (typeof text === 'string' && text.length > 0) content.push({ type: 'text', text });
    for (const file of files ?? []) content.push({ type: 'file', receiptId: await stageFile(sessionId, file, signal) });
    if (content.length === 0) throw new Error('prompt 与 files 至少给一个');
    const requestId = randomUUID();
    await sc.prompt({ requestId, sessionId, mode, content }, signal);
    return requestId;
  }

  function register(toolName, description, parameters, execute) {
    ctx.tools.register({
      name: toolName,
      description,
      parameters: { type: 'object', properties: parameters.properties, ...(parameters.required?.length ? { required: parameters.required } : {}) },
      output: { schema: OUTPUT_SCHEMA, render },
      host: 'independent',
      async execute(args, exec) {
        return clean(await execute(args ?? {}, exec));
      },
    });
  }

  // ---------------------------------------------------------------- create
  register(
    'task_create',
    'Create a new top-level DSH session in a workspace (default D:\\hug_hunting), give it a title, optionally send its first prompt (with local file attachments) and grant it a persistent goal. The created session appears in the normal sidebar like one you create by hand.',
    {
      properties: {
        title: { type: 'string', description: 'Session title shown in the sidebar. Required.' },
        prompt: { type: 'string', description: 'Optional first message to send to the new session.' },
        goal: { type: 'string', description: 'Optional persistent goal objective. Requires the DSH goal service; rounds uses its default unless given.' },
        rounds: { type: 'integer', minimum: 1, maximum: 256, description: 'Optional maxGoalRounds for the goal.' },
        files: { type: 'array', items: { type: 'string' }, description: 'Optional absolute local file paths attached to the first prompt.' },
        cwd: { type: 'string', description: 'Optional registered workspace directory. Defaults to D:\\hug_hunting.' },
      },
      required: ['title'],
    },
    async (args, exec) => {
      const callerSessionId = exec?.agent?.session?.id;
      if (callerSessionId) {
        const edges = await sideagentEdges();
        if (edges.some((edge) => String(edge.childSessionId) === String(callerSessionId))) {
          throw new Error('Sideagent 不能再创建顶层会话；请直接向 owner keeper 汇报/申请。');
        }
      }
      const ws = await workspaceFor(args.cwd);
      const created = await sc.create({ workspaceId: ws.id });
      const sessionId = created.sessionId;
      const ownerSessionId = exec?.agent?.session?.id;
      let renamed = false;
      try {
        const r = await sc.rename({ sessionId, title: args.title });
        renamed = true;
        const out = { sessionId, title: r.title, workspaceId: ws.id, cwd: ws.path };
        if (args.prompt !== undefined || (args.files?.length ?? 0) > 0) {
          out.requestId = await sendPrompt(sessionId, args.prompt, args.files, 'queue', exec.signal);
        }
        if (args.goal !== undefined && String(args.goal).trim() !== '') {
          const agent = await getAgent(sessionId);
          const current = ctx.goals.get(agent);
          if (current) throw new Error(`新会话已存在 goal（${current.id}），不能重复授予`);
          let view = ctx.goals.create(agent, {
            objective: String(args.goal).trim(),
            ...(args.rounds === undefined ? {} : { maxGoalRounds: args.rounds }),
          });
          if (view.phase === 'active' && view.activation === 'disarmed') {
            view = ctx.goals.resume(agent, refOf(view));
          }
          out.goal = goalView(view);
        }
        if (ownerSessionId) {
          try {
            out.sideagentRecorded = await recordSideagentEdge(ownerSessionId, sessionId, args.title);
          } catch (error) {
            // Creating the Session already succeeded; don't turn a link-registry
            // failure into a false "partial creation" result.
            out.sideagentRecordError = errMessage(error);
            console.warn(`session-tasks: could not record sideagent link ${ownerSessionId} -> ${sessionId}: ${errMessage(error)}`);
          }
        }
        return out;
      } catch (error) {
        try {
          if (renamed) await sc.rename({ sessionId, title: `[部分创建] ${args.title}` });
        } catch { /* ignore */ }
        throw new Error(`会话 ${sessionId} 已创建${renamed ? '并改名' : ''}，但后续步骤失败：${errMessage(error)}`);
      }
    },
  );

  // ------------------------------------------------------------------ send
  register(
    'task_send',
    'Send a message to an existing DSH session (queue it for the next turn, or steer the current turn), optionally attaching local files.',
    {
      properties: {
        sessionId: { type: 'string' },
        text: { type: 'string' },
        files: { type: 'array', items: { type: 'string' }, description: 'Optional absolute local file paths to attach.' },
        mode: { type: 'string', enum: ['queue', 'steer'], description: 'queue (default): next turn. steer: inject during the current run.' },
      },
      required: ['sessionId'],
    },
    async (args, exec) => {
      const callerSessionId = exec?.agent?.session?.id;
      if (callerSessionId) {
        const edges = await sideagentEdges();
        const edge = edges.find((candidate) => String(candidate.childSessionId) === String(callerSessionId));
        if (edge && String(args.sessionId) !== String(edge.ownerSessionId)) {
          throw new Error('Sideagent 的 task_send 只能发给创建它的 owner keeper；不能直接联系用户或其他会话。');
        }
      }
      const mode = args.mode === 'steer' ? 'steer' : 'queue';
      const requestId = await sendPrompt(args.sessionId, args.text, args.files, mode, exec.signal);
      return { accepted: true, sessionId: args.sessionId, requestId, mode };
    },
  );

  // ------------------------------------------------------------------ list
  register(
    'task_list',
    'List DSH sessions with title, id, workspace cwd, running state and archived/pinned flags. Defaults to the D:\\hug_hunting workspace; use all=true for every workspace, includeArchived=true to include archived sessions.',
    {
      properties: {
        all: { type: 'boolean', description: 'List every workspace (default false).' },
        includeArchived: { type: 'boolean', description: 'Include archived sessions (default false).' },
        cwd: { type: 'string', description: 'Workspace directory to filter when all is false. Defaults to D:\\hug_hunting.' },
      },
    },
    async (args, exec) => {
      const result = await sc.list({}, exec.signal);
      const archived = new Set((wr.archivedSessionIds ?? []).map(String));
      const pinned = new Set((wr.pinnedSessionIds ?? []).map(String));
      let ws = null;
      if (args.all !== true) ws = await workspaceFor(args.cwd);
      const member = ws ? new Set(ws.sessionIds.map(String)) : null;
      const rows = [];
      for (const item of result.items ?? []) {
        const id = String(item.sessionId);
        if (member && !member.has(id)) continue;
        const isArchived = archived.has(id);
        if (isArchived && args.includeArchived !== true) continue;
        rows.push({
          sessionId: item.sessionId,
          title: await readTitle(item.sessionId),
          cwd: item.cwd ?? null,
          archived: isArchived,
          pinned: pinned.has(id),
          running: item.running,
          agentAvailable: item.agentAvailable,
          blank: item.blank,
          updatedAt: item.updatedAt,
          parentSessionId: item.parentSessionId ?? null,
          origin: item.origin ?? null,
        });
      }
      return { workspace: ws ? { id: ws.id, path: ws.path } : null, total: rows.length, sessions: rows };
    },
  );

  // ------------------------------------------------------------------ read
  register(
    'task_read',
    'Read the last N user/assistant text messages of a DSH session (default 20), plus its running state. Optionally only events after sinceSeq. Large messages are truncated.',
    {
      properties: {
        sessionId: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Number of newest messages (default 20).' },
        sinceSeq: { type: 'integer', minimum: 0, description: 'Only include events with seq greater than this.' },
        maxChars: { type: 'integer', minimum: 100, maximum: 20000, description: 'Per-message text cap (default 1500).' },
      },
      required: ['sessionId'],
    },
    async (args, exec) => {
      const snapshot = await ctx.sessionQuery.readSession(args.sessionId);
      const all = [];
      for (const event of snapshot.events ?? []) {
        const m = messageOfEvent(event);
        if (!m) continue;
        if (args.sinceSeq !== undefined && event.seq <= args.sinceSeq) continue;
        const text = blocksToText(m.content).trim();
        if (!text) continue;
        all.push({
          seq: event.seq,
          time: event.time,
          role: m.role,
          text: truncate(text, args.maxChars ?? 1500),
          ...(m.interrupted ? { interrupted: true } : {}),
        });
      }
      const limit = args.limit ?? 20;
      let state = null;
      try { state = await sc.state({ sessionId: args.sessionId }, exec.signal); } catch { /* offline state may be unavailable */ }
      return {
        sessionId: args.sessionId,
        title: await readTitle(args.sessionId),
        running: state?.running ?? null,
        active: state?.active ?? null,
        cursor: snapshot.events?.at(-1)?.seq ?? null,
        hasMore: all.length > limit,
        messages: all.slice(-limit),
      };
    },
  );

  // ---------------------------------------------------------------- cancel
  register(
    'task_cancel',
    'Cancel the currently running turn of a DSH session (same as pressing Stop). Does not delete the session.',
    { properties: { sessionId: { type: 'string' } }, required: ['sessionId'] },
    async (args) => {
      const result = await sc.cancel({ sessionId: args.sessionId });
      return { sessionId: args.sessionId, result };
    },
  );

  // ---------------------------------------------------------------- rename
  register(
    'task_rename',
    'Rename a DSH session (the same durable user title the sidebar rename writes).',
    {
      properties: { sessionId: { type: 'string' }, title: { type: 'string' } },
      required: ['sessionId', 'title'],
    },
    async (args) => {
      const r = await sc.rename({ sessionId: args.sessionId, title: args.title });
      return { sessionId: args.sessionId, title: r.title, seq: r.seq };
    },
  );

  // --------------------------------------------------------------- archive
  register(
    'task_archive',
    'Archive or unarchive a DSH session. Archiving hides it from the sidebar and is reversible; pass stopActivity=true to stop running work instead of refusing when the session is active.',
    {
      properties: {
        sessionId: { type: 'string' },
        archived: { type: 'boolean', description: 'true to archive (default), false to unarchive.' },
        stopActivity: { type: 'boolean', description: 'Allow archiving an active session by stopping its work.' },
      },
      required: ['sessionId'],
    },
    async (args) => {
      const want = args.archived !== false;
      if (want) await wc.archiveSession({ sessionId: args.sessionId, ...(args.stopActivity === true ? { stopActivity: true } : {}) });
      else await wc.unarchiveSession({ sessionId: args.sessionId });
      return {
        sessionId: args.sessionId,
        archived: want,
        archivedSessionIds: wr.archivedSessionIds ?? [],
      };
    },
  );

  // ------------------------------------------------------------------- pin
  register(
    'task_pin',
    'Pin or unpin a DSH session in the sidebar (same as the native session menu pin).',
    {
      properties: { sessionId: { type: 'string' }, pinned: { type: 'boolean', description: 'true to pin (default), false to unpin.' } },
      required: ['sessionId'],
    },
    async (args) => {
      const want = args.pinned !== false;
      if (want) await wc.pinSession({ sessionId: args.sessionId });
      else await wc.unpinSession({ sessionId: args.sessionId });
      return { sessionId: args.sessionId, pinned: want, pinnedSessionIds: wr.pinnedSessionIds ?? [] };
    },
  );

  // ------------------------------------------------------------------ goal
  register(
    'task_goal',
    'Get or manage the persistent goal of a DSH session. action=get (default), set (create or edit; give objective and/or rounds), pause, resume, complete, clear.',
    {
      properties: {
        sessionId: { type: 'string' },
        action: { type: 'string', enum: ['get', 'set', 'pause', 'resume', 'complete', 'clear'], description: 'Default get.' },
        objective: { type: 'string', description: 'Goal objective, 1-4000 characters (required when creating).' },
        rounds: { type: 'integer', minimum: 1, maximum: 256, description: 'maxGoalRounds override.' },
        brief: { type: 'boolean', description: 'Omit the long objective text and return lifecycle fields only.' },
      },
      required: ['sessionId'],
    },
    async (args) => {
      const agent = await getAgent(args.sessionId);
      const action = args.action ?? 'get';
      let current = ctx.goals.get(agent) ?? null;
      const out = (view) => {
        if (!view || args.brief !== true) return goalView(view);
        return {
          id: view.id, revision: view.revision, phase: view.phase, activation: view.activation,
          maxGoalRounds: view.maxGoalRounds, roundsStarted: view.roundsStarted, updatedAt: view.updatedAt,
          ...(view.blockedReason === undefined ? {} : { blockedReason: view.blockedReason }),
        };
      };
      if (action === 'get') return { sessionId: args.sessionId, goal: out(current) };
      if (action === 'set') {
        if (current) {
          if (args.objective === undefined && args.rounds === undefined) throw new Error('编辑目标需要 objective 或 rounds');
          if (args.objective !== undefined && String(args.objective).trim() === '') throw new Error('objective 不能为空');
          const view = ctx.goals.edit(agent, refOf(current), {
            ...(args.objective === undefined ? {} : { objective: args.objective }),
            ...(args.rounds === undefined ? {} : { maxGoalRounds: args.rounds }),
          });
          return { sessionId: args.sessionId, goal: out(view) };
        }
        if (args.objective === undefined || String(args.objective).trim() === '') throw new Error('创建目标需要非空 objective');
        let view = ctx.goals.create(agent, {
          objective: String(args.objective).trim(),
          ...(args.rounds === undefined ? {} : { maxGoalRounds: args.rounds }),
        });
        if (view.phase === 'active' && view.activation === 'disarmed') view = ctx.goals.resume(agent, refOf(view));
        return { sessionId: args.sessionId, goal: out(view) };
      }
      if (!current) throw new Error('该会话没有 goal');
      if (action === 'pause') current = ctx.goals.pause(agent, refOf(current));
      else if (action === 'resume') current = ctx.goals.resume(agent, refOf(current));
      else if (action === 'complete') current = ctx.goals.complete(agent, refOf(current));
      else if (action === 'clear') {
        ctx.goals.clear(agent, refOf(current));
        return { sessionId: args.sessionId, goal: null, cleared: true };
      }
      return { sessionId: args.sessionId, goal: out(ctx.goals.get(agent) ?? current) };
    },
  );

  // ----------------------------------------------------------------- model
  register(
    'task_model',
    'Read or change a DSH session model selection. action=get (default) returns the modelSelection projection; action=list returns the model catalog; action=set with provider/model (and optional reasoningEffort) switches the session model via sessionController.selectModel. Missing provider/model on set are filled from the current selection when possible.',
    {
      properties: {
        sessionId: { type: 'string' },
        action: { type: 'string', enum: ['get', 'list', 'set'], description: 'Default get. list does not require sessionId.' },
        provider: { type: 'string' },
        model: { type: 'string' },
        reasoningEffort: { type: 'string' },
      },
    },
    async (args) => {
      if (args.action === 'list') return { catalog: await ctx.modelController.catalog() };
      if (!args.sessionId) throw new Error('需要 sessionId');
      if ((args.action ?? 'get') === 'get') {
        const agent = await getAgent(args.sessionId);
        const snap = ctx.sessionProjections.getProjections(agent.session, ['modelSelection']);
        return { sessionId: args.sessionId, modelSelection: snap.values?.modelSelection ?? null };
      }
      const agent = await getAgent(args.sessionId);
      const snap = ctx.sessionProjections.getProjections(agent.session, ['modelSelection']);
      const cur = snap.values?.modelSelection?.next ?? snap.values?.modelSelection?.lastUsed ?? null;
      const provider = args.provider ?? cur?.provider;
      const model = args.model ?? cur?.model;
      if (!provider || !model) throw new Error('需要 provider 和 model（当前会话没有可继承的选择）');
      const selected = await sc.selectModel({
        sessionId: args.sessionId,
        provider,
        model,
        ...(args.reasoningEffort === undefined ? {} : { reasoningEffort: args.reasoningEffort }),
      });
      return { sessionId: args.sessionId, selected: selected.selected };
    },
  );

  // ------------------------------------------------------------ permission
  register(
    'task_permission',
    'Read or change a DSH session permission preset. action=get (default) returns the current value and selectable presets. For a set: a Sideagent cannot change its own preset; only its owner keeper may change it (plus a pre-authorized Watch Keeper bootstrap to danger-full-access). Denials are audited. Only names from the live catalog are accepted.',
    {
      properties: {
        sessionId: { type: 'string' },
        action: { type: 'string', enum: ['get', 'set'], description: 'Default get.' },
        preset: { type: 'string', description: 'Preset name from the catalog (required for set).' },
      },
      required: ['sessionId'],
    },
    async (args, exec) => {
      const catalog = await ctx.permissionPresets.catalog();
      if ((args.action ?? 'get') === 'get') {
        const agent = await getAgent(args.sessionId);
        const current = ctx.permissionPresets.current(agent.session);
        return { sessionId: args.sessionId, current, options: catalog.options };
      }
      if (!args.preset) throw new Error('需要 preset');
      if (!catalog.options.some((o) => o.value === args.preset)) {
        throw new Error(`未知权限预设 ${args.preset}；可选：${catalog.options.map((o) => o.value).join(', ')}`);
      }
      const callerSessionId = exec?.agent?.session?.id ? String(exec.agent.session.id) : null;
      const targetSessionId = String(args.sessionId);
      let previous = null;
      try {
        const targetAgent = await getAgent(args.sessionId);
        previous = ctx.permissionPresets.current(targetAgent.session);
      } catch { /* previous is optional for the audit record */ }

      let allowed = false;
      let reason = '';
      if (!callerSessionId) {
        reason = 'missing caller session identity';
      } else if (callerSessionId === targetSessionId) {
        const keepers = await readPreauthorizedKeepers();
        if (keepers.has(callerSessionId) && args.preset === 'danger-full-access') {
          allowed = true;
          reason = 'pre-authorized Watch Keeper bootstrap to danger-full-access';
        } else {
          reason = 'a session cannot change its own permission preset; ask the owner keeper';
        }
      } else {
        const edges = await sideagentEdges();
        const edge = edges.find((candidate) =>
          String(candidate.childSessionId) === targetSessionId
          && String(candidate.ownerSessionId) === callerSessionId);
        if (edge) {
          allowed = true;
          reason = 'owner keeper changed its Sideagent preset';
        } else {
          reason = 'only the owner keeper of that Sideagent may change its permission preset';
        }
      }

      if (!allowed) {
        try {
          await appendPermissionAudit({
            allowed: false, actorSessionId: callerSessionId, targetSessionId,
            preset: args.preset, previous, reason,
          });
        } catch (error) {
          console.warn(`session-tasks: could not audit denied permission change: ${errMessage(error)}`);
        }
        throw new Error(`权限被拒绝：${reason}`);
      }

      const selection = await ctx.permissionPresets.setPreset({ sessionId: args.sessionId, preset: args.preset });
      try {
        await appendPermissionAudit({
          allowed: true, actorSessionId: callerSessionId, targetSessionId,
          preset: args.preset, previous, next: selection.currentValue, reason,
        });
      } catch (error) {
        console.warn(`session-tasks: could not audit allowed permission change: ${errMessage(error)}`);
      }
      return { sessionId: args.sessionId, ...selection };
    },
  );

  // ---------------------------------------------------------------- export
  register(
    'task_export',
    'Export a DSH session transcript as a file inside D:\\hug_hunting: format md (default; the official Markdown transcript), json (SessionLogSnapshot header+events), or jsonl (canonical session log). Returns the written file path and byte size.',
    {
      properties: {
        sessionId: { type: 'string' },
        format: { type: 'string', enum: ['md', 'json', 'jsonl'], description: 'Default md.' },
        outPath: { type: 'string', description: 'Optional path inside D:\\hug_hunting (absolute or relative to it). Defaults to bug-hunting\\exports\\<title>-<id8>.<format>.' },
      },
      required: ['sessionId'],
    },
    async (args, exec) => {
      const format = args.format ?? 'md';
      const snapshot = await ctx.sessionQuery.readSession(args.sessionId);
      let text;
      if (format === 'json') {
        text = JSON.stringify(snapshot, null, 2) + '\n';
      } else if (format === 'jsonl') {
        try {
          const mod = await importExportModule();
          text = mod.serializeSessionLog(snapshot.session, snapshot.events);
        } catch {
          text = [JSON.stringify(snapshot.session), ...(snapshot.events ?? []).map((e) => JSON.stringify(e))].join('\n') + '\n';
        }
      } else {
        try {
          const mod = await importExportModule();
          text = mod.formatSessionMarkdown(snapshot.events);
        } catch {
          text = fallbackMarkdown(snapshot);
        }
      }
      const rootAbs = resolve(DEFAULT_CWD);
      const defaultDir = resolve(rootAbs, ...EXPORT_SUBDIR);
      let target;
      if (args.outPath) {
        target = resolve(rootAbs, args.outPath);
        const inRoot = target.toLowerCase().startsWith(rootAbs.toLowerCase() + sep.toLowerCase()) || target.toLowerCase() === rootAbs.toLowerCase();
        if (!inRoot) throw new Error(`outPath 必须位于 ${rootAbs} 内`);
      } else {
        const title = (await readTitle(args.sessionId)) ?? String(args.sessionId);
        target = resolve(defaultDir, `${slugTitle(title)}-${String(args.sessionId).slice(-8)}.${format}`);
      }
      await mkdir(resolve(target, '..'), { recursive: true });
      await writeFile(target, text, 'utf8');
      return {
        sessionId: args.sessionId, format, path: target,
        bytes: Buffer.byteLength(text, 'utf8'),
        events: snapshot.events?.length ?? 0,
      };
    },
  );

  // ------------------------------------------------------- sideagent UI feed
  // The Client UI (client.js) reads this owner-only feed to render its separate
  // "Sideagent" session-panel activity. Edges are recorded only after a
  // successful task_create, so no model-maintained state is trusted here.
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: SIDEAGENTS_PATH,
      auth: 'required',
      handler: async (req, res, peer) => {
        try {
          if (peer?.principal?.kind !== 'owner') {
            sendJson(res, 403, { ok: false, error: { code: 'forbidden', message: 'Owner access required' } });
            return;
          }
          if (req.method !== 'GET') {
            res.setHeader('Allow', 'GET');
            sendJson(res, 405, { ok: false, error: { code: 'method-not-allowed', message: 'GET required' } });
            return;
          }
          const edges = await queueSideagent(async () => (await readSideagentDoc()).edges);
          const archived = new Set((wr.archivedSessionIds ?? []).map(String));
          sendJson(res, 200, {
            ok: true,
            version: 1,
            edges: edges.map((edge) => ({
              ...edge,
              archived: archived.has(String(edge.childSessionId)),
            })),
          });
        } catch (error) {
          console.warn(`session-tasks: sideagents route failed: ${errMessage(error)}`);
          if (!res.headersSent) {
            sendJson(res, 500, { ok: false, error: { code: 'internal', message: 'Could not read sideagent links' } });
          } else {
            res.end();
          }
        }
      },
    }), 'session-tasks: sideagents route');
  });
}
