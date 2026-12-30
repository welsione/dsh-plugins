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
  /** @type {Map<string, any>} */
  const liveRuns = new Map()
  /** @type {Map<string, string>} */
  const liveByChild = new Map()
  /** @type {Map<string, { parentSessionId?: string, label?: string, name?: string }>} */
  const catalogByChild = new Map()
  const liveTtlMs = typeof options.liveTtlMs === 'number' ? options.liveTtlMs : 5 * 60 * 1000
  const maxLiveTerminal = typeof options.maxLiveTerminal === 'number' ? options.maxLiveTerminal : 20
  const liveLimit = typeof options.liveLimit === 'number' ? options.liveLimit : 500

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
    if (record === undefined) return undefined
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
    return record
  }

  function settle(session, event) {
    let meta
    try { meta = store.observeSettlement(session, event) } catch (error) { warn(error) }
    if (meta !== undefined) {
      const record = publishUsage(session, event, meta)
      finalizeLiveFromSettlement(event?.data?.source?.senderSessionId, meta, record, event?.time)
      notifyTerminal(meta)
      return
    }
    const sender = event?.data?.source?.senderSessionId
    const identity = typeof sender === 'string' ? nativeIdentities.get(sender) : undefined
    const record = publishUsage(session, event, identity)
    finalizeLiveFromSettlement(sender, identity, record, event?.time)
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

  function dropLiveRun(run) {
    liveRuns.delete(run.runId)
    if (liveByChild.get(run.childId) === run.runId) liveByChild.delete(run.childId)
  }

  function findLiveRun(info) {
    if (typeof info?.runId === 'string' && info.runId !== '') {
      const byRun = liveRuns.get(info.runId)
      if (byRun !== undefined) return byRun
    }
    if (typeof info?.id === 'string' && info.id !== '') {
      const runId = liveByChild.get(info.id)
      if (runId !== undefined) return liveRuns.get(runId)
    }
    return undefined
  }

  function pruneLiveRuns(now = Date.now()) {
    for (const run of [...liveRuns.values()]) {
      if (run.status === 'running') continue
      if (typeof run.endedAt === 'number' && now - run.endedAt > liveTtlMs) { dropLiveRun(run); continue }
      if (run.visible !== true && typeof run.endedAt === 'number' && now - run.endedAt > 60000) dropLiveRun(run)
    }
    const terminalBySession = new Map()
    for (const run of liveRuns.values()) {
      if (run.status === 'running') continue
      const list = terminalBySession.get(run.parentSessionId) ?? []
      list.push(run)
      terminalBySession.set(run.parentSessionId, list)
    }
    for (const list of terminalBySession.values()) {
      list.sort((left, right) => (right.endedAt ?? 0) - (left.endedAt ?? 0))
      for (const run of list.slice(maxLiveTerminal)) dropLiveRun(run)
    }
    if (liveRuns.size > liveLimit) {
      const removable = [...liveRuns.values()]
        .filter((run) => run.status !== 'running')
        .sort((left, right) => (left.endedAt ?? 0) - (right.endedAt ?? 0))
      for (const run of removable) {
        if (liveRuns.size <= liveLimit) break
        dropLiveRun(run)
      }
    }
  }

  function refreshLiveVisibility(run) {
    run.visible = run.hasAttempt === true || (run.hasCatalog === true && run.managed === true)
  }

  function applyAgentToLive(run, agent) {
    if (agent === undefined || agent === null) return
    if (typeof agent.id === 'string' && agent.id !== '') run.agentId = agent.id
    if (typeof agent.displayName === 'string' && agent.displayName !== '') run.providerLabel = agent.displayName
    if (typeof agent.origin === 'string' && agent.origin !== '') run.agentOrigin = agent.origin
    if (typeof agent.bindingEpoch === 'number') run.bindingEpoch = agent.bindingEpoch
    run.managed = true
  }

  function applyCatalogToLive(run) {
    const meta = catalogByChild.get(run.childId)
    if (meta !== undefined) {
      if (meta.parentSessionId !== undefined && run.parentSessionId !== undefined && meta.parentSessionId !== run.parentSessionId) return
      if (run.title === undefined && typeof meta.label === 'string' && meta.label !== '') run.title = meta.label
      if ((run.childName === undefined || run.childName === '') && typeof meta.name === 'string' && meta.name !== '') run.childName = meta.name
      run.hasCatalog = true
    }
    refreshLiveVisibility(run)
  }

  function applyAttemptToLive(run, ref) {
    if (ref === undefined) return
    run.hasAttempt = true
    if (typeof ref.taskId === 'string') run.taskId = ref.taskId
    if (typeof ref.attemptId === 'string') run.attemptId = ref.attemptId
    if (typeof ref.agentId === 'string' && ref.agentId !== '') run.agentId = ref.agentId
    if (typeof ref.providerName === 'string' && ref.providerName !== '') run.providerName = ref.providerName
    if (typeof ref.bindingEpoch === 'number') run.bindingEpoch = ref.bindingEpoch
    if (typeof ref.childName === 'string' && ref.childName !== '') run.childName = ref.childName
    try {
      const task = typeof store.getTask === 'function' ? store.getTask(ref.taskId) : undefined
      if (task !== undefined && task !== null) {
        if (typeof task.title === 'string' && task.title !== '') run.title = task.title
        if (typeof task.type === 'string') run.type = task.type
        if (typeof task.typeLabel === 'string' && task.typeLabel !== '') run.typeLabel = task.typeLabel
        const attempt = Array.isArray(task.attempts) ? task.attempts.find((candidate) => candidate.id === ref.attemptId) : undefined
        if (attempt !== undefined) {
          if (typeof attempt.model === 'string' && attempt.model !== '' && run.modelSource !== 'reported') {
            run.model = attempt.model
            run.modelSource = 'configured'
          }
          if (typeof attempt.slot === 'string') run.slot = attempt.slot
          if (typeof attempt.at === 'number' && run.startedAt === undefined) run.startedAt = attempt.at
          if (typeof attempt.stopReason === 'string') run.stopReason = attempt.stopReason
        }
      }
    } catch (error) { warn(error) }
    if (run.providerLabel === undefined && typeof ref.agentId === 'string') {
      try {
        const agent = store.getSettings().agents.find((entry) => entry.id === ref.agentId)
        if (agent !== undefined) {
          run.providerLabel = agent.displayName
          run.agentOrigin = agent.origin
        }
      } catch { /* auxiliary */ }
    }
    refreshLiveVisibility(run)
  }

  function observeLiveStart(info, ref) {
    if (info?.local === true) return
    if (typeof info?.id !== 'string' || info.id === '') return
    if (typeof info?.parentSessionId !== 'string' || info.parentSessionId === '') return
    const runId = typeof info.runId === 'string' && info.runId !== '' ? info.runId : 'child:' + info.id
    const existing = liveRuns.get(runId)
    if (existing !== undefined) {
      applyAttemptToLive(existing, ref)
      applyCatalogToLive(existing)
      if (existing.hasAttempt) existing.origin = existing.slot === 'command' ? 'command' : 'delegate'
      return
    }
    const run = {
      runId,
      childId: info.id,
      parentSessionId: info.parentSessionId,
      status: 'running',
      startedAt: Date.now(),
      hasAttempt: false,
      hasCatalog: false,
      managed: false,
      visible: false,
      origin: 'native',
      ...(typeof info.provider === 'string' && info.provider !== '' ? { providerName: info.provider } : {}),
    }
    applyAgentToLive(run, run.providerName === undefined ? undefined : options.resolveAgentByProvider?.(run.providerName))
    applyAttemptToLive(run, ref)
    applyCatalogToLive(run)
    if (run.hasAttempt) run.origin = run.slot === 'command' ? 'command' : 'delegate'
    liveRuns.set(runId, run)
    liveByChild.set(run.childId, runId)
    pruneLiveRuns()
  }

  function finishLiveRun(info) {
    const run = findLiveRun(info)
    if (run === undefined || run.status !== 'running') return
    const stopReason = typeof info?.stopReason === 'string' ? info.stopReason : undefined
    run.status = stopReason === 'completed' ? 'done' : stopReason === 'aborted' ? 'canceled' : 'failed'
    if (stopReason !== undefined) run.stopReason = stopReason
    run.endedAt = Date.now()
  }

  function finalizeLiveFromSettlement(childId, meta, record, time) {
    if (typeof childId !== 'string' || childId === '') return
    const runId = liveByChild.get(childId)
    const run = runId === undefined ? undefined : liveRuns.get(runId)
    if (run === undefined) return
    if (record !== undefined && typeof record.model === 'string' && record.model !== '') {
      run.model = record.model
      run.modelSource = 'reported'
    }
    if (run.status !== 'running') return
    const stopReason = typeof meta?.stopReason === 'string' && meta.stopReason !== ''
      ? meta.stopReason
      : (typeof record?.stopReason === 'string' && record.stopReason !== '' ? record.stopReason : undefined)
    run.stopReason = stopReason
    run.status = stopReason === 'aborted'
      ? 'canceled'
      : (meta?.status === 'failed' || (stopReason !== undefined && stopReason !== 'completed')) ? 'failed' : 'done'
    run.endedAt = typeof time === 'number' && Number.isFinite(time) ? time : Date.now()
  }

  function observeStart(info) {
    if (typeof info?.id !== 'string') return
    let ref = attemptsByChild.get(info.id)
    if (ref === undefined) ref = findAttemptFromStore(info)
    if (ref !== undefined) {
      bindStart(ref, info)
    } else {
      pendingStarts.set(info.id, info)
      addNativeIdentity(info.id, info)
    }
    try { observeLiveStart(info, ref) } catch (error) { warn(error) }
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
    try { finishLiveRun(info) } catch (error) { warn(error) }
  }

  function observeSettlement(session, event) {
    if (event?.type === 'subagent/catalog') {
      const data = event.data
      if (data?.mode === 'external' && typeof data.childId === 'string' && data.childId !== '') {
        const meta = {
          ...(typeof session?.id === 'string' ? { parentSessionId: session.id } : {}),
          ...(typeof data.label === 'string' ? { label: data.label } : {}),
          ...(typeof data.name === 'string' ? { name: data.name } : {}),
        }
        catalogByChild.delete(data.childId)
        catalogByChild.set(data.childId, meta)
        if (catalogByChild.size > 1000) {
          const first = catalogByChild.keys().next().value
          if (first !== undefined) catalogByChild.delete(first)
        }
        const runId = liveByChild.get(data.childId)
        const run = runId === undefined ? undefined : liveRuns.get(runId)
        if (run !== undefined) {
          try { applyCatalogToLive(run) } catch (error) { warn(error) }
        }
      }
      return
    }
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
      try {
        const earlyRecord = parseSettlementRecord(session, event)
        const stopReason = typeof event.data.source.stopReason === 'string' ? event.data.source.stopReason : undefined
        finalizeLiveFromSettlement(sender, stopReason === undefined ? undefined : { stopReason }, earlyRecord, event?.time)
      } catch (error) { warn(error) }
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
    try {
      const runId = liveByChild.get(input.childId)
      const run = runId === undefined ? undefined : liveRuns.get(runId)
      if (run !== undefined) {
        applyAttemptToLive(run, ref)
        applyCatalogToLive(run)
        if (run.hasAttempt) run.origin = run.slot === 'command' ? 'command' : 'delegate'
      }
    } catch (error) { warn(error) }
    return ref
  }

  function snapshotRuns(sessionId) {
    const now = Date.now()
    pruneLiveRuns(now)
    const runs = []
    for (const run of liveRuns.values()) {
      if (run.parentSessionId !== sessionId || run.visible !== true) continue
      const provider = run.agentId ?? run.providerName ?? 'subagent'
      runs.push({
        id: run.runId,
        provider,
        ...(run.providerName === undefined ? {} : { providerName: run.providerName }),
        ...(run.providerLabel === undefined ? {} : { providerLabel: run.providerLabel }),
        ...(run.agentId === undefined ? {} : { agentId: run.agentId }),
        ...(run.agentOrigin === undefined ? {} : { agentOrigin: run.agentOrigin }),
        ...(run.origin === undefined ? {} : { origin: run.origin }),
        ...(run.taskId === undefined ? {} : { taskId: run.taskId }),
        ...(run.attemptId === undefined ? {} : { attemptId: run.attemptId }),
        ...(run.title === undefined ? {} : { title: run.title }),
        ...(run.type === undefined ? {} : { type: run.type }),
        ...(run.typeLabel === undefined ? {} : { typeLabel: run.typeLabel }),
        ...(run.model === undefined ? {} : { model: run.model }),
        ...(run.modelSource === undefined ? {} : { modelSource: run.modelSource }),
        ...(run.childName === undefined ? {} : { childName: run.childName }),
        ...(run.slot === undefined ? {} : { slot: run.slot }),
        ...(run.bindingEpoch === undefined ? {} : { bindingEpoch: run.bindingEpoch }),
        status: run.status,
        startedAt: run.startedAt,
        ...(run.endedAt === undefined ? {} : { endedAt: run.endedAt }),
        ...(run.stopReason === undefined ? {} : { stopReason: run.stopReason }),
      })
    }
    runs.sort((left, right) => {
      const leftRunning = left.status === 'running'
      const rightRunning = right.status === 'running'
      if (leftRunning !== rightRunning) return leftRunning ? -1 : 1
      return (right.startedAt ?? 0) - (left.startedAt ?? 0)
    })
    return {
      version: 1,
      sessionId,
      serverTime: now,
      runningCount: runs.filter((run) => run.status === 'running').length,
      runs,
    }
  }

  function dispose() {
    liveRuns.clear()
    liveByChild.clear()
    catalogByChild.clear()
    pendingStarts.clear()
    pendingSettlements.clear()
    attemptsByChild.clear()
    attemptsByRun.clear()
    nativeIdentities.clear()
    seenEnds.clear()
  }

  return { observeStart, observeEnd, observeSettlement, registerAttempt, snapshotRuns, dispose }
}
