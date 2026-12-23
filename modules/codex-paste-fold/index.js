import { randomUUID } from 'node:crypto'

/** Endpoint used by this bundle's Client half. Authenticated by DSH's own web session. */
export const REWIND_PATH = '/api/codex-paste-fold/rewind'
const MAX_BODY_BYTES = 16 * 1024

/**
 * Host half of the bundle.
 *
 * Besides mounting the two Client contributions, this registers one owner-only
 * route that turns a durable user message into a DSH `rewind` child Session:
 * the child inherits the exact event prefix before that message, the message
 * text is returned to the new Session's composer, and the source Session is
 * archived (DSH keeps archived logs for recovery; it never rewrites history).
 */
export function apply(ctx) {
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: REWIND_PATH,
      auth: 'required',
      handler: async (req, res, peer) => {
        try {
          await handleRewindRequest(ctx, req, res, peer)
        } catch (error) {
          ctx.logger?.warn?.(`codex-paste-fold: unexpected rewind failure: ${String(error)}`)
          if (!res.headersSent) sendJson(res, 500, failurePayload('internal-error', 'Unexpected rewind failure'))
          else res.end()
        }
      },
    }), 'codex-paste-fold: rewind route')
  })
}

function failure(status, code, message) {
  return { ok: false, status, error: { code, message } }
}

function failurePayload(code, message) {
  return { ok: false, error: { code, message } }
}

function sendJson(res, status, payload) {
  const text = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Length', Buffer.byteLength(text, 'utf8'))
  res.end(text)
}

async function readJsonBody(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += bytes.length
    if (total > MAX_BODY_BYTES) {
      const error = new Error('Request body is too large')
      error.code = 'too-large'
      throw error
    }
    chunks.push(bytes)
  }
  if (total === 0) throw new Error('Request body is empty')
  const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('JSON object required')
  return value
}

