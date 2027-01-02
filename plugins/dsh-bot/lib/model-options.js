/**
 * Resolve the host default provider/model for newly created or resumed Bot agents.
 *
 * DSH agent-loop rejects a turn with `agent has no provider/model` unless
 * `AgentOptions.provider` and `AgentOptions.model` are set or the Session
 * already recorded a selection. Fresh Bot sessions have no selection, so
 * creation and cold resume must inherit `ctx.agentDefaultModel.currentSelection()`.
 *
 * @module dsh-bot/model-options
 */

import { serviceOf } from './cordis-services.js'

/**
 * @param {any} ctx
 * @returns {{ provider: string, model: string, reasoningEffort?: string } | undefined}
 */
export function resolveAgentOptions(ctx) {
  const defaults = serviceOf(ctx, 'agentDefaultModel')
  if (defaults === undefined || typeof defaults.currentSelection !== 'function') return undefined
  let selection
  try {
    selection = defaults.currentSelection()
  } catch {
    return undefined
  }
  if (selection === undefined || selection === null) return undefined
  const provider = typeof selection.provider === 'string' ? selection.provider.trim() : ''
  const model = typeof selection.model === 'string' ? selection.model.trim() : ''
  if (provider === '' || model === '') return undefined
  const options = { provider, model }
  if (typeof selection.reasoningEffort === 'string' && selection.reasoningEffort.trim() !== '') {
    options.reasoningEffort = selection.reasoningEffort
  }
  return options
}
