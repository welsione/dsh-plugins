import { createRouterStore } from '../../lib/router-store.js'
const [file, expectedRevision, action, value] = process.argv.slice(2)
const store = createRouterStore({ file })
try {
  if (action === 'trigger') {
    const key = value === 'system' ? 'systemPrompt' : 'reminder'
    store.updateSettings({ triggers: { [key]: false } }, { expectedRevision: Number(expectedRevision) })
  }
  console.log(JSON.stringify({ ok: true, revision: store.getRevision() }))
} catch (error) {
  console.log(JSON.stringify({ ok: false, code: error?.code || 'ERROR' }))
  process.exitCode = 1
}