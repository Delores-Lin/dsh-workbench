# dsh-codex-paste-fold

DSH bundle that ports two small Codex/ChatGPT composer behaviours, adds a
native-rewind "withdraw" action to durable user messages, and defaults the
work-step transcript to Codex-like collapsed progress. The UI features run in
the Client; one owner-only Host route performs the rewind.

## Paste long text as a file

- Pasting into the main message composer (`[data-composer-card]` contenteditable) with
  **1000+ characters** or **20+ lines** of plain text turns the paste into a
  `text/plain` File named `pasted-text-N.txt`, routed through DSH's own composer
  file-intake path. The text becomes a normal draft attachment.
- Hold **Shift** while pasting (or use Shift+Insert / a Shift-held context-menu paste)
  to bypass the conversion and insert the text directly.
- The hint above the composer reports the attachment name and the Shift gesture for
  about 1 second; it uses the same notice surface as DSH's composer notices and is
  centred to the composer card width.
- Clipboard payloads that already contain files, other inputs, and disabled composers
  are left to DSH's built-in handlers.
- Before intercepting, the plugin checks the composer's own hidden file picker. If
  DSH currently refuses file intake there (disabled picker or image-only subagent
  continuation), the paste is not consumed and stays an ordinary text paste — it
  is never silently swallowed.

## Fold long user-message bubbles

- Durable user messages whose bubble overflows its own theme-scaled 10-line height
  get a single-chevron expand/collapse icon beside the message's copy control
  (down when collapsed, up when expanded). Hover or keyboard focus shows the
  localized `Show more` / `Show less` (`展开全文` / `收起全文`) explanation.
- Collapsed bubbles keep their original width and clamp height with a bottom fade;
  expanding restores the full bubble. Short messages get no extra control.
- The fold decision is measured in a layout effect before paint, so restored
  conversations do not flash fully expanded first. The button matches the host
  action-row hit height and focus/hover treatment, and reports `aria-expanded`.
- Queue and pending previews are untouched; only rendered durable user bubbles are
  measured.

## Codex-like collapsed work steps

- DSH already implements Codex-style process groups natively: while a Turn is
  active, reasoning, searches, commands and tool calls share one live
  `ProcessGroupHeader` (`data-step-process`) whose left-side activity icon
  corresponds to the latest task (thinking, search, read/write, command, web,
  agents, …) and swaps to a chevron on hover/focus; its title uses DSH's running
  `TextShimmer`, and
  whose group body starts collapsed. Clicking the header expands the complete
  process record (reasoning previews, search queries, commands and outputs) in
  a capped scrollable body; clicking again collapses it. Settled Turns fold
  behind DSH's native worked-for summary and can be reopened there.
- The settled Turn overview is the one native summary that had no task glyph.
  The plugin prefixes it with a `currentColor` mask icon sized to the content
  font: a thinking sparkle for pure-reasoning turns, a command/tool glyph when
  the Host reports tool calls, and an agents glyph when it reports subagents
  (agents takes precedence). These are CSS pseudo-elements on the existing
  `[data-turn-process]` button, so its label, duration, disabled/expanded
  states, keyboard behavior and click handling are unchanged.
- That grouping is enabled by `ui-chat.transcriptView = 'standard'`. On Web the
  built-in default is `detailed`, which leaves the currently running Turn flat
  (the long list of separate thinking/search/command rows). This plugin uses
  the public `ConfigForms` API to select its own default, `standard`, only when
  the user layer has never explicitly set `transcriptView`. An explicit choice
  in Settings → 工作步骤展示 (`compact`/`standard`/`detailed`/`verbose`) is always
  respected and is never overwritten. The chosen default is persisted as a
  normal `ui-chat` preference; no Host internals or DOM rewriting are involved.
- To see the flat list again, choose Detailed or Verbose in Settings; to make
  the process summary even terser choose Compact.

## Withdraw a user message

- Durable user bubbles containing text get an icon-only **撤回 / Withdraw** action
  beside Copy and the fold toggle; hover or keyboard focus shows the localized
  explanation. Bubbles without any text (for example image-only messages),
  pending steering echoes and queue previews have no withdraw action. DSH suppresses
  its user-actions row for durable steering messages in this version, so those do
  not get the button either.
