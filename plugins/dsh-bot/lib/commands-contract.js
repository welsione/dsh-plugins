/**
 * `/bot` registration matching `@deepseek-ai/dsh-commands` 0.4.0-rc.2.
 *
 * The registry requires `handler(invocation)`, reads `invocation.rawInput`,
 * and rejects any return value that is not a `CommandResult`
 * (`{ kind: 'success', text? }` or `{ kind: 'error', text }`).
 *
 * @module dsh-bot/commands-contract
 */

/**
 * @param {unknown} result
 * @returns {{ kind: 'success', text?: string }}
 */
export function successResult(result) {
  if (result === undefined || result === null) return { kind: 'success' }
  if (typeof result === 'string') return { kind: 'success', text: result }
  if (typeof result.text === 'string' && result.text !== '') return { kind: 'success', text: result.text }
  if (result.pendingConfirmation) {
    const pending = result.pendingConfirmation
    return { kind: 'success', text: 'CONFIRM ' + pending.id + ': ' + (pending.action?.text ?? pending.text ?? 'confirm') }
  }
  return { kind: 'success', text: JSON.stringify(result) }
}

/**
 * @param {import('./runtime.js').createBotRuntime extends Function ? any : any} runtime
 */
export function createBotCommand(runtime) {
  return {
    name: 'bot',
    description: 'Text switchboard for dsh-bot: chat, switch, dispatch, confirm',
    input: { hint: 'help | list | switch <bot> | chat text' },
    /**
     * @param {{ rawInput?: string }} invocation
     */
    async handler(invocation) {
      const raw = typeof invocation?.rawInput === 'string' ? invocation.rawInput : ''
      const trimmed = raw.trim()
      const payload = trimmed === '' ? '/bot help' : (trimmed.startsWith('/bot') ? trimmed : '/bot ' + trimmed)
      try {
        const result = await runtime.handleUserText(payload, { source: 'command' })
        return successResult(result)
      } catch (error) {
        return { kind: 'error', text: error instanceof Error ? error.message : String(error) }
      }
    },
  }
}
