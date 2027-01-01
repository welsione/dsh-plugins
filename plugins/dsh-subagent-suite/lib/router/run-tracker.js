/**
 * Bridge between DSH subagent lifecycle events, durable Router attempts, and
 * settlement usage notices. Runs are matched by childId/runId/senderSessionId,
 * never by a child name prefix.
 *
 * @module dsh-subagent-router/run-tracker
 */

/** @typedef {{ taskId: string, attemptId: string, agentId?: string, providerName?: string, bindingEpoch?: number, childName?: string }} AttemptRef */

/**
 * @param {{ store: any, ledger?: { add(record: any): boolean }, parseSettlementRecord: (session: any, event: any) => any, resolveAgentByProvider?: (providerName: string) => { id: string, bindingEpoch?: number } | undefined, onError?: (error: Error) => void }} options
 */
export function createRunTracker(options) {
  const { store, ledger, parseSettlementRecord } = options
  /** @type {Map<string, any>} */
  const pendingStarts = new Map()
  /** @type {Map<string, { session: any, event: any }>} */
  const pendingSettlements = new Map()
  /** @type {Map<string, AttemptRef>} */
  const attemptsByChild = new Map()
  /** @type {Map<string, AttemptRef>} */
  const attemptsByRun = new Map()
  /** @type {Map<string, { providerName?: string, agentId?: string, bindingEpoch?: number }>} */
  const nativeIdentities = new Map()
  const seenEnds = new Set()

  function warn(error) {
    try { options.onError?.(error instanceof Error ? error : new Error(String(error))) } catch { /* auxiliary */ }
  }

  function addNativeIdentity(childId, info) {
    const providerName = typeof info?.provider === 'string' ? info.provider : undefined
    const agent = providerName === undefined ? undefined : options.resolveAgentByProvider?.(providerName)
    if (providerName === undefined && agent === undefined) return
    nativeIdentities.set(childId, {
      ...(providerName === undefined ? {} : { providerName }),
      ...(agent === undefined ? {} : { agentId: agent.id, bindingEpoch: agent.bindingEpoch, agentDisplayName: agent.displayName }),
    })
    if (nativeIdentities.size > 500) {
      const first = nativeIdentities.keys().next().value
      if (first !== undefined) nativeIdentities.delete(first)
    }
  }

  function findAttemptFromStore(info) {
    try {
      const tasks = store.snapshotTasks()
      for (const task of tasks) {
        const attempt = task.attempts.find((candidate) =>
          (typeof info?.runId === 'string' && candidate.runId === info.runId)
          || (typeof info?.id === 'string' && (candidate.childId === info.id || candidate.childSessionId === info.id)))
        if (attempt !== undefined) return { taskId: task.id, attemptId: attempt.id, agentId: attempt.agentId, providerName: attempt.providerName, bindingEpoch: attempt.bindingEpoch, childName: attempt.childName }
      }
    } catch (error) { warn(error) }
    return undefined
  }

  function remember(ref, childId, runId) {
    if (typeof childId === 'string' && childId !== '') attemptsByChild.set(childId, ref)
    if (typeof runId === 'string' && runId !== '') attemptsByRun.set(runId, ref)
  }

  function bindStart(ref, info) {
    const childId = typeof info?.id === 'string' ? info.id : ref.childId
    const runId = typeof info?.runId === 'string' ? info.runId : undefined
    if (childId === undefined) return
    remember(ref, childId, runId)
    try {
      store.bindAttempt(ref.taskId, ref.attemptId, {
        childId,
        childSessionId: childId,
        ...(runId === undefined ? {} : { runId }),
        status: 'running',
      })
    } catch (error) { warn(error) }
  }

  function enrichRecord(record, meta) {
    if (record === undefined || meta === undefined) return record
    if (typeof meta.agentId === 'string') record.agentId = meta.agentId
    if (typeof meta.providerName === 'string') {
      record.providerName = meta.providerName
      record.provider = meta.providerName
    }
    if (typeof meta.agentDisplayName === 'string') record.agentDisplayName = meta.agentDisplayName
    if (typeof meta.bindingEpoch === 'number') record.bindingEpoch = meta.bindingEpoch
    if (typeof meta.taskId === 'string') record.taskId = meta.taskId
    if (typeof meta.title === 'string') {
      record.title = meta.title
      record.taskTitle = meta.title
    }
    if (typeof meta.taskType === 'string') record.taskType = meta.taskType
    if (typeof meta.taskTypeLabel === 'string') record.taskTypeLabel = meta.taskTypeLabel
    if (typeof meta.attemptId === 'string') record.attemptId = meta.attemptId
    if (typeof meta.attemptNumber === 'number') record.attemptNumber = meta.attemptNumber
    if (typeof meta.fallbackUsed === 'boolean') record.fallbackUsed = meta.fallbackUsed
    if (typeof meta.childId === 'string') record.childId = meta.childId
    if (typeof meta.runId === 'string') record.runId = meta.runId
    if (typeof meta.childName === 'string') record.name = meta.childName
    return record
  }

  function publishUsage(session, event, meta) {
    const record = parseSettlementRecord(session, event)
    if (record === undefined) return
    if (meta !== undefined) {
      enrichRecord(record, meta)
      if (typeof meta.taskId === 'string') record.source = 'router'
      else if (record.source === undefined) record.source = 'native'
      if (typeof meta.taskId === 'string' && typeof meta.attemptId === 'string') {
        try { store.attachAttemptUsage(meta.taskId, meta.attemptId, record) } catch (error) { warn(error) }
      }
    }
    if (ledger !== undefined) {
      try { ledger.add(record) } catch (error) { warn(error) }
    }
  }

  function settle(session, event) {
    let meta
    try { meta = store.observeSettlement(session, event) } catch (error) { warn(error) }
    if (meta !== undefined) {
      publishUsage(session, event, meta)
      notifyTerminal(meta)
      return
    }
    const sender = event?.data?.source?.senderSessionId
    const identity = typeof sender === 'string' ? nativeIdentities.get(sender) : undefined
    publishUsage(session, event, identity)
  }

  function consumePendingSettlement(childId) {
    const pending = pendingSettlements.get(childId)
    if (pending === undefined) return
    pendingSettlements.delete(childId)
    settle(pending.session, pending.event)
  }

  function notifyTerminal(meta) {
    if (typeof meta?.agentId !== 'string') return
    try {
      options.onTerminal?.({
        agentId: meta.agentId,
        providerName: meta.providerName,
        bindingEpoch: meta.bindingEpoch,
        status: meta.status === 'success' ? 'success' : meta.status === 'failed' ? 'failed' : meta.status,
      })
    } catch (error) { warn(error) }
  }

  function observeStart(info) {
    if (typeof info?.id !== 'string') return
    const ref = attemptsByChild.get(info.id)
    if (ref !== undefined) {
      bindStart(ref, info)
      return
    }
    const fromStore = findAttemptFromStore(info)
    if (fromStore !== undefined) {
      remember(fromStore, info.id, info.runId)
      bindStart(fromStore, info)
      return
    }
    pendingStarts.set(info.id, info)
    addNativeIdentity(info.id, info)
  }

  function observeEnd(info) {
    if (typeof info?.id !== 'string') return
    const runId = typeof info.runId === 'string' ? info.runId : undefined
    if (runId !== undefined && seenEnds.has(runId)) return
    if (runId !== undefined) seenEnds.add(runId)
    let ref = runId === undefined ? undefined : attemptsByRun.get(runId)
    if (ref === undefined) ref = attemptsByChild.get(info.id)
    if (ref === undefined) ref = findAttemptFromStore(info)
    if (ref !== undefined) {
      remember(ref, info.id, runId)
      try { store.bindAttempt(ref.taskId, ref.attemptId, { childId: info.id, childSessionId: info.id, ...(runId === undefined ? {} : { runId }) }) } catch (error) { warn(error) }
      const completed = info.stopReason === 'completed'
      try {
        store.finishAttempt(ref.taskId, ref.attemptId, completed ? 'success' : 'failed', completed ? undefined : '子代理未正常完成' + (typeof info.stopReason === 'string' ? '：' + info.stopReason : ''))
      } catch (error) { warn(error) }
      notifyTerminal({
        ...ref,
        status: completed ? 'success' : 'failed',
      })
    } else {
      addNativeIdentity(info.id, info)
      // A native run's settlement may arrive before its end event; flush it now.
      consumePendingSettlement(info.id)
    }
  }

  function observeSettlement(session, event) {
    if (event?.type !== 'user/message') return
    if (event.data?.source?.kind !== 'subagent-settled') return
    const sender = event.data.source.senderSessionId
    if (typeof sender !== 'string' || sender === '') return
    const ref = attemptsByChild.get(sender)
    if (ref !== undefined) { settle(session, event); return }
    const fromStore = findAttemptFromStore({ id: sender })
    if (fromStore !== undefined) { remember(fromStore, sender); settle(session, event); return }
    // A pending start for a Router-owned run can race ahead of
    // startActivation() returning; keep its settlement until the attempt is
    // registered. Otherwise this is a native/unassigned notice and is
    // recorded immediately (with a provider only when start identity exists).
    if (pendingStarts.has(sender)) {
      pendingSettlements.set(sender, { session, event })
      if (pendingSettlements.size > 500) {
        const first = pendingSettlements.keys().next().value
        if (first !== undefined) pendingSettlements.delete(first)
      }
      return
    }
    settle(session, event)
  }

  /**
   * Register a Router pre-created attempt after starting it. The caller must
   * have persisted childId already before invoking this method when a pending
   * settlement may exist.
   */
  function registerAttempt(input) {
    const ref = { taskId: input.taskId, attemptId: input.attemptId, ...(input.agentId === undefined ? {} : { agentId: input.agentId }), ...(input.providerName === undefined ? {} : { providerName: input.providerName }), ...(input.bindingEpoch === undefined ? {} : { bindingEpoch: input.bindingEpoch }), ...(input.childName === undefined ? {} : { childName: input.childName }) }
    if (typeof input.childId === 'string' && input.childId !== '') {
      ref.childId = input.childId
      remember(ref, input.childId, input.runId)
      try { store.bindAttempt(ref.taskId, ref.attemptId, { childId: input.childId, childSessionId: input.childId, status: 'running', ...(typeof input.runId === 'string' ? { runId: input.runId } : {}) }) } catch (error) { warn(error) }
      const start = pendingStarts.get(input.childId)
      if (start !== undefined) {
        pendingStarts.delete(input.childId)
        bindStart(ref, start)
        if (typeof start.runId === 'string') ref.runId = start.runId
      }
      consumePendingSettlement(input.childId)
    }
    return ref
  }

  return { observeStart, observeEnd, observeSettlement, registerAttempt }
}
