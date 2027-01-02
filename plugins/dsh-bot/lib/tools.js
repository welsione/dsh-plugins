/**
 * DSH model tools for first-class text use of dsh-bot.
 *
 * @module dsh-bot/tools
 */

import { defineTool } from '@deepseek-ai/dsh-tools'

const jsonOutput = {
  schema: { type: 'json' },
  render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
}

/**
 * @param {Awaited<ReturnType<import('./host.js').createBotHost>>['runtime']} runtime
 */
export function createBotTools(runtime) {
  return [
    defineTool({
      name: 'bot_status',
      description: 'Show the dsh-bot switchboard status: active bot, registered bots, pending safety confirmations, and delegated tasks.',
      parameters: {},
      output: jsonOutput,
      async execute() {
        return runtime.status()
      },
    }),
    defineTool({
      name: 'bot_list',
      description: 'List the root Bot and all workspace Bots.',
      parameters: {},
      output: jsonOutput,
      async execute() {
        return { bots: runtime.registry.list() }
      },
    }),
    defineTool({
      name: 'bot_chat',
      description: 'Send a text message to the active Bot, or to a named Bot. Supports switch phrases and /bot text commands.',
      parameters: {
        text: { type: 'string', required: true, description: 'User text or /bot command' },
        bot: { type: 'string', description: 'Optional bot id, name, or alias to address' },
      },
      output: jsonOutput,
      async execute(args) {
        if (typeof args.bot === 'string' && args.bot.trim() !== '') {
          await runtime.executeCommand({ kind: 'switch', target: args.bot.trim() })
        }
        return runtime.handleUserText(args.text, { source: 'tool' })
      },
    }),
    defineTool({
      name: 'bot_switch',
      description: 'Switch the active Bot by id, name, or alias.',
      parameters: {
        target: { type: 'string', required: true, description: 'Bot id, name, or alias' },
      },
      output: jsonOutput,
      async execute(args) {
        return runtime.executeCommand({ kind: 'switch', target: args.target })
      },
    }),
    defineTool({
      name: 'bot_return_root',
      description: 'Return switchboard focus to the root Bot.',
      parameters: {},
      output: jsonOutput,
      async execute() {
        return runtime.executeCommand({ kind: 'return_root' })
      },
    }),
    defineTool({
      name: 'dispatch_to_bot',
      description: 'Asynchronously dispatch a task to a workspace Bot without blocking the active conversation.',
      parameters: {
        bot: { type: 'string', required: true, description: 'Target workspace bot id, name, or alias' },
        task: { type: 'string', required: true, description: 'Self-contained task text' },
      },
      output: jsonOutput,
      async execute(args) {
        return runtime.executeCommand({ kind: 'dispatch', bot: args.bot, task: args.task })
      },
    }),
    defineTool({
      name: 'check_bot_task',
      description: 'Inspect the status of a delegated Bot task.',
      parameters: {
        taskId: { type: 'string', required: true, description: 'Task id returned by dispatch_to_bot' },
      },
      output: jsonOutput,
      async execute(args) {
        return runtime.executeCommand({ kind: 'check_task', taskId: args.taskId })
      },
    }),
    defineTool({
      name: 'stop_bot_task',
      description: 'Cancel a delegated Bot task.',
      parameters: {
        taskId: { type: 'string', required: true, description: 'Task id to cancel' },
      },
      output: jsonOutput,
      async execute(args) {
        return runtime.executeCommand({ kind: 'stop_task', taskId: args.taskId })
      },
    }),
    defineTool({
      name: 'bot_confirm',
      description: 'Approve or reject a pending safety confirmation.',
      parameters: {
        id: { type: 'string', description: 'Confirmation id; omit to use the latest pending confirmation' },
        decision: { type: 'string', required: true, enum: ['approve', 'reject'], description: 'approve or reject' },
      },
      output: jsonOutput,
      async execute(args) {
        return runtime.executeCommand({ kind: 'confirm', id: args.id, decision: args.decision })
      },
    }),
    defineTool({
      name: 'bot_create',
      description: 'Create a workspace Bot bound to an absolute workspace directory.',
      parameters: {
        id: { type: 'string', required: true, description: 'Stable bot id' },
        name: { type: 'string', required: true, description: 'Display name' },
        workspace: { type: 'string', required: true, description: 'Absolute workspace directory' },
        aliases: { type: 'string', description: 'Comma-separated aliases' },
      },
      output: jsonOutput,
      async execute(args) {
        const aliases = typeof args.aliases === 'string' && args.aliases.trim() !== ''
          ? args.aliases.split(',').map((item) => item.trim()).filter(Boolean)
          : []
        const bot = runtime.registry.create({
          id: args.id,
          name: args.name,
          workspace: args.workspace,
          aliases,
          tier: 'workspace',
        })
        return { bot }
      },
    }),
  ]
}

export const TOOL_NAMES = Object.freeze([
  'bot_status',
  'bot_list',
  'bot_chat',
  'bot_switch',
  'bot_return_root',
  'dispatch_to_bot',
  'check_bot_task',
  'stop_bot_task',
  'bot_confirm',
  'bot_create',
])