async function handleRewindRequest(ctx, req, res, peer) {
  if (peer?.principal?.kind !== 'owner') {
    sendJson(res, 403, failurePayload('forbidden', 'Owner access required'))
    return
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    sendJson(res, 405, failurePayload('method-not-allowed', 'POST required'))
    return
  }
  const contentType = String(req.headers?.['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase()
  if (contentType !== 'application/json') {
    sendJson(res, 415, failurePayload('unsupported-media-type', 'Content-Type: application/json required'))
    return
  }
  let body
  try {
    body = await readJsonBody(req)
  } catch (error) {
    sendJson(res, error?.code === 'too-large' ? 413 : 400, failurePayload('bad-request', 'A small JSON object body is required'))
    return
  }
  const keys = Object.keys(body)
  if (keys.some((key) => key !== 'sessionId' && key !== 'messageId')
    || typeof body.sessionId !== 'string' || typeof body.messageId !== 'string'
    || body.sessionId.length === 0 || body.sessionId.length > 256 || body.messageId.length === 0 || body.messageId.length > 512) {
    sendJson(res, 400, failurePayload('bad-request', 'sessionId and messageId strings are required'))
    return
  }
  const result = await performRewind(ctx, { sessionId: body.sessionId, messageId: body.messageId })
  if (result.ok) {
    sendJson(res, 200, {
      ok: true,
      sessionId: result.sessionId,
      prompt: result.prompt,
      archived: result.archived,
      attachmentsOmitted: result.attachmentsOmitted === true,
      workspaceAttached: result.workspaceAttached === true,
    })
    return
  }
  sendJson(res, result.status, failurePayload(result.error.code, result.error.message))
}

/**
 * Create the rewind child for one durable user message.
 *
 * This intentionally uses DSH's own Session/Agent services rather than editing
 * any persisted log: the source stays append-only and recoverable in the
 * archive. It mirrors SessionController's ordinary fork boundary (exact
 * inclusive prefix, synthetic closers for an open turn), with the reserved
 * `origin: 'rewind'` classification and the source recorded as parentSession.
 *
 * @param ctx - Host Context exposing sessionQuery/sessionController/agentDefaultModel/workspaceRegistry.
 * @param request - Durable source Session id and the target user message id.
 * @returns A plain result object consumed by the HTTP route and unit tests.
 */
export async function performRewind(ctx, request) {
  const sessionId = request?.sessionId
  const messageId = request?.messageId
  if (typeof sessionId !== 'string' || typeof messageId !== 'string' || sessionId.length === 0 || messageId.length === 0) {
    return failure(400, 'bad-request', 'sessionId and messageId are required')
  }

  const sessionQuery = typeof ctx.get === 'function' ? ctx.get('sessionQuery') : ctx.sessionQuery
  const controller = typeof ctx.get === 'function' ? ctx.get('sessionController') : ctx.sessionController
  const apiAgents = controller?.agents
  const agents = typeof ctx.get === 'function' ? ctx.get('agents') : ctx.agents
  const agentDefaultModel = typeof ctx.get === 'function' ? ctx.get('agentDefaultModel') : ctx.agentDefaultModel
  const workspaceRegistry = typeof ctx.get === 'function' ? ctx.get('workspaceRegistry') : ctx.workspaceRegistry
  const warn = (message, error) => ctx.logger?.warn?.(`codex-paste-fold: ${message}: ${String(error)}`)

  if (sessionQuery === undefined || apiAgents === undefined
    || typeof apiAgents.composeAgent !== 'function' || typeof apiAgents.presetForObservation !== 'function'
    || agents === undefined || typeof agents.createFromData !== 'function'
    || agentDefaultModel === undefined || workspaceRegistry === undefined) {
    return failure(503, 'service-unavailable', 'The installed DSH runtime does not expose the services required for rewind')
  }

  let observed
  try {
    observed = await sessionQuery.observeSession(sessionId)
  } catch (error) {
    return failure(404, 'session-not-found', 'The source conversation is no longer available')
  }

  try {
    const events = observed.events
    const index = events.findIndex((event) => event?.type === 'user/message' && event?.data?.id === messageId)
    if (index < 0) return failure(404, 'message-not-found', 'The selected user message no longer exists in this conversation')
    const event = events[index]
    if (event.data?.source?.kind !== 'user') return failure(409, 'not-user-message', 'Only a user-authored message can be withdrawn')
    const origin = observed.header?.origin
    if (origin === 'subagent' || origin === 'side') {
      return failure(409, 'unsupported-session-origin', 'Subagent and side conversations cannot be rewound')
    }

    const blocks = Array.isArray(event.data.content) ? event.data.content : []
    const prompt = blocks.map((block) => (block?.type === 'text' && typeof block.text === 'string' ? block.text : '')).join('')
    if (prompt.trim() === '') return failure(422, 'empty-prompt', 'The message has no text to restore')
    const attachmentsOmitted = blocks.some((block) => block?.type !== 'text')

    const targetSeq = event.seq
    const boundary = Number.isSafeInteger(targetSeq) ? targetSeq - 1 : -1
    if (boundary < 0 || events[boundary]?.seq !== boundary) {
      return failure(409, 'no-prefix', 'This message has no earlier history to rewind from')
    }

    let composition
    try {
      composition = await apiAgents.composeAgent(apiAgents.presetForObservation(observed))
    } catch (error) {
      warn('could not compose the Agent preset for the rewind child', error)
      return failure(500, 'compose-failed', 'Could not prepare the rewound conversation')
    }

    const childId = `session-${randomUUID()}`
    // Stop and archive the source before creating any child, so a turn that is
    // still streaming cannot keep producing output or side effects during setup.
    // If child creation then fails, unarchive the source to restore its visibility.
    try {
      await workspaceRegistry.archiveSession(sessionId, { stopActivity: true })
    } catch (error) {
      warn(`could not stop and archive source ${sessionId}; no child was created`, error)
      return failure(500, 'archive-failed', 'Could not stop and archive the source conversation')
    }
    const restoreSource = async (reason) => {
      try {
        await workspaceRegistry.unarchiveSession(sessionId)
        return true
      } catch (error) {
        warn(`rewind child failed (${reason}) and source ${sessionId} could not be unarchived`, error)
        return false
      }
    }

    let child
    try {
      child = await observed.data.fork(childId, {
        at: boundary,
        meta: {
          origin: 'rewind',
          parentSession: sessionId,
          ...(composition.agentPreset === undefined ? {} : { agentPreset: composition.agentPreset }),
        },
      })
    } catch (error) {
      warn(`could not fork prefix ${boundary} of session ${sessionId}`, error)
      const restored = await restoreSource('fork-failed')
      return restored
        ? failure(500, 'fork-failed', 'Could not create the rewound conversation; the source was restored')
        : failure(500, 'rollback-failed', 'Could not create the rewound conversation or restore the archived source')
    }

    try {
      const { provider, model } = agentDefaultModel.currentSelection()
      await agents.createFromData(child, {
        mode: 'create',
        agentOptions: { provider, model },
        setup: composition.setup,
      })
    } catch (error) {
      warn(`could not initialise the rewind child of session ${sessionId}`, error)
      const restored = await restoreSource('create-failed')
      return restored
        ? failure(500, 'create-failed', 'Could not open the rewound conversation; the source was restored')
        : failure(500, 'rollback-failed', 'Could not open the rewound conversation or restore the archived source')
    }

    // Attach the child to the same Workspace as its source, matching session.fork.
    let workspace
    try {
      workspace = await locateWorkspace(ctx, observed.header)
    } catch (error) {
      warn('could not locate the source Workspace', error)
    }
    let workspaceAttached = false
    if (workspace !== undefined) {
      try {
        await workspace.attachSession(childId)
        workspaceAttached = true
      } catch (error) {
        warn(`could not attach rewind child ${childId} to its Workspace`, error)
      }
    }

    return { ok: true, sessionId: childId, prompt, archived: true, attachmentsOmitted, workspaceAttached }
  } finally {
    try {
      await observed[Symbol.dispose]?.()
    } catch (error) {
      warn('could not release the source Session observation', error)
    }
  }
}

/** Same rule as SessionController's fork: direct Workspace membership, else the source's lineage. */
async function locateWorkspace(ctx, sourceHeader) {
  const registry = typeof ctx.get === 'function' ? ctx.get('workspaceRegistry') : ctx.workspaceRegistry
  const workspaces = registry.list()
  const direct = workspaces.find((workspace) => workspace.sessionIds.includes(sourceHeader.id))
  if (direct !== undefined || sourceHeader.parentSession === undefined) return direct
  const sessionQuery = typeof ctx.get === 'function' ? ctx.get('sessionQuery') : ctx.sessionQuery
  if (typeof sessionQuery?.traceSession !== 'function') return undefined
  const lineage = await sessionQuery.traceSession(sourceHeader.id)
  for (const ancestor of lineage.ancestors) {
    const workspace = workspaces.find((candidate) => candidate.sessionIds.includes(ancestor.header.id))
    if (workspace !== undefined) return workspace
  }
  return undefined
}
