import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { activateBoundSession, describeSessionGrouping, isUngroupedSession, owningGroupKey, UNGROUPED_KEY } from '../lib/session-binding.js'
import { cleanup, createMockDsh, makeRuntime, tempDir, waitFor } from './helpers.mjs'

test('DSH grouping key is workspace sessionIds membership, matching 未分组会话', () => {
  const workspaces = [{ id: 'ws-1', sessionIds: ['s-owned'] }]
  assert.equal(owningGroupKey(workspaces, 's-owned'), 'ws-1')
  assert.equal(owningGroupKey(workspaces, 's-orphan'), UNGROUPED_KEY)
  assert.equal(isUngroupedSession(workspaces, 's-orphan'), true)
})

test('root, workspace, restored, and delegated sessions attach to a workspace and never stay ungrouped', async () => {
  const dir = tempDir()
  const mock = createMockDsh()
  const { registry, runtime } = makeRuntime(dir, { ctx: mock.ctx })
  try {
    const alpha = join(dir, 'project-alpha')
    const beta = join(dir, 'project-beta')
    registry.create({ id: 'alpha', name: 'Alpha', workspace: alpha, aliases: ['a'] })
    registry.create({ id: 'beta', name: 'Beta', workspace: beta, aliases: ['b'] })

    const rootSession = await runtime.ensureBotSession(registry.getRoot())
    const alphaSession = await runtime.ensureBotSession(registry.get('alpha'))
    const betaSession = await runtime.ensureBotSession(registry.get('beta'))

    for (const item of [rootSession, alphaSession, betaSession]) {
      const grouping = describeSessionGrouping(mock.workspaceRegistry, item.sessionId)
      assert.equal(grouping.ungrouped, false, item.sessionId + ' must not be ungrouped')
      assert.equal(grouping.grouped, true)
      assert.equal(isUngroupedSession(mock.workspaceRegistry.list(), item.sessionId), false)
      const created = mock.created.find((entry) => entry.sessionId === item.sessionId)
      assert.equal(typeof created.meta.cwd, 'string')
      assert.equal(created.meta.cwd.length > 0, true)
    }

    assert.notEqual(rootSession.workspaceId, alphaSession.workspaceId)
    assert.notEqual(alphaSession.workspaceId, betaSession.workspaceId)
    assert.equal(mock.workspaceRegistry.resolveBySession(alphaSession.sessionId).id, alphaSession.workspaceId)

    const restored = await runtime.ensureBotSession(registry.get('alpha'))
    assert.equal(restored.sessionId, alphaSession.sessionId)
    assert.equal(describeSessionGrouping(mock.workspaceRegistry, restored.sessionId).ungrouped, false)

    await runtime.executeCommand({ kind: 'dispatch', bot: 'alpha', task: 'summarize the repo' })
    const task = await waitFor(() => runtime.delegation.list().find((item) => item.status === 'completed'))
    assert.equal(typeof task.sessionId, 'string')
    const taskGrouping = describeSessionGrouping(mock.workspaceRegistry, task.sessionId)
    assert.equal(taskGrouping.ungrouped, false, 'delegated task session must not be ungrouped')
    const taskCreated = mock.created.find((entry) => entry.sessionId === task.sessionId)
    assert.equal(taskCreated.meta.origin, 'subagent')
    assert.equal(taskCreated.meta.parentSession, alphaSession.sessionId)
    assert.equal(taskCreated.meta.cwd, alphaSession.cwd)
  } finally {
    await runtime.dispose()
    cleanup(dir)
  }
})

test('session creation is refused when workspaceRegistry is missing, so ungrouped sessions are never minted', async () => {
  const dir = tempDir()
  const mock = createMockDsh({ omitRegistry: true })
  try {
    await assert.rejects(
      () => activateBoundSession({
        ctx: mock.ctx,
        bot: { id: 'alpha', tier: 'workspace', workspace: join(dir, 'ws'), name: 'Alpha', sessionId: null },
      }),
      /workspaceRegistry/,
    )
    assert.equal(mock.created.length, 0)
  } finally {
    cleanup(dir)
  }
})

test('cwd-only sessions without attach would be ungrouped; binder always attaches', async () => {
  const mock = createMockDsh()
  const dir = tempDir()
  try {
    const workspacePath = join(dir, 'owned')
    const created = await mock.ctx.agents.create({ sessionId: 'orphan-1', meta: { cwd: workspacePath } })
    assert.equal(created.session.id, 'orphan-1')
    assert.equal(isUngroupedSession(mock.workspaceRegistry.list(), 'orphan-1'), true)

    const bound = await activateBoundSession({
      ctx: mock.ctx,
      bot: { id: 'owned', name: 'Owned', tier: 'workspace', workspace: workspacePath, sessionId: null },
    })
    assert.equal(isUngroupedSession(mock.workspaceRegistry.list(), bound.sessionId), false)
    assert.equal(describeSessionGrouping(mock.workspaceRegistry, bound.sessionId).grouped, true)
  } finally {
    cleanup(dir)
  }
})