- Clicking opens a themed confirmation dialog (`撤回这条消息？` / `Withdraw this
  message?`). Nothing changes until **确认撤回 / Withdraw message** is pressed. The
  dialog explains that the text returns to the composer, this message plus every
  reply and action after it are dropped from the conversation, and the original
  conversation is archived. While the request is in flight both buttons are
  disabled and the dialog exposes `aria-busy` plus a polite progress status; errors
  stay inside the dialog and can be retried or cancelled. The request has a 20 s
  abort timeout and navigation retries are bounded.
- On confirm the Host creates a native DSH **rewind child** using the reserved
  `origin: 'rewind'` header: `parentSession` is the source and the inherited prefix
  ends at the event immediately before the target user message. DSH's own fork
  machinery closes any open turn at that cut. Once validation and preset
  composition succeed, the Host archives the source first with `stopActivity: true`
  so a still-running reply is stopped before child setup; if fork or Agent creation
  then fails, the Host unarchives the source and reports whether that recovery
  succeeded. The successful child is attached to the source's Workspace and opens
  in place of the source, inheriting earlier history without the ordinary-fork
  divider. Subagent and side conversations are refused before any state change;
  chained rewind children remain eligible.
- The Client refreshes the Session catalog, opens the returned child, and calls the
  public `requestDraftInitialization(binding, { prompt, whenDraftExists: 'replace' })`
  so the original text is waiting in the new child's composer for editing and
  resending. The withdrawn bubble and everything after it are absent from the new
  conversation; the archived source is kept by DSH for recovery and is not
  physically deleted. If the child was created but cannot be opened automatically,
  the Client unarchives the source and reports that a new copy may be present rather
  than claiming nothing happened; a failed unarchive is reported separately.
- Only text blocks are carried back to the composer. Files/images attached to the
  withdrawn message are omitted (the Host reports `attachmentsOmitted`); the
  confirmation dialog explicitly warns that attachments do not come back. The
  composer's plain-text draft API in DSH 0.3.0-rc.4 has no public way to recreate
  uploaded attachment drafts.

## Notes

- Targets DSH 0.3.0-rc.4 Web UI. Uses the `conversation.input.dock` and
  `conversation.chat.user-actions` Client slots, and hooks the rendered
  `[data-message-bubble]` geometry for the fold decision.
- Work-step collapsing is DSH's own native behavior; the plugin contributes only
  the default preference, not a replacement renderer. This is intentional: the
  native group keeps scrolling, reduced-motion, keyboard focus, ARIA
  `aria-expanded`/`aria-controls`, running shimmer, turn folding and settled
  summaries working together.
- Withdraw adds `codex-message-withdraw` to `conversation.chat.user-actions` and an
  authenticated `POST /api/codex-paste-fold/rewind` route in `index.js`. The route
  accepts only DSH's `owner` principal and a tiny JSON body `{ sessionId, messageId }`;
  it never accepts paths, commands or arbitrary text. The prompt is computed on the
  Host from the durable message, never from the browser.
- The Host path mirrors DSH's own SessionController fork composition
  (`sessionQuery.observeSession` → compose the preserved Agent preset →
  archive source → `data.fork` → `ctx.agents.createFromData` → attach Workspace,
  with rollback to unarchive on setup failure) but writes the `rewind`
  classification the public fork RPC does not expose. Because it
  relies on DSH 0.3.0-rc.4 internals, re-test withdraw after upgrading DSH.
- Paste interception listens for `paste` in the window capture phase because
  DSH's composer paste route is private to the InputBar in this version. Rich
  clipboard content is converted from its `text/plain` representation.
- Thresholds live at the top of `client.js`: `LONG_TEXT_MIN_CHARS`,
  `LONG_TEXT_MIN_LINES`, `FOLD_LINES`, `HINT_MS`.
- `index.js` exports `performRewind(ctx, { sessionId, messageId })` for offline
  tests; its result is a plain object and the HTTP route only projects it to JSON.
- The conversion hint confirms the hand-off to DSH's draft attachment path; the
  attachment rail remains the authority for upload progress or failure. When a
  bubble is expanded, `Show less` sits at the bottom of the message because the
  host only offers the action row after user content in this version.
