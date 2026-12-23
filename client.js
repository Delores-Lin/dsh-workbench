// dsh-workbench client entry: one ModuleLoader registration containing both
// original factory bodies. Each factory receives the shared require table;
// their inject lists are unioned and both apply() bodies run for each context.
window.__ModuleLoader__.load({
  id: 'dsh-workbench',
  factory(require) {
    const codexPasteFold = (function(require) {

    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const NS = 'codex-paste-fold'

    /** Plain-text length (UTF-16 code units as reported by the clipboard). */
    const LONG_TEXT_MIN_CHARS = 1000
    /** Line count (\\n separated) that also triggers conversion on its own. */
    const LONG_TEXT_MIN_LINES = 20
    /** Visible lines of a collapsed user-message bubble. */
    const FOLD_LINES = 10
    /** How long the paste hint stays above the composer. */
    const HINT_MS = 1000
    /** Owner-only Host route that creates the native DSH rewind child. */
    const WITHDRAW_ENDPOINT = '/api/codex-paste-fold/rewind'
    /** DSH's native work-details presentation preference. */
    const CHAT_SETTINGS_NAMESPACE = 'ui-chat'
    const TRANSCRIPT_VIEW_FIELD = 'transcriptView'
    const PROCESS_VIEW_DEFAULT = 'standard'
    /** Icon-only action buttons with a hover/focus explanation bubble. */
    const ACTION_ICON = {
      expanded: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="1 1 14 14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path vector-effect="non-scaling-stroke" d="M4 10L7.29289 6.70711C7.68342 6.31658 8.31658 6.31658 8.70711 6.70711L12 10"/></svg>',
      collapsed: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="1 1 14 14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path vector-effect="non-scaling-stroke" d="M4 6L7.29289 9.29289C7.68342 9.68342 8.31658 9.68342 8.70711 9.29289L12 6"/></svg>',
      withdraw: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.8 7.2a5.3 5.3 0 1 0 1.5-3.8"/><path d="M2.4 2.9v2.9h2.9"/><path d="M8 4.9v3.5l2.3 1.3"/></svg>',
    }
    const ACTION_ICON_URL = Object.fromEntries(Object.entries(ACTION_ICON).map(([key, svg]) =>
      [key, `url("data:image/svg+xml,${encodeURIComponent(svg)}")`]))

    /**
     * Host Tooltip in this version is not a Client module export, so use a
     * lightweight body-portal bubble with measured viewport fitting. It covers
     * both hover and keyboard focus without being clipped by the Chat scrollport.
     */
    function IconAction({ icon, label, tooltip, extraProps, onClick }) {
      const buttonRef = React.useRef(null)
      const [position, setPosition] = React.useState(null)
      const show = React.useCallback(() => {
        const el = buttonRef.current
        if (el === null || typeof document === 'undefined') return
        const rect = el.getBoundingClientRect()
        const bubbleWidth = Math.min(Math.max(tooltip.length, 4) * 13 + 14, Math.max(80, 50 * window.innerWidth / 100), Math.max(80, window.innerWidth - 24))
        const bubbleHeight = 26
        const gap = 8
        const above = rect.top - gap - bubbleHeight >= 8
        const top = above ? rect.top - gap - bubbleHeight : rect.bottom + gap
        const center = rect.left + rect.width / 2
        const left = Math.min(Math.max(center, bubbleWidth / 2 + 12), Math.max(bubbleWidth / 2 + 12, window.innerWidth - bubbleWidth / 2 - 12))
        setPosition({ top, left, width: bubbleWidth, side: above ? 'top' : 'bottom' })
      }, [tooltip])
      const hide = React.useCallback(() => { setPosition(null) }, [])
      const visible = position !== null
      React.useEffect(() => {
        if (!visible) return
        window.addEventListener('scroll', hide, true)
        window.addEventListener('resize', hide)
        return () => {
          window.removeEventListener('scroll', hide, true)
          window.removeEventListener('resize', hide)
        }
      }, [visible, hide])
      return h(React.Fragment, null,
        h('button', {
          ...extraProps,
          ref: buttonRef,
          type: 'button',
          className: 'dsh-cp-icon-action',
          'data-icon': icon,
          'aria-label': label,
          onClick,
          onPointerEnter: (event) => { if (event.pointerType !== 'touch') show() },
          onPointerLeave: hide,
          onFocus: show,
          onBlur: hide,
        }),
        position !== null && typeof document !== 'undefined'
          ? (() => {
            const bubble = h('span', {
              role: 'tooltip',
              className: 'dsh-cp-tooltip',
              'data-side': position.side,
              style: {
                top: `${position.top}px`,
                left: `${position.left}px`,
                maxWidth: `${position.width}px`,
              },
            }, tooltip)
            return typeof document.body !== 'undefined' ? ReactDOM.createPortal(bubble, document.body) : bubble
          })()
          : null)
    }

    /** Monochrome, original task glyphs for the left side of settled overview rows. */
    const OVERVIEW_ICON = {
      thinking: `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M7.2 1.7c.35 3.45 2.8 5.9 6.25 6.25v.1C10 8.4 7.55 10.85 7.2 14.3h-.1C6.75 10.85 4.3 8.4.85 8.05v-.1C4.3 7.6 6.75 5.15 7.1 1.7h.1Z"/><path d="M12.1 1.3c.15 1.05.8 1.7 1.85 1.85v.1c-1.05.15-1.7.8-1.85 1.85h-.1c-.15-1.05-.8-1.7-1.85-1.85v-.1c1.05-.15 1.7-.8 1.85-1.85h.1Z"/></svg>')}")`,
      command: `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M2.2 2.5a1.2 1.2 0 0 1 1.2-1.2h9.2a1.2 1.2 0 0 1 1.2 1.2v11a1.2 1.2 0 0 1-1.2 1.2H3.4a1.2 1.2 0 0 1-1.2-1.2v-11Zm1.5.3v10.4h8.6V2.8H3.7Zm1.1 2.1h1.05L7.1 6.25 5.85 7.6H4.8l1.25-1.35L4.8 4.9Zm2.9 0h3v1.1h-3V4.9Zm-2.9 4h1.05L7.1 10.25 5.85 11.6H4.8l1.25-1.35L4.8 8.9Zm2.9 0h3v1.1h-3V8.9Z"/></svg>')}")`,
      agents: `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M4.6 2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6Zm6.8 0a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6ZM2.8 4.8h1.2v3H8v1.2H4A1.2 1.2 0 0 1 2.8 7.8V4.8Zm10.4 0h-1.2v3H8V9h4a1.2 1.2 0 0 0 1.2-1.2V4.8ZM5.6 9.6h4.8v1.2H5.6V9.6ZM3 11.2a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4Zm10 0a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4Zm-5 0a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4Z"/></svg>')}")`,
    }

    const zh = {
      'hint.saved': '已将长文本转为附件 {name}',
      'hint.shift': '按住 Shift 再粘贴，可直接插入文本',
      'fold.showMore': '展开全文',
      'fold.showLess': '收起',
      'fold.title.collapsed': '展开全文',
      'fold.title.expanded': '收起全文',
      'withdraw.action': '撤回',
      'withdraw.title': '撤回',
      'withdraw.body': '确认后，这条消息的文字会回到输入框；这条消息以及它之后的所有回复和操作都会从当前对话中舍弃，原对话会转为存档。',
      'withdraw.note': '只会带回文字内容，附件不会自动恢复。你可以在重新发送前修改。',
      'withdraw.cancel': '取消',
      'withdraw.confirm': '确认撤回',
      'withdraw.working': '正在撤回…',
      'withdraw.error.generic': '撤回失败，请稍后重试。',
      'withdraw.error.network': '无法连接 DSH 或请求超时，请确认服务仍在运行后重试。',
      'withdraw.error.unavailable': '当前缺少撤回所需的 DSH 服务，未做任何更改。',
      'withdraw.error.notFound': '找不到这条消息，对话可能已更新；请刷新后重试。',
      'withdraw.error.notUser': '只能撤回由你发送的消息。',
      'withdraw.error.unsupportedOrigin': '目前只能撤回普通对话（包括撤回后的分支）里的消息，不支持子任务或旁支对话。',
      'withdraw.error.noText': '这条消息没有可带回输入框的文字。',
      'withdraw.error.noPrefix': '这条消息之前没有可保留的对话内容。',
      'withdraw.error.archiveFailed': '无法停止并归档原对话，未做任何更改。请稍后重试。',
      'withdraw.error.rollbackFailed': '撤回未完成，而且原对话未能自动恢复显示。请刷新页面后在侧栏或已归档中找回原对话。',
      'withdraw.error.openFailed': '撤回后的新对话已创建，但未能自动切换。已尝试将原对话恢复为可访问状态；如果侧栏出现新副本，请打开它或将其归档。',
      'withdraw.error.failed': '撤回没有完成，原对话未被舍弃。请稍后重试。',
    }
    const en = {
      'hint.saved': 'Converted long text to attachment {name}',
      'hint.shift': 'Hold Shift while pasting to insert text directly',
      'fold.showMore': 'Show more',
      'fold.showLess': 'Show less',
      'fold.title.collapsed': 'Show more',
      'fold.title.expanded': 'Show less',
      'withdraw.action': 'Withdraw',
      'withdraw.title': 'Withdraw',
      'withdraw.body': 'The message text will return to the composer. This message and every reply and action after it will be dropped from the conversation, and the original conversation will be archived.',
      'withdraw.note': 'Only text is restored; attachments are not re-added. You can edit the text before sending it again.',
      'withdraw.cancel': 'Cancel',
      'withdraw.confirm': 'Withdraw message',
      'withdraw.working': 'Withdrawing…',
      'withdraw.error.generic': 'Withdraw failed. Please try again.',
      'withdraw.error.network': 'Could not reach DSH or the request timed out. Check that it is still running and try again.',
      'withdraw.error.unavailable': 'A DSH service required for withdraw is unavailable; nothing was changed.',
      'withdraw.error.notFound': 'That message could not be found. The conversation may have changed; refresh and try again.',
      'withdraw.error.notUser': 'Only messages you sent can be withdrawn.',
      'withdraw.error.unsupportedOrigin': 'Only messages in a normal conversation (including a rewound continuation) can be withdrawn. Subagent and side conversations are not supported.',
      'withdraw.error.noText': 'This message has no text to restore to the composer.',
      'withdraw.error.noPrefix': 'There is no earlier conversation to keep before this message.',
      'withdraw.error.archiveFailed': 'Could not stop and archive the original conversation; nothing was changed. Please try again.',
      'withdraw.error.rollbackFailed': 'Withdraw did not complete and the original conversation could not be made visible again automatically. Refresh and look for it in the sidebar or Archive.',
      'withdraw.error.openFailed': 'The new rewound conversation was created but could not be opened automatically. The original conversation was restored if possible; if you see an extra copy in the sidebar, open or archive it.',
      'withdraw.error.failed': 'Withdraw did not complete and the source conversation was not dropped. Please try again.',
    }

    /* ------------------------------------------------------------------ *
     * Shared module state (per loaded Client module instance)
     * ------------------------------------------------------------------ */

    const hintListeners = new Set()
    const syntheticEvents = new WeakSet()
    let attachmentSeq = 0

    function publishHint(payload) {
      for (const listener of [...hintListeners]) {
        try {
          listener(payload)
        } catch (error) {
          console.error('[codex-paste-fold] hint listener failed', error)
        }
      }
    }

    function subscribeHint(listener) {
      hintListeners.add(listener)
      return () => { hintListeners.delete(listener) }
    }

    function isLongText(text) {
      return text.length >= LONG_TEXT_MIN_CHARS || text.split('\n').length >= LONG_TEXT_MIN_LINES
    }

    /* ------------------------------------------------------------------ *
     * Paste interception
     * ------------------------------------------------------------------ */

    /**
     * Whether DSH's own file picker in this composer currently accepts a text
     * file. InputBar disables its hidden file input whenever `canAcceptDrop`
     * is false and narrows `accept` for image-only subagent continuations.
     * Without this check an editable-looking composer can silently drop the
     * file-only paste we would synthesize.
     */
    function composerAcceptsTextFile(card) {
      const picker = card.querySelector('input[type="file"]')
      if (picker === null || picker.disabled === true) return false
      const accept = picker.getAttribute('accept')
      if (accept === null || accept.trim() === '') return true
      return accept.split(',').some((part) => {
        const token = part.trim().toLowerCase()
        return token === 'text/plain' || token === '.txt' || token === 'text/*'
      })
    }

    function isEditableComposerEditor(target) {
      if (!(target instanceof Element)) return null
      const editor = target.closest('[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]')
      if (editor === null) return null
      const card = editor.closest('[data-composer-card]')
      if (card === null) return null
      if (editor.closest('[inert]') !== null) return null
      if (editor.getAttribute('aria-disabled') === 'true') return null
      if (!composerAcceptsTextFile(card)) return null
      return editor
    }

    function hasFilePayload(data) {
      if (data.files && data.files.length > 0) return true
      if (data.items && data.items.length > 0) {
        for (const item of data.items) {
          if (item.kind === 'file') return true
        }
      }
      return false
    }

    function makePasteHandler(shiftState) {
      return (event) => {
        if (event.defaultPrevented || syntheticEvents.has(event)) return
        const data = event.clipboardData
        if (data === null || data === undefined) return

        const path = typeof event.composedPath === 'function' ? event.composedPath() : []
        const target = path.find((node) => node instanceof Element)
          ?? (event.target instanceof Element ? event.target : null)
        const editor = isEditableComposerEditor(target)
        if (editor === null) return

        // Pasted files keep DSH's built-in intake path.
        if (hasFilePayload(data)) return
        // Shift-held paste (Shift+Insert, Ctrl+Shift+V, or a Shift-held menu paste)
        // inserts the text directly.
        if (shiftState.down || event.shiftKey === true) return

        const text = data.getData('text/plain')
        if (typeof text !== 'string' || text.length === 0 || !isLongText(text)) return

        // Build the file and synthetic event before suppressing the native paste.
        let name
        let synthetic
        try {
          attachmentSeq += 1
          name = `pasted-text-${attachmentSeq}.txt`
          const file = new File([text], name, { type: 'text/plain' })
          const transfer = new DataTransfer()
          transfer.items.add(file)
          synthetic = new ClipboardEvent('paste', {
            clipboardData: transfer,
            bubbles: true,
            cancelable: true,
          })
          const check = synthetic.clipboardData
          if (check === null || check === undefined || check.files === undefined || check.files.length === 0) {
            console.warn('[codex-paste-fold] synthetic ClipboardEvent cannot carry files; falling back to text paste')
            return
          }
        } catch (error) {
          console.warn('[codex-paste-fold] data-transfer paste unsupported; falling back to text paste', error)
          return
        }

        syntheticEvents.add(synthetic)
        event.preventDefault()
        event.stopImmediatePropagation()
        try {
          editor.dispatchEvent(synthetic)
        } catch (error) {
          console.error('[codex-paste-fold] failed to dispatch the file paste', error)
          return
        }
        publishHint({ name })
      }
    }

    const KEY_SHIFT = 'Shift'
    function installPasteBridge() {
      if (typeof window === 'undefined' || typeof document === 'undefined') return () => {}
      const shiftState = { down: false }
      const onKeyDown = (event) => { if (event.key === KEY_SHIFT) shiftState.down = true }
      const onKeyUp = (event) => { if (event.key === KEY_SHIFT) shiftState.down = false }
      const onBlur = () => { shiftState.down = false }
      const onVisibility = () => { if (document.visibilityState === 'hidden') shiftState.down = false }
      const onPaste = makePasteHandler(shiftState)

      window.addEventListener('keydown', onKeyDown, true)
      window.addEventListener('keyup', onKeyUp, true)
      window.addEventListener('blur', onBlur)
      document.addEventListener('visibilitychange', onVisibility)
      window.addEventListener('paste', onPaste, true)
      return () => {
        window.removeEventListener('keydown', onKeyDown, true)
        window.removeEventListener('keyup', onKeyUp, true)
        window.removeEventListener('blur', onBlur)
        document.removeEventListener('visibilitychange', onVisibility)
        window.removeEventListener('paste', onPaste, true)
      }
    }

    /* ------------------------------------------------------------------ *
     * Fold styles
     * ------------------------------------------------------------------ */

    function foldCss() {
      return [
        '/* dsh-codex-paste-fold: collapse long user-message bubbles */',
        '[data-message-bubble][data-dsh-prompt-fold="collapsed"] {',
        '  box-sizing: border-box;',
        `  max-height: calc(20px + (22px + var(--dsh-content-font-delta, 0px)) * ${FOLD_LINES});`,
        '  overflow: hidden;',
        '  -webkit-mask-image: linear-gradient(to bottom, currentColor 0%, currentColor calc(100% - 2.6em), transparent 100%);',
        '  mask-image: linear-gradient(to bottom, currentColor 0%, currentColor calc(100% - 2.6em), transparent 100%);',
        '}',
        '/* Keep the actions row visible while one of our durable-message controls exists in it. */',
        '[data-clock="start"]:has([data-dsh-prompt-fold]), [data-clock="start"]:has([data-dsh-withdraw]) { opacity: 1 !important; }',
        '[data-dsh-prompt-fold-toggle]:hover {',
        '  background: var(--dsw-alias-interactive-bg-hover) !important;',
        '  color: var(--dsw-alias-label-secondary) !important;',
        '}',
        '[data-dsh-prompt-fold-toggle]:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; border-radius: 4px; }',
        '[data-dsh-withdraw-button]:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover) !important; color: var(--dsw-alias-state-error-primary) !important; }',
        '[data-dsh-withdraw-button]:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; border-radius: 4px; }',
        '[data-dsh-withdraw-cancel]:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover) !important; }',
        '[data-dsh-withdraw-confirm]:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover) !important; }',
        '.dsh-cp-icon-action {',
        '  position: relative;',
        '  display: inline-flex;',
        '  align-items: center;',
        '  justify-content: center;',
        '  box-sizing: border-box;',
        '  width: calc(24px + var(--dsh-content-font-delta, 0px));',
        '  height: calc(28px + var(--dsh-content-font-delta, 0px));',
        '  background: transparent;',
        '  border: none;',
        '  border-radius: var(--dsw-radius-sm);',
        '  padding: 0;',
        '  margin: 0;',
        '  color: var(--dsw-alias-label-secondary);',
        '  cursor: pointer;',
        '}',
        '.dsh-cp-icon-action::before {',
        '  content: "";',
        '  display: block;',
        '  width: calc(16px + var(--dsh-content-font-delta, 0px));',
        '  height: calc(16px + var(--dsh-content-font-delta, 0px));',
        '  background-color: currentColor;',
        '  -webkit-mask-repeat: no-repeat;',
        '  -webkit-mask-position: center;',
        '  -webkit-mask-size: contain;',
        '  mask-repeat: no-repeat;',
        '  mask-position: center;',
        '  mask-size: contain;',
        '}',
        '.dsh-cp-icon-action[data-icon="expanded"]::before {',
        `  -webkit-mask-image: ${ACTION_ICON_URL.expanded};`,
        `  mask-image: ${ACTION_ICON_URL.expanded};`,
        '}',
        '.dsh-cp-icon-action[data-icon="collapsed"]::before {',
        `  -webkit-mask-image: ${ACTION_ICON_URL.collapsed};`,
        `  mask-image: ${ACTION_ICON_URL.collapsed};`,
        '}',
        '.dsh-cp-icon-action[data-icon="withdraw"]::before {',
        `  -webkit-mask-image: ${ACTION_ICON_URL.withdraw};`,
        `  mask-image: ${ACTION_ICON_URL.withdraw};`,
        '}',
        '.dsh-cp-tooltip {',
        '  position: fixed;',
        '  z-index: 1100;',
        '  display: inline-flex;',
        '  align-items: center;',
        '  box-sizing: border-box;',
        '  width: max-content;',
        '  max-width: min(50vw, calc(100vw - 24px));',
        '  padding: 3px 7px;',
        '  border-radius: var(--dsw-radius-sm);',
        '  background: var(--dsw-alias-tooltip-bg);',
        '  color: var(--dsw-alias-tooltip-label);',
        '  font-family: inherit;',
        '  font-size: 13px;',
        '  font-weight: 400;',
        '  line-height: 20px;',
        '  white-space: pre-line;',
        '  overflow-wrap: break-word;',
        '  pointer-events: none;',
        '  animation: dsh-cp-tooltip-in 150ms ease;',
        '}',
        '.dsh-cp-tooltip[data-side="top"] { transform: translate(-50%, -100%); }',
        '.dsh-cp-tooltip[data-side="bottom"] { transform: translateX(-50%); }',
        '@keyframes dsh-cp-tooltip-in { from { opacity: 0; } }',
        '@media (prefers-reduced-motion: reduce) {',
        '  .dsh-cp-tooltip { animation: none; }',
        '}',
        '/* Settled Turn overview: prefix the native label with a task glyph. Running groups',
        '   already use the host\'s own activity icon and live TextShimmer in their header. */',
        '[data-turn-process]::before {',
        '  content: "";',
        '  flex: none;',
        '  display: inline-block;',
        '  width: calc(16px + var(--dsh-content-font-delta, 0px));',
        '  height: calc(16px + var(--dsh-content-font-delta, 0px));',
        '  margin-right: 6px;',
        '  background-color: currentColor;',
        '  -webkit-mask-repeat: no-repeat;',
        '  -webkit-mask-position: center;',
        '  -webkit-mask-size: contain;',
        '  mask-repeat: no-repeat;',
        '  mask-position: center;',
        '  mask-size: contain;',
        `  -webkit-mask-image: ${OVERVIEW_ICON.thinking};`,
        `  mask-image: ${OVERVIEW_ICON.thinking};`,
        '}',
        '[data-turn-process]:not([data-turn-process-tool-calls="0"])::before {',
        `  -webkit-mask-image: ${OVERVIEW_ICON.command};`,
        `  mask-image: ${OVERVIEW_ICON.command};`,
        '}',
        '[data-turn-process]:not([data-turn-process-subagents="0"])::before {',
        `  -webkit-mask-image: ${OVERVIEW_ICON.agents};`,
        `  mask-image: ${OVERVIEW_ICON.agents};`,
        '}',
      ].join('\n')
    }

    function installFoldStyles() {
      if (typeof document === 'undefined') return () => {}
      const style = document.createElement('style')
      style.setAttribute('data-dsh-plugin', 'codex-paste-fold')
      style.textContent = foldCss()
      document.head.appendChild(style)
      return () => { style.remove() }
    }

    /* ------------------------------------------------------------------ *
     * Codex-like work-step presentation
     * ------------------------------------------------------------------ */

    /**
     * Use DSH's own Standard work-details view as the plugin's default. In
     * that mode an active Turn's reasoning, searches, commands and tool rows
     * are grouped behind ONE live TextShimmer header; the group starts closed
     * and its native button expands the complete process record. Settled
     * Turns fold behind the native worked-for summary. This writes the
     * public ui-chat preference only when the user has never explicitly set
     * transcriptView (raw user layer has no such field); an explicit choice in
     * Settings, including Detailed or Verbose, is always respected.
     */
    function installDefaultProcessView(ctx) {
      const forms = ctx.configForms ?? (typeof ctx.get === 'function' ? ctx.get('configForms') : undefined)
      if (forms === undefined || typeof forms.get !== 'function') return () => {}
      const form = forms.get(CHAT_SETTINGS_NAMESPACE)
      let decided = false
      const applyDefault = () => {
        if (decided) return
        const snapshot = form.getSnapshot()
        if (snapshot.status === 'loading') return
        decided = true
        if (snapshot.status !== 'ready' || snapshot.writable === false) return
        const rawUser = snapshot.user
        const explicit = rawUser !== null && typeof rawUser === 'object' && !Array.isArray(rawUser)
          && Object.prototype.hasOwnProperty.call(rawUser, TRANSCRIPT_VIEW_FIELD)
        if (explicit) return
        const current = snapshot.value?.[TRANSCRIPT_VIEW_FIELD]
        // Compact is already grouped and Standard is our target; only replace
        // the Web default Detailed (or legacy/verbose values) when unset.
        if (current === PROCESS_VIEW_DEFAULT || current === 'compact') return
        try {
          const pending = form.set(TRANSCRIPT_VIEW_FIELD, PROCESS_VIEW_DEFAULT)
          if (pending !== undefined && pending !== null && typeof pending.catch === 'function') {
            pending.catch((error) => {
              console.warn('[codex-paste-fold] could not save the default Standard work-details view', error)
            })
          }
        } catch (error) {
          console.warn('[codex-paste-fold] could not apply the default Standard work-details view', error)
        }
      }
      applyDefault()
      if (decided) return () => {}
      const unsubscribe = form.subscribe(applyDefault)
      return typeof unsubscribe === 'function' ? unsubscribe : () => {}
    }

    /* ------------------------------------------------------------------ *
     * Paste hint dock (conversation.input.dock)
     * ------------------------------------------------------------------ */

    function PasteHintDock({ t }) {
      const [hint, setHint] = React.useState(null)
      const timerRef = React.useRef(null)
      React.useEffect(() => {
        const off = subscribeHint((next) => {
          setHint(next)
          if (timerRef.current !== null) clearTimeout(timerRef.current)
          timerRef.current = setTimeout(() => {
            timerRef.current = null
            setHint(null)
          }, HINT_MS)
        })
        return () => {
          off()
          if (timerRef.current !== null) clearTimeout(timerRef.current)
        }
      }, [])
      if (hint === null) return null
      return h('div', {
        'data-dsh-cp-hint': '',
        role: 'status',
        'aria-live': 'polite',
        style: {
          boxSizing: 'border-box',
          width: 'calc(100% - var(--dsh-composer-side-clearance, 0px) - var(--dsh-composer-side-clearance, 0px) - var(--dsh-composer-dock-inset, 0px) - var(--dsh-composer-dock-inset, 0px))',
          maxWidth: 'calc(var(--dsh-composer-card-max-width, 100%) - var(--dsh-composer-dock-inset, 0px) - var(--dsh-composer-dock-inset, 0px))',
          margin: '0 auto',
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px',
          padding: '5px 10px',
          borderRadius: 'var(--dsw-radius-md)',
          background: 'var(--dsw-alias-interactive-bg-hover)',
          color: 'var(--dsw-alias-label-secondary)',
          fontSize: '12px',
          lineHeight: '18px',
        },
      },
      h('span', {
        'aria-hidden': true,
        style: {
          width: '6px',
          height: '6px',
          borderRadius: '50%',
          background: 'var(--dsw-alias-brand-primary)',
          flex: 'none',
        },
      }),
      h('span', { style: { color: 'var(--dsw-alias-label-primary)', fontWeight: 500 } },
        t('hint.saved', { name: hint.name })),
      h('span', { 'aria-hidden': true }, '·'),
      h('span', null, t('hint.shift')))
    }

    /* ------------------------------------------------------------------ *
     * Fold toggle (conversation.chat.user-actions)
     * ------------------------------------------------------------------ */

    /**
     * Find the user bubble owned by this action row. The Chat node wrapper
     * (`data-chat-flow-kind`) scopes the lookup so an image-only message, which
     * renders no bubble, never borrows a neighboring message's bubble.
     */
    function findOwnBubble(host) {
      const scope = host.closest('[data-chat-flow-kind]')
      if (scope !== null) return scope.querySelector('[data-message-bubble]')
      let node = host.parentElement
      for (let depth = 0; node !== null && depth < 8; depth += 1, node = node.parentElement) {
        const bubbles = node.querySelectorAll('[data-message-bubble]')
        if (bubbles.length === 1) return bubbles[0]
        if (bubbles.length > 1) return null
      }
      return null
    }

    function FoldToggle({ messageId, t }) {
      const hostRef = React.useRef(null)
      const bubbleRef = React.useRef(null)
      const [foldable, setFoldable] = React.useState(false)
      const [expanded, setExpanded] = React.useState(false)

      React.useLayoutEffect(() => {
        setExpanded(false)
        setFoldable(false)
        const host = hostRef.current
        if (host === null) return
        const bubble = findOwnBubble(host)
        if (bubble === null) return
        bubbleRef.current = bubble

        const measure = () => {
          const styles = window.getComputedStyle(bubble)
          const fontSize = Number.parseFloat(styles.fontSize) || 14
          const lineHeight = Number.parseFloat(styles.lineHeight) || fontSize * 1.571
          const padding = (Number.parseFloat(styles.paddingTop) || 0) + (Number.parseFloat(styles.paddingBottom) || 0)
          const limit = lineHeight * FOLD_LINES + padding + 1
          const next = bubble.scrollHeight > limit
          setFoldable((current) => (current === next ? current : next))
        }
        measure()
        let observer = null
        if (typeof ResizeObserver === 'function') {
          observer = new ResizeObserver(measure)
          observer.observe(bubble)
        }
        window.addEventListener('resize', measure)
        return () => {
          if (observer !== null) observer.disconnect()
          window.removeEventListener('resize', measure)
          delete bubble.dataset.dshPromptFold
          bubbleRef.current = null
        }
      }, [messageId])

      React.useLayoutEffect(() => {
        const bubble = bubbleRef.current
        if (bubble === null) return
        if (!foldable) {
          delete bubble.dataset.dshPromptFold
          return
        }
        bubble.dataset.dshPromptFold = expanded ? 'expanded' : 'collapsed'
      }, [foldable, expanded])

      if (!foldable) {
        return h('span', { ref: hostRef, hidden: true })
      }
      const label = t(expanded ? 'fold.showLess' : 'fold.showMore')
      return h('span', { ref: hostRef, 'data-dsh-prompt-fold': expanded ? 'expanded' : 'collapsed' },
        h(IconAction, {
          icon: expanded ? 'expanded' : 'collapsed',
          label,
          tooltip: t(expanded ? 'fold.title.expanded' : 'fold.title.collapsed'),
          extraProps: {
            'data-dsh-prompt-fold-toggle': '',
            'aria-expanded': expanded ? 'true' : 'false',
          },
          onClick: () => { setExpanded((value) => !value) },
        }))
    }

    /* ------------------------------------------------------------------ *
     * Withdraw a user message (conversation.chat.user-actions)
     * ------------------------------------------------------------------ */

    function delay(ms) {
      return new Promise((resolve) => setTimeout(resolve, ms))
    }

    function withdrawErrorMessage(t, code) {
      switch (code) {
        case 'session-not-found':
        case 'message-not-found':
          return t('withdraw.error.notFound')
        case 'not-user-message':
          return t('withdraw.error.notUser')
        case 'unsupported-session-origin':
          return t('withdraw.error.unsupportedOrigin')
        case 'empty-prompt':
          return t('withdraw.error.noText')
        case 'no-prefix':
          return t('withdraw.error.noPrefix')
        case 'service-unavailable':
          return t('withdraw.error.unavailable')
        case 'archive-failed':
          return t('withdraw.error.archiveFailed')
        case 'rollback-failed':
          return t('withdraw.error.rollbackFailed')
        default:
          return t('withdraw.error.failed')
      }
    }

    /**
     * Ask the Host to create a DSH `rewind` child from the prefix before the
     * chosen user message, then open that child and seed its composer with the
     * restored text. The Host archives the source; history is never rewritten
     * in place.
     */
    async function requestWithdraw(ctx, sessionId, messageId) {
      if (typeof ctx === 'undefined' || ctx === null) throw new Error('withdraw unavailable')
      const t = ctx.locale.bind(NS)
      let response
      const controller = typeof AbortController === 'function' ? new AbortController() : null
      const timeout = controller === null ? null : setTimeout(() => controller.abort(), 20000)
      try {
        response = await fetch(WITHDRAW_ENDPOINT, {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ sessionId, messageId }),
          ...(controller === null ? {} : { signal: controller.signal }),
        })
      } catch (error) {
        throw new Error(t('withdraw.error.network'))
      } finally {
        if (timeout !== null) clearTimeout(timeout)
      }
      let data = null
      try { data = await response.json() } catch (error) { data = null }
      if (!response.ok || data === null || data.ok !== true || typeof data.sessionId !== 'string'
        || typeof data.prompt !== 'string' || data.archived !== true) {
        throw new Error(withdrawErrorMessage(t, data?.error?.code))
      }
      const childId = data.sessionId
      const prompt = data.prompt
      if (data.workspaceAttached === false) {
        console.warn(`[codex-paste-fold] rewind child ${childId} was created without a Workspace attachment`)
      }
      const getService = (name) => (typeof ctx.get === 'function' ? ctx.get(name) : ctx[name])
      const sessions = getService('sessions')
      const workspace = getService('uiWorkspace')
      const conversation = getService('conversation')
      if (sessions === undefined || workspace === undefined || conversation?.input === undefined) {
        console.error('[codex-paste-fold] cannot open the rewind child: required Client services are unavailable')
        throw new Error(t('withdraw.error.failed'))
      }

      let opened = false
      let openError = null
      for (let attempt = 0; attempt < 10 && !opened; attempt += 1) {
        try { await sessions.refresh() } catch (error) { openError = error }
        try {
          workspace.openSession(childId)
          opened = true
        } catch (error) {
          openError = error
          await delay(120)
        }
      }
      if (!opened) {
        console.error(`[codex-paste-fold] could not open rewind child ${childId}`, openError)
        let restored = false
        try {
          await workspace.unarchiveSession(sessionId)
          restored = true
        } catch (restoreError) {
          console.error('[codex-paste-fold] could not restore the archived source conversation', restoreError)
        }
        const failure = new Error(t(restored ? 'withdraw.error.openFailed' : 'withdraw.error.rollbackFailed'))
        failure.withdrawHandled = true
        throw failure
      }

      let draftResult = 'unavailable'
      let draftFailure = null
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const binding = sessions.binding(childId)
        if (binding !== undefined && typeof conversation.input.requestDraftInitialization === 'function') {
          try {
            draftResult = conversation.input.requestDraftInitialization(binding, {
              prompt,
              whenDraftExists: 'replace',
            })
          } catch (error) {
            draftFailure = error
            draftResult = 'threw'
            break
          }
          if (draftResult === 'applied' || draftResult === 'blocked') break
        }
        await delay(60)
      }
      if (draftResult !== 'applied') {
        console.error(`[codex-paste-fold] rewind child ${childId} opened, but its composer draft was ${draftResult}`, draftFailure ?? '')
      }
    }

    function createWithdrawAction(ctx) {
      return function WithdrawAction({ messageId, sessionId, t }) {
        const hostRef = React.useRef(null)
        const dialogRef = React.useRef(null)
        const titleId = React.useId()
        const bodyId = `${titleId}-body`
        const [eligible, setEligible] = React.useState(false)
        const [open, setOpen] = React.useState(false)
        const [busy, setBusy] = React.useState(false)
        const [error, setError] = React.useState(null)
        const busyRef = React.useRef(false)

        React.useLayoutEffect(() => {
          busyRef.current = false
          setOpen(false)
          setBusy(false)
          setError(null)
          const host = hostRef.current
          if (host === null) {
            setEligible(false)
            return
          }
          const scope = host.closest('[data-chat-flow-kind]')
          if (scope === null) {
            setEligible(false)
            return
          }
          const bubble = findOwnBubble(host)
          const hasText = bubble !== null && (bubble.textContent ?? '').trim() !== ''
          // Any durable user bubble with text can be withdrawn. Files/images are
          // not returned by this DSH version's plain-text draft API; the
          // confirmation states that only text is restored.
          setEligible(hasText)
        }, [messageId])

        React.useLayoutEffect(() => {
          const dialog = dialogRef.current
          if (!open || dialog === null) return undefined
          try {
            if (typeof dialog.showModal === 'function') {
              if (!dialog.open) dialog.showModal()
            } else {
              dialog.setAttribute('open', '')
            }
          } catch (failure) {
            console.error('[codex-paste-fold] could not open the withdraw confirmation', failure)
            dialog.setAttribute('open', '')
          }
          return () => {
            try {
              if (typeof dialog.close === 'function') {
                if (dialog.open) dialog.close()
              } else {
                dialog.removeAttribute('open')
              }
            } catch (failure) {
              console.error('[codex-paste-fold] could not close the withdraw confirmation', failure)
            }
          }
        }, [open])

        const close = () => { if (!busyRef.current) setOpen(false) }
        const confirm = async () => {
          if (busyRef.current) return
          busyRef.current = true
          setBusy(true)
          setError(null)
          try {
            await requestWithdraw(ctx, sessionId, messageId)
            busyRef.current = false
            setBusy(false)
            setOpen(false)
          } catch (failure) {
            busyRef.current = false
            setBusy(false)
            setError(failure instanceof Error && failure.message !== '' ? failure.message : t('withdraw.error.generic'))
          }
        }

        if (!eligible) return h('span', { ref: hostRef, hidden: true })

        const dialog = open ? h('dialog', {
          ref: dialogRef,
          'data-dsh-withdraw-dialog': '',
          'aria-busy': busy ? 'true' : undefined,
          'aria-labelledby': titleId,
          'aria-describedby': bodyId,
          onCancel: (event) => { event.preventDefault(); close() },
          onClose: () => { if (!busyRef.current) setOpen(false) },
          onClick: (event) => { if (event.target === event.currentTarget) close() },
          style: {
            padding: '0',
            border: 'none',
            background: 'transparent',
            color: 'var(--dsw-alias-label-primary)',
            width: 'min(420px, calc(100vw - 32px))',
            maxWidth: 'calc(100vw - 32px)',
            margin: 'auto',
            boxSizing: 'border-box',
            overflow: 'visible',
          },
        },
        h('div', {
          style: {
            boxSizing: 'border-box',
            width: '100%',
            padding: '20px',
            borderRadius: 'var(--dsw-radius-lg)',
            border: '1px solid var(--dsw-alias-border-l1)',
            background: 'var(--dsw-alias-bg-layer-2)',
            boxShadow: 'var(--dsw-elevation-panel)',
          },
        },
        h('h2', { id: titleId, style: { margin: '0 0 8px', fontSize: '16px', lineHeight: '24px', fontWeight: 600, color: 'var(--dsw-alias-label-primary)' } },
          t('withdraw.title')),
        h('p', { id: bodyId, style: { margin: '0 0 8px', fontSize: '14px', lineHeight: '22px', color: 'var(--dsw-alias-label-secondary)' } },
          t('withdraw.body')),
        h('p', { style: { margin: '0', fontSize: '12px', lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)', opacity: 0.85 } },
          t('withdraw.note')),
        error !== null ? h('p', { role: 'alert', style: { margin: '10px 0 0', fontSize: '13px', lineHeight: '20px', color: 'var(--dsw-alias-state-error-primary)' } }, error) : null,
        h('span', {
          role: 'status',
          'aria-live': 'polite',
          style: { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' },
        }, busy ? t('withdraw.working') : ''),
        h('div', { style: { display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: '8px', marginTop: '16px' } },
          h('button', {
            type: 'button',
            'data-dsh-withdraw-cancel': '',
            disabled: busy,
            onClick: close,
            style: {
              minHeight: '32px', padding: '0 14px', borderRadius: 'var(--dsw-radius-sm)',
              border: '1px solid var(--dsw-alias-border-l1)', background: 'transparent',
              color: 'var(--dsw-alias-label-primary)', font: 'inherit', fontWeight: 500,
              cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1,
            },
          }, t('withdraw.cancel')),
          h('button', {
            type: 'button',
            'data-dsh-withdraw-confirm': '',
            disabled: busy,
            onClick: confirm,
            style: {
              minHeight: '32px', padding: '0 14px', borderRadius: 'var(--dsw-radius-sm)',
              border: '1px solid var(--dsw-alias-state-error-primary)', background: 'transparent',
              color: 'var(--dsw-alias-state-error-primary)', font: 'inherit', fontWeight: 500,
              cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1,
            },
          }, busy ? t('withdraw.working') : t('withdraw.confirm'))))) : null

        return h(React.Fragment, null,
          h('span', { ref: hostRef, 'data-dsh-withdraw': '' },
            h(IconAction, {
              icon: 'withdraw',
              label: t('withdraw.action'),
              tooltip: t('withdraw.title'),
              extraProps: { 'data-dsh-withdraw-button': '' },
              onClick: () => { setError(null); setOpen(true) },
            })),
          dialog)
      }
    }

    /* ------------------------------------------------------------------ *
     * Client entry
     * ------------------------------------------------------------------ */

    return {
      inject: ['slots', 'locale', 'configForms'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'codex-paste-fold: dictionaries')
        ctx.effect(() => installFoldStyles(), 'codex-paste-fold: styles')
        ctx.effect(() => installPasteBridge(), 'codex-paste-fold: paste bridge')
        ctx.effect(() => installDefaultProcessView(ctx), 'codex-paste-fold: default work-details view')
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock',
          id: 'codex-paste-fold-hint',
          order: 90,
          locale: NS,
        }, PasteHintDock))
        ctx.slots.inject('conversation.chat.user-actions', () => ctx.slots.register({
          name: 'conversation.chat.user-actions',
          id: 'codex-paste-fold',
          order: 10,
          locale: NS,
        }, FoldToggle))
        ctx.slots.inject('conversation.chat.user-actions', () => ctx.slots.register({
          name: 'conversation.chat.user-actions',
          id: 'codex-message-withdraw',
          order: 20,
          locale: NS,
        }, createWithdrawAction(ctx)))
      },
    }
    })(require)
    const sessionTasks = (function(require) {

    const React = require('react')
    const h = React.createElement
    const NS = 'sessionTasks'
    const ENDPOINT = '/api/session-tasks/sideagents'
    const REFRESH_MS = 2500

    const zh = {
      'title': 'Sideagent',
      'status.running': '运行中',
      'status.idle': '空闲',
      'details.origin': '由当前会话通过 task_create 开启的顶层会话',
      'details.from': 'From:',
      'details.open': '点击打开会话',
    }
    const en = {
      'title': 'Sideagent',
      'status.running': 'Running',
      'status.idle': 'Idle',
      'details.origin': 'Top-level session opened by this session via task_create',
      'details.from': 'From:',
      'details.open': 'Click to open the session',
    }

    /**
     * Build the Session panel's Sideagent rows from the creator -> child edges
     * served by the Host. Only direct/descendant children of the current
     * Session are shown; archived children are omitted, matching the sidebar.
     */
    function buildSideagentItems(edges, list, rootSessionId, t, openSession) {
      if (!Array.isArray(edges) || edges.length === 0) return []
      const byOwner = new Map()
      for (const edge of edges) {
        if (edge === null || typeof edge !== 'object') continue
        if (typeof edge.ownerSessionId !== 'string' || typeof edge.childSessionId !== 'string') continue
        if (!byOwner.has(edge.ownerSessionId)) byOwner.set(edge.ownerSessionId, [])
        byOwner.get(edge.ownerSessionId).push(edge)
      }
      for (const children of byOwner.values()) {
        children.sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0))
      }

      const summaries = list?.byId ?? {}
      const titleOf = (id) => summaries[id]?.title || summaries[id]?.displayTitle || 'Sideagent'
      const out = []
      const visited = new Set([rootSessionId])

      const visit = (ownerSessionId, ancestors) => {
        for (const edge of byOwner.get(ownerSessionId) ?? []) {
          const child = edge.childSessionId
          if (visited.has(child) || edge.archived === true) continue
          visited.add(child)
          const summary = summaries[child]
          const text = summary?.title || summary?.displayTitle || edge.title || child
          const running = summary?.running === true
          const description = [t('details.origin')]
          if (ancestors.length > 0) description.push(`${t('details.from')} ${ancestors.join(' / ')}`)
          description.push(t('details.open'))
          out.push({
            id: child,
            status: running ? 'running' : 'inactive',
            text,
            time: running ? null : (summary?.updatedAt ?? edge.createdAt ?? null),
            action: { kind: 'goto', onClick: () => openSession(child) },
            details: {
              title: text,
              statusText: running ? t('status.running') : t('status.idle'),
              description,
            },
          })
          visit(child, [...ancestors, titleOf(child)])
        }
      }

      visit(rootSessionId, [])
      return out
    }

    function sideagentSignature(items) {
      // The onClick closures are intentionally excluded: the identity is the
      // child session id, which is already part of the serialized fields.
      return JSON.stringify(items.map(({ action, ...rest }) => rest))
    }

    function createSideagentActivity(ctx, t) {
      return {
        id: 'sideagents',
        title: () => t('title'),
        // Built-in subagents use 200; keep this separate section next to it.
        order: 210,
        observe(sessionId) {
          let edges = null
          let items = []
          let signature = ''
          let fetching = false
          let refreshQueued = false
          let warned = false
          let timer = null
          let unsubscribeList = null
          const listeners = new Set()

          function recalc() {
            let next
            try {
              next = buildSideagentItems(edges ?? [], ctx.sessions.list.getSnapshot(), sessionId, t,
                (childSessionId) => ctx.uiWorkspace.openSession(childSessionId))
            } catch (error) {
              console.warn('[session-tasks] sideagent activity build failed:', error)
              return
            }
            const nextSignature = sideagentSignature(next)
            if (nextSignature === signature) return
            signature = nextSignature
            items = next
            for (const listener of [...listeners]) listener()
          }

          async function load() {
            if (fetching) { refreshQueued = true; return }
            fetching = true
            try {
              const response = await fetch(ENDPOINT, {
                method: 'GET',
                credentials: 'same-origin',
                cache: 'no-store',
                headers: { Accept: 'application/json' },
              })
              if (!response.ok) throw new Error(`HTTP ${response.status}`)
              const data = await response.json()
              if (data === null || data.ok !== true || !Array.isArray(data.edges)) {
                throw new Error('malformed sideagent feed')
              }
              const nextRaw = JSON.stringify(data.edges)
              if (nextRaw !== JSON.stringify(edges)) {
                edges = data.edges
                recalc()
              }
            } catch (error) {
              if (!warned) {
                warned = true
                console.warn('[session-tasks] sideagent activity feed unavailable:', error)
              }
            } finally {
              fetching = false
              if (refreshQueued) { refreshQueued = false; void load() }
            }
          }

          return {
            getSnapshot: () => items,
            subscribe(listener) {
              listeners.add(listener)
              if (listeners.size === 1) {
                unsubscribeList = ctx.sessions.list.subscribe(() => recalc())
                void load()
                timer = setInterval(() => { void load() }, REFRESH_MS)
              }
              return () => {
                listeners.delete(listener)
                if (listeners.size === 0) {
                  if (timer !== null) { clearInterval(timer); timer = null }
                  if (unsubscribeList !== null) { unsubscribeList(); unsubscribeList = null }
                }
              }
            },
          }
        },
      }
    }

    /** Activity-island glyph for the Sideagent section. */
    function SideagentActivityIcon() {
      return h('svg', {
        width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
      h('rect', { x: 1.8, y: 2.4, width: 12.4, height: 11.2, rx: 2.2 }),
      h('path', { d: 'M4.2 5.3h7.6M4.2 8h5.2M4.2 10.7h3.5' }))
    }

    return {
      inject: ['slots', 'locale', 'sessions', 'uiWorkspace'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'session-tasks: sideagent dictionaries')
        const t = ctx.locale.bind(NS)

        ctx.inject(['sessionPanelActivities'], (scope) => {
          scope.effect(() => scope.sessionPanelActivities.register(
            createSideagentActivity(ctx, t),
          ), 'session-tasks: sideagent activity')
        })

        ctx.slots.inject('conversation.session.panel.activity.icon', () => ctx.slots.register({
          name: 'conversation.session.panel.activity.icon',
          key: 'sideagents',
        }, SideagentActivityIcon))
      },
    }
    })(require)
    const inject = [...new Set([
      ...(codexPasteFold.inject ?? []),
      ...(sessionTasks.inject ?? []),
    ])]
    return {
      inject,
      apply(ctx) {
        codexPasteFold.apply(ctx)
        sessionTasks.apply(ctx)
      },
    }
  },
})
