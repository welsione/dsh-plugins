/**
 * Browser half of dsh-subagent-commands.
 *
 * DSH 0.3/0.4's slash-command menu only renders a localized title and icon for
 * its built-in host commands (those matched by definitionId in
 * `dsh-client-ui-commands`). A host command contributed by a third-party
 * plugin gets only its raw name and description. This module adds the missing
 * menu face for `/codex` and `/antigravity` by decorating the candidate rows
 * that `ctx.commandUi.candidates()` returns. It preserves the host command,
 * its argument claim and its lifecycle untouched.
 *
 * The decoration is defensive: if a future DSH renders custom command faces
 * itself (rows already carry a label), the row is left as is; if the service
 * method is missing, the plugin quietly keeps the plain menu rows.
 */
window.__ModuleLoader__.load({
  id: 'dsh-subagent-commands',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'subagent-commands'
    const LOCALES = {
      zh: {
        'codex.label': 'Codex 子代理',
        'codex.description': '显式把任务交给 Codex 子代理执行',
        'antigravity.label': 'Antigravity 子代理',
        'antigravity.description': '显式把任务交给 Antigravity 子代理执行',
      },
      en: {
        'codex.label': 'Codex subagent',
        'codex.description': 'Explicitly start the Codex subagent with a task',
        'antigravity.label': 'Antigravity subagent',
        'antigravity.description': 'Explicitly start the Antigravity subagent with a task',
      },
    }

    /** Line icon for /codex: a small spark. */
    function CodexIcon(props) {
      const size = props?.size ?? 14
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('path', { d: 'M12 3.5v4M12 16.5v4M3.5 12h4M16.5 12h4' }),
        h('path', { d: 'm6 6 2.7 2.7M15.3 15.3 18 18M18 6l-2.7 2.7M8.7 15.3 6 18' }),
      )
    }

    /** Line icon for /antigravity: a ringed planet. */
    function AntigravityIcon(props) {
      const size = props?.size ?? 14
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('circle', { cx: 12, cy: 12, r: 3.4 }),
        h('ellipse', { cx: 12, cy: 12, rx: 9, ry: 3.8, transform: 'rotate(-25 12 12)' }),
      )
    }

    const FACES = new Map([
      ['codex', { label: 'codex.label', description: 'codex.description', icon: CodexIcon }],
      ['antigravity', { label: 'antigravity.label', description: 'antigravity.description', icon: AntigravityIcon }],
    ])

    /** Add localized label, description and icon to matching rows only. */
    function decorateRows(rows, t) {
      if (!Array.isArray(rows)) return rows
      let changed = false
      const decorated = rows.map(row => {
        const face = row && FACES.get(row.name)
        if (face === undefined || row.label !== undefined) return row
        changed = true
        return {
          ...row,
          label: t(face.label),
          description: t(face.description),
          icon: face.icon,
        }
      })
      return changed ? decorated : rows
    }

    return {
      inject: ['commandUi', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, LOCALES), 'subagent-commands: dictionaries')
        const t = ctx.locale.bind(NS)
        const commandUi = ctx.commandUi
        if (commandUi === undefined || typeof commandUi.candidates !== 'function') return

        const original = commandUi.candidates
        if (original.__subagentCommandsFace === true) return

        // Keep the original behavior (catalog lookup, localized built-ins,
        // search ranking, section headings); only enrich our own host rows.
        const wrapped = async function (session, request) {
          const rows = await original.call(this, session, request)
          return decorateRows(rows, t)
        }
        wrapped.__subagentCommandsFace = true
        commandUi.candidates = wrapped

        ctx.effect(() => () => {
          if (commandUi.candidates === wrapped) commandUi.candidates = original
        }, 'subagent-commands: candidate faces')
      },
    }
  },
})
