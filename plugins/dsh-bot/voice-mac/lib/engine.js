/**
 * Full-duplex local voice engine.
 *
 * Capture stays live while the assistant speaks. AEC + VAD decide barge-in.
 * Fast brain handles low-latency replies; slow brain talks to dsh-bot.
 *
 * @module dsh-bot/voice-mac/engine
 */

import { createEchoCanceller } from './audio/aec.js'
import { createAudioIo } from './audio/select.js'
import { createAsr } from './asr/select.js'
import { createFastBrain } from './brains/fast.js'
import { createFastBrainRegistry } from './brains/registry.js'
import { createSlowBrain } from './brains/slow.js'
import { createClock } from './clock.js'
import { resolveVoiceConfig } from './config.js'
import { createSpokenContext } from './context.js'
import { VoiceError, messageOf } from './errors.js'
import { createInterruptController } from './interrupt/controller.js'
import { createAsrRegistry, createTtsRegistry } from './models/registry.js'
import { resolveBotModels } from './models/voices.js'
import { createVoiceStateMachine } from './state-machine.js'
import { createStreamChunker } from './tts/chunker.js'
import { createTts } from './tts/select.js'
import { createSileroVad } from './vad/silero.js'
import { FRAME_MS, frameLevel } from './validate.js'

/**
 * @param {object} [raw]
 * @param {object} [overrides]
 */
export function createVoiceEngine(raw = {}, overrides = {}) {
  const config = resolveVoiceConfig(raw)
  const clock = overrides.clock ?? createClock()
  const audio = overrides.audio ?? createAudioIo(config, overrides)
  const aec = overrides.aec ?? createEchoCanceller({ enabled: config.enableAec })
  const vad = overrides.vad ?? createSileroVad({
    startMs: config.vadSpeechStartMs,
    endMs: config.vadSpeechEndMs,
    frameMs: config.frameMs ?? FRAME_MS,
    threshold: config.vadThreshold,
    now: clock.now,
  })
  const asrRegistry = overrides.asrRegistry ?? createAsrRegistry(config)
  const ttsRegistry = overrides.ttsRegistry ?? createTtsRegistry(config)
  const llmRegistry = overrides.llmRegistry ?? createFastBrainRegistry({
    profiles: config.llmProfiles,
    active: config.fastBrainProfile,
    model: config.fastBrainModel,
    replyFor: overrides.replyFor,
    fetchImpl: overrides.fetchImpl,
  })
  let asr = overrides.asr ?? asrRegistry.adapter ?? createAsr(config, overrides)
  let tts = overrides.tts ?? ttsRegistry.adapter ?? createTts(config, overrides)
  let fastBrain = overrides.fastBrain ?? llmRegistry.brain ?? createFastBrain({
    endpoint: config.fastBrainEndpoint,
    model: config.fastBrainModel,
    apiKey: config.fastBrainApiKey,
    replyFor: overrides.replyFor,
  })
  const slowBrain = overrides.slowBrain ?? (overrides.connectSlow === false
    ? undefined
    : createSlowBrain({
      host: config.dshBotHost,
      port: config.dshBotPort,
      token: config.dshBotToken,
      dataDir: config.dshBotDataDir,
    }))
  const interrupts = overrides.interrupts ?? createInterruptController({ now: clock.now })
  const machine = overrides.machine ?? createVoiceStateMachine({ now: clock.now })
  const context = overrides.context ?? createSpokenContext()
  const listeners = new Set()

  let started = false
  let inputLevel = 0
  let outputLevel = 0
  let lastPartial = ''
  let lastFinal = ''
  let bots = overrides.bots ?? [{ id: 'root', name: 'Root', aliases: [], tier: 'root', voiceId: 'default' }]
  let activeBot = bots[0]
  let speakAbort
  let currentSpeakText = ''
  let spokenChars = 0
  let completedChars = 0
  let playingClause
  let lastBargeInMs = 0
  let uplinkActive = true
  let inputMuteUntil = 0
  let bargeVoicedMs = 0
  let utteranceAddressed = false
  let noiseFloor = 0
  let captureChain = Promise.resolve()
  let speakChain = Promise.resolve()
  let turnOpen = false
  let responseTurnSeq = 0
  let activeResponseTurnId = 0
  let responseAbort
  const preroll = []
  const prerollFrames = Math.max(1, Math.ceil((config.asrPrerollMs ?? 360) / (config.frameMs ?? FRAME_MS)))
  const events = []

  const WAKE_ALIASES = Object.freeze({
    '小d': ['小弟', '小迪', '小地', '小滴', '小德'],
    '圆球': ['园球', '原球', '圆求', '圆秋', '元球'],
  })

  function normalizeWakeText(text) {
    return String(text ?? '').replace(/^[\s，,。.!！?？:：、~～'"“”]+/u, '').trim()
  }

  function buildWakeAliases(words) {
    const set = new Set()
    const list = Array.isArray(words) ? words : [words]
    for (const word of list) {
      const clean = normalizeWakeText(word)
      if (clean === '') continue
      set.add(clean)
      for (const alias of WAKE_ALIASES[clean.toLowerCase()] ?? []) set.add(alias)
    }
    return [...set].sort((a, b) => b.length - a.length)
  }

  let wakeAliases = buildWakeAliases(config.wakeWords)

  function matchWakeWord(text) {
    const original = String(text ?? '').trim()
    if (config.requireWakeWord === false) {
      return { matched: true, rest: normalizeWakeText(original), alias: null }
    }
    if (wakeAliases.length === 0) return { matched: false, rest: original, alias: null }
    const tryMatch = (value) => {
      const lower = value.toLowerCase()
      for (const alias of wakeAliases) {
        const index = lower.indexOf(alias.toLowerCase())
        if (index < 0) continue
        const before = value.slice(0, index).replace(/[\s，,。.!！?？:：、~～]+$/u, '').trim()
        const after = value.slice(index + alias.length).replace(/^[\s，,。.!！?？:：、~～]+/u, '').trim()
        const rest = [before, after].filter(Boolean).join(' ').trim()
        return { matched: true, rest, alias }
      }
      return undefined
    }
    let normalized = normalizeWakeText(original)
    let found = tryMatch(normalized)
    if (found) return found
    const stripped = normalized.replace(/^(?:嗯+|啊+|哎+|喂|你好|嗨|嘿|那个|就是|请|麻烦)+[\s，,。.!！?？:：、~～]*/u, '')
    if (stripped !== normalized) {
      normalized = stripped
      found = tryMatch(normalized)
      if (found) return found
    }
    return { matched: false, rest: original, alias: null }
  }

  function applyLiveSettings(settings) {
    if (!settings || typeof settings !== 'object') return
    if (typeof settings.vadThreshold === 'number' && Number.isFinite(settings.vadThreshold)) {
      config.vadThreshold = Math.max(0.02, Math.min(0.4, settings.vadThreshold))
    }
    if (typeof settings.bargeInMinSpeechMs === 'number' && Number.isFinite(settings.bargeInMinSpeechMs)) {
      config.bargeInMinSpeechMs = Math.max(80, Math.min(800, Math.round(settings.bargeInMinSpeechMs)))
    }
    if (Array.isArray(settings.wakeWords)) {
      const words = settings.wakeWords.map((item) => String(item ?? '').trim()).filter(Boolean)
      config.wakeWords = words.length > 0 ? [...new Set(words)] : config.wakeWords
      wakeAliases = buildWakeAliases(config.wakeWords)
    }
    if (typeof settings.requireWakeWord === 'boolean') config.requireWakeWord = settings.requireWakeWord
    if (typeof settings.playbackTailMs === 'number' && Number.isFinite(settings.playbackTailMs)) {
      config.playbackTailMs = Math.max(0, Math.min(2000, settings.playbackTailMs))
    }
    emit({
      type: 'settings_applied',
      vadThreshold: config.vadThreshold,
      bargeInMinSpeechMs: config.bargeInMinSpeechMs,
      wakeWords: config.wakeWords,
      requireWakeWord: config.requireWakeWord,
    })
  }

  function emit(event) {
    events.push(event)
    for (const listener of listeners) listener(event)
  }

  function publishTelemetry(interrupt = 'none') {
    const payload = {
      inputLevel,
      outputLevel,
      state: machine.orbState(),
      interrupt,
    }
    emit({ type: 'telemetry', ...payload, voiceState: machine.state })
    if (slowBrain?.connected?.()) {
      try { slowBrain.telemetry(payload) } catch { /* host may have closed */ }
    }
  }

  function setVoiceState(next, reason) {
    machine.transition(next, reason)
    emit({ type: 'state', state: machine.state, orb: machine.orbState(), reason })
    publishTelemetry(next === 'interrupted' ? 'user_barge_in' : next === 'ai_interrupting' ? 'ai_interrupt' : 'none')
  }

  function responseIsActive(turnId) {
    return turnId === activeResponseTurnId && responseAbort?.signal.aborted !== true
  }

  function beginResponseTurn() {
    responseAbort?.abort()
    responseTurnSeq += 1
    activeResponseTurnId = responseTurnSeq
    responseAbort = new AbortController()
    return { turnId: activeResponseTurnId, signal: responseAbort.signal }
  }

  function invalidateResponseTurn() {
    activeResponseTurnId = 0
    responseAbort?.abort()
  }

  function beginSpeakTurn(meta = {}) {
    if (meta.turnId !== undefined && !responseIsActive(meta.turnId)) return false
    if (turnOpen && speakAbort?.cancelled !== true) return true
    if (speakAbort?.cancelled === true && meta.turnId !== undefined && !responseIsActive(meta.turnId)) return false
    speakAbort = { cancelled: false }
    currentSpeakText = ''
    spokenChars = 0
    completedChars = 0
    playingClause = undefined
    turnOpen = true
    context.beginAssistant('')
    inputMuteUntil = 0
    bargeVoicedMs = 0
    if (machine.state === 'ai_interrupting') {
      setVoiceState('speaking', 'ai_interjection')
    } else if (machine.state !== 'speaking' && machine.state !== 'thinking') {
      if (machine.canTransition('thinking')) {
        setVoiceState('thinking', meta.reason ?? 'prepare_tts')
      } else if (machine.canTransition('listening')) {
        setVoiceState('listening', 'prepare_tts')
        if (machine.canTransition('thinking')) setVoiceState('thinking', meta.reason ?? 'prepare_tts')
      }
    }
    return true
  }

  function ensureSpeakingState(reason = 'tts') {
    if (machine.state === 'speaking') return
    if (machine.state === 'ai_interrupting') {
      setVoiceState('speaking', reason)
      return
    }
    if (machine.state !== 'thinking' && machine.canTransition('thinking')) {
      setVoiceState('thinking', reason)
    }
    if (machine.state === 'thinking' && machine.canTransition('speaking')) {
      setVoiceState('speaking', reason)
    }
  }

  async function playSynthesizedChunk(chunk, reason, turnAbort) {
    if (turnAbort?.cancelled) return
    const pcm = chunk.pcm
    if (!pcm || pcm.length === 0) return
    const chunkMs = chunk.durationMs ?? config.ttsMsPerChar * (chunk.chars ?? chunk.text.length)
    const chars = chunk.chars ?? chunk.text.length
    audio.play(chunk)
    playingClause = {
      text: chunk.text,
      chars,
      durationMs: chunkMs,
      startedAt: clock.now(),
    }
    outputLevel = frameLevel(pcm)
    ensureSpeakingState(reason ?? 'tts')
    emit({ type: 'tts_chunk', text: chunk.text, spokenChars: heardOffset(), durationMs: chunkMs })
    publishTelemetry('none')
    const slice = Math.max(config.frameMs ?? FRAME_MS, 20)
    const totalSamples = pcm.length
    let waited = 0
    let refOffset = 0
    while (waited < chunkMs && turnAbort?.cancelled !== true) {
      const step = Math.min(slice, chunkMs - waited)
      const sliceSamples = waited + step >= chunkMs
        ? totalSamples - refOffset
        : Math.round((totalSamples * step) / chunkMs)
      const count = Math.max(0, Math.min(totalSamples - refOffset, sliceSamples))
      if (count > 0) {
        aec.rememberPlayback(pcm.subarray(refOffset, refOffset + count))
        refOffset += count
      }
      await clock.sleep(step)
      waited += step
      if (typeof audio.advance === 'function') audio.advance(step)
      if (turnAbort?.cancelled) break
      spokenChars = heardOffset()
      context.setSpokenOffset(spokenChars)
    }
    if (turnAbort?.cancelled) return
    completedChars = Math.min(currentSpeakText.length, completedChars + chars)
    playingClause = undefined
    spokenChars = completedChars
    tts.markSpoken?.(spokenChars)
    context.setSpokenOffset(spokenChars)
  }

  function createClauseStream(utterance, turnAbort) {
    const queue = []
    let wake
    let finished = false
    let failure
    const iterator = tts.stream(utterance)
    void (async () => {
      try {
        for await (const chunk of iterator) {
          if (turnAbort?.cancelled) break
          queue.push(chunk)
          if (wake) { const resolve = wake; wake = undefined; resolve() }
        }
      } catch (error) {
        if (!turnAbort?.cancelled) failure = error
      } finally {
        finished = true
        if (wake) { const resolve = wake; wake = undefined; resolve() }
      }
    })()
    return {
      async *[Symbol.asyncIterator]() {
        while (true) {
          if (queue.length > 0) { yield queue.shift(); continue }
          if (failure) throw failure
          if (finished) return
          await new Promise((resolve) => { wake = resolve })
        }
      },
    }
  }

  function enqueueSpeak(text, meta = {}) {
    const utterance = String(text ?? '')
    if (utterance.trim() === '') return speakChain
    if (meta.turnId !== undefined && !responseIsActive(meta.turnId)) return speakChain
    if (beginSpeakTurn(meta) !== true) return speakChain
    currentSpeakText += utterance
    context.appendAssistant(utterance)
    const turnAbort = speakAbort
    const stream = createClauseStream(utterance, turnAbort)
    const run = speakChain.then(async () => {
      if (turnAbort.cancelled) return
      for await (const chunk of stream) {
        if (turnAbort.cancelled) break
        await playSynthesizedChunk(chunk, meta.reason, turnAbort)
      }
    })
    speakChain = run.catch((error) => emit({ type: 'error', message: messageOf(error) }))
    return run
  }

  async function finishSpeakTurn(turnId) {
    await speakChain
    if (turnId !== undefined && turnId !== activeResponseTurnId && speakAbort?.cancelled !== true) {
      return { spoken: '', cancelled: true, spokenChars: 0, fullText: currentSpeakText }
    }
    const cancelled = speakAbort?.cancelled === true
    outputLevel = 0
    if (!cancelled && turnOpen) {
      context.finishAssistant()
      if (machine.state === 'speaking') {
        setVoiceState('listening', 'tts_done')
        inputMuteUntil = clock.now() + (config.playbackTailMs ?? 600)
        bargeVoicedMs = 0
      } else if (machine.state === 'thinking') {
        setVoiceState('listening', 'tts_done')
      }
    }
    turnOpen = false
    playingClause = undefined
    return { spoken: currentSpeakText.slice(0, spokenChars), cancelled, spokenChars, fullText: currentSpeakText }
  }

  async function speak(text, meta = {}) {
    const utterance = String(text ?? '')
    if (utterance.trim() === '') return { spoken: '', cancelled: false }
    if (turnOpen && speakAbort?.cancelled !== true) {
      cancelSpeak()
      await speakChain
    }
    const turn = meta.turnId !== undefined
      ? { turnId: meta.turnId, signal: responseAbort?.signal }
      : beginResponseTurn()
    speakChain = Promise.resolve()
    enqueueSpeak(utterance, { ...meta, turnId: turn.turnId })
    return finishSpeakTurn(turn.turnId)
  }

  function cancelSpeak() {
    if (speakAbort) speakAbort.cancelled = true
    invalidateResponseTurn()
    tts.cancel?.()
    const flushed = audio.flushPlayback()
    outputLevel = 0
    playingClause = undefined
    return flushed
  }

  function heardOffset() {
    let offset = completedChars
    if (playingClause) {
      const duration = Number(playingClause.durationMs)
      const chars = Math.max(0, playingClause.chars ?? playingClause.text.length)
      if (Number.isFinite(duration) && duration > 0) {
        const elapsed = Math.max(0, clock.now() - playingClause.startedAt)
        const played = Math.min(chars, Math.floor((elapsed / duration) * chars))
        offset += played
      }
    }
    return Math.max(0, Math.min(currentSpeakText.length, offset))
  }

  async function userBargeIn(reason = 'sustained_user_speech', options = {}) {
    const startedAt = clock.now()
    const offset = heardOffset()
    context.setSpokenOffset(offset)
    const truncated = context.bargeIn()
    cancelSpeak()
    inputMuteUntil = 0
    bargeVoicedMs = 0
    lastBargeInMs = clock.now() - startedAt
    if (machine.state === 'speaking' || machine.state === 'thinking' || machine.state === 'ai_interrupting') {
      setVoiceState('interrupted', reason)
    }
    if (slowBrain?.connected?.()) {
      slowBrain.bargeIn({ spokenOffset: truncated.spokenOffset, spokenText: truncated.heardText })
    }
    emit({
      type: 'barge_in',
      reason,
      latencyMs: lastBargeInMs,
      heardText: truncated.heardText,
      spokenOffset: truncated.spokenOffset,
      fullText: truncated.fullText,
    })
    const nextState = options.userSpeaking === true ? 'user_speaking' : 'listening'
    if (machine.canTransition(nextState)) setVoiceState(nextState, 'barge_in_listen')
    return truncated
  }

  async function aiInterrupt(decision) {
    uplinkActive = true
    if (machine.state === 'speaking') cancelSpeak()
    if (machine.canTransition('ai_interrupting')) setVoiceState('ai_interrupting', decision.reason)
    emit({ type: 'ai_interrupt', reason: decision.reason, interjection: decision.interjection })
    await speak(decision.interjection, { reason: 'ai_interrupt' })
    if (machine.state !== 'user_speaking' && machine.canTransition('listening')) {
      setVoiceState('listening', 'ai_interrupt_done')
    }
  }

  async function handleFinalUtterance(text) {
    lastFinal = text
    const decision = interrupts.evaluate({
      state: 'endpointing',
      partial: text,
      finalText: text,
      speechEnded: true,
    })
    if (decision.action === 'wait') {
      setVoiceState('listening', 'incomplete_turn')
      return
    }
    context.addUser(text)
    setVoiceState('thinking', 'final_asr')
    const models = resolveBotModels({
      bot: activeBot,
      overrides: config.botOverrides,
      defaults: { fastBrain: llmRegistry.active().id, asr: asrRegistry.active().id, tts: ttsRegistry.active().id, voiceId: config.voiceId },
      voiceMap: config.voiceMap,
    })
    if (models.fastBrain !== llmRegistry.active().id) llmRegistry.switchTo(models.fastBrain)
    fastBrain = llmRegistry.brain
    const chunker = createStreamChunker()
    let streamed = ''
    speakChain = Promise.resolve()
    const turn = beginResponseTurn()
    let result
    try {
      result = await fastBrain.decide({
        text,
        bots,
        partial: lastPartial,
        signal: turn.signal,
        onDelta(delta, assembled) {
          if (!responseIsActive(turn.turnId)) return
          streamed = assembled
          emit({ type: 'llm_delta', delta, text: assembled })
          for (const chunk of chunker.push(delta)) {
            enqueueSpeak(chunk, { reason: 'llm_stream', turnId: turn.turnId })
          }
        },
      })
    } catch (error) {
      if (!responseIsActive(turn.turnId) || turn.signal.aborted) return
      throw error
    }
    emit({ type: 'fast_brain', result })
    if (!responseIsActive(turn.turnId)) return
    if (streamed !== '') {
      for (const chunk of chunker.flush()) enqueueSpeak(chunk, { reason: 'llm_stream', turnId: turn.turnId })
      await finishSpeakTurn(turn.turnId)
      return
    }

    if (result.intent?.kind === 'switch' && result.intent.bot) {
      slowBrain?.connected?.() && slowBrain.switchBot(result.intent.bot.id)
      await speak('Switching to ' + result.intent.bot.name + '.')
      return
    }
    if (result.intent?.kind === 'return_root') {
      slowBrain?.connected?.() && slowBrain.returnRoot()
      await speak('Back to root.')
      return
    }
    if (result.intent?.kind === 'dispatch') {
      slowBrain?.connected?.() && slowBrain.dispatch(result.intent.target, result.intent.task)
      await speak('I dispatched that task.')
      return
    }

    const needsSlow = result.forward === true
      || result.intent?.kind === 'addressed'
      || /\b(dispatch|delegate|workspace|implement|fix|write|run)\b/iu.test(text)

    if (needsSlow && slowBrain?.connected?.()) {
      slowBrain.userInput(result.intent?.kind === 'addressed' ? result.intent.text : text, 'voice')
      emit({ type: 'slow_forward', text })
      if (result.reply) await speak(result.reply)
      else if (machine.state === 'thinking') setVoiceState('listening', 'slow_pending')
      return
    }

    if (result.safety?.unsafe) {
      if (machine.canTransition('confirming')) setVoiceState('confirming', 'safety')
      await speak(result.reply || result.safety.interjection)
      return
    }

    await speak(result.reply || ('I heard you. ' + text))
  }

  async function respondToWakeOnly() {
    try {
      if (machine.canTransition('thinking')) setVoiceState('thinking', 'wake_word')
      await speak('我在。', { reason: 'wake_word' })
    } catch (error) {
      emit({ type: 'error', message: messageOf(error) })
    }
  }

  async function onCapture(frame) {
    if (typeof audio.captureError === 'function' && audio.captureError()) {
      throw new VoiceError('AUDIO_CAPTURE_SILENT', audio.captureError())
    }
    if (!started || !uplinkActive) return
    if (machine.state === 'listening' && clock.now() < inputMuteUntil) {
      inputLevel = 0
      publishTelemetry('none')
      return
    }
    const cancelled = aec.process(frame)
    const vadFrame = cancelled.frame
    inputLevel = cancelled.echoLikely ? cancelled.residualLevel : cancelled.captureLevel
    const adaptiveVadThreshold = Math.min(0.32, Math.max(config.vadThreshold, noiseFloor * 2.2 + 0.02))
    vad.setThreshold?.(adaptiveVadThreshold)
    const vadResult = vad.accept(vadFrame)
    if (vadResult.speaking !== true
      && cancelled.echoLikely !== true
      && machine.state !== 'speaking'
      && inputLevel <= adaptiveVadThreshold) {
      noiseFloor = noiseFloor === 0 ? inputLevel : noiseFloor * 0.995 + inputLevel * 0.005
    }
    const frameMs = config.frameMs ?? FRAME_MS
    const bargeFloor = Math.max(adaptiveVadThreshold, outputLevel * 0.45 + 0.04)
    if (machine.state === 'speaking') {
      if (vadResult.speaking === true && cancelled.echoLikely !== true && vadResult.level >= bargeFloor) {
        bargeVoicedMs += frameMs
      } else {
        bargeVoicedMs = 0
      }
    } else {
      bargeVoicedMs = 0
    }
    const userSustainedSpeech = machine.state === 'speaking'
      && vadResult.speaking === true
      && cancelled.echoLikely !== true
      && bargeVoicedMs >= config.bargeInMinSpeechMs
      && utteranceAddressed === true
    preroll.push(vadFrame)
    if (preroll.length > prerollFrames) preroll.shift()
    let flushedPreroll = false
    let barged = false

    if (vadResult.events.some((event) => event.type === 'speech_start')) {
      utteranceAddressed = false
      asr.startUtterance?.()
      for (const frame of preroll) asr.writePcm?.(frame)
      flushedPreroll = true
      if (machine.state === 'listening' || machine.state === 'idle' || machine.state === 'interrupted') {
        if (machine.state === 'idle') setVoiceState('listening', 'wake')
        if (machine.canTransition('user_speaking')) setVoiceState('user_speaking', 'vad_start')
      }
      emit({ type: 'vad', event: 'speech_start', at: clock.now() })
    }

    if (machine.state === 'speaking' && userSustainedSpeech) {
      const barge = interrupts.evaluate({
        state: machine.state,
        aiSpeaking: true,
        userSustainedSpeech: true,
        partial: lastPartial,
      })
      if (barge.action === 'user_barge_in') {
        await userBargeIn(barge.reason, { userSpeaking: vadResult.speaking === true })
        lastPartial = ''
        utteranceAddressed = true
        asr.startUtterance?.()
        for (const frame of preroll) asr.writePcm?.(frame)
        barged = true
      }
    }

    if ((vadResult.speaking || machine.state === 'user_speaking') && !flushedPreroll && !barged) {
      asr.writePcm?.(vadFrame)
      const asrResult = asr.accept(vadResult)
      if (asrResult.partial) {
        lastPartial = asrResult.partial
        if (!utteranceAddressed && matchWakeWord(lastPartial).matched) utteranceAddressed = true
        emit({ type: 'asr_partial', text: lastPartial, at: clock.now() })
        const mid = interrupts.evaluate({
          state: machine.state,
          partial: lastPartial,
          vadSpeaking: vadResult.speaking,
        })
        if (mid.action === 'ai_interrupt' && config.interruptSafety !== false
          && (config.requireWakeWord === false || utteranceAddressed)) {
          await aiInterrupt(mid)
        }
      }
    }

    if (vadResult.events.some((event) => event.type === 'speech_end')) {
      emit({ type: 'vad', event: 'speech_end', at: clock.now() })
      if (machine.state === 'user_speaking' && machine.canTransition('endpointing')) {
        setVoiceState('endpointing', 'vad_end')
      }
      if (machine.state === 'endpointing' || machine.state === 'listening') {
        const finished = asr.finish()
        lastPartial = ''
        if (finished.final) {
          const wake = matchWakeWord(finished.final)
          const addressed = utteranceAddressed || wake.matched
          utteranceAddressed = false
          if (!addressed) {
            emit({ type: 'ignored_utterance', reason: 'no_wake_word' })
            if (machine.state === 'endpointing') setVoiceState('listening', 'not_addressed')
          } else {
            const text = wake.matched ? wake.rest : String(finished.final).trim()
            if (text === '') {
              void respondToWakeOnly()
            } else {
              void handleFinalUtterance(text).catch((error) => emit({ type: 'error', message: messageOf(error) }))
            }
          }
        } else {
          utteranceAddressed = false
          if (machine.state === 'endpointing') setVoiceState('listening', 'empty_final')
        }
      } else {
        lastPartial = ''
        utteranceAddressed = false
      }
    }

    publishTelemetry('none')
  }

  if (slowBrain !== undefined) {
    slowBrain.onEvent((event) => {
      emit({ type: 'slow_event', event })
      const classified = interrupts.ingestSlowEvent(event)
      if (event.type === 'event' && event.name === 'voice_switch_model') {
        switchModels({ layer: event.layer, profile: event.profile, botId: event.botId })
      }
      if (event.type === 'event' && event.name === 'voice_settings' && event.settings) {
        applyLiveSettings(event.settings)
      }
      if (event.type === 'hello' || event.type === 'status') {
        if (event.status?.activeBot) activeBot = event.status.activeBot
      }
      if (classified.urgent && config.interruptUrgent !== false && (machine.state === 'user_speaking' || machine.state === 'listening' || machine.state === 'speaking')) {
        void aiInterrupt({
          action: 'ai_interrupt',
          reason: classified.kind,
          interjection: classified.interjection,
        })
      }
      if (event.type === 'hello' || event.type === 'status' || event.type === 'bots') {
        const list = event.status?.bots ?? event.bots
        if (Array.isArray(list)) bots = list
        if (event.status?.activeBot) activeBot = event.status.activeBot
      }
      if (event.type === 'text_delta' && typeof event.text === 'string' && machine.state === 'thinking') {
        emit({ type: 'slow_delta', text: event.text })
      }
      if (event.type === 'text_done' && typeof event.text === 'string') {
        void speak(event.text, { reason: 'slow_brain' })
      }
    })
  }

  function switchModels(change = {}) {
    if (change.layer === 'llm' || change.layer === 'fastBrain') {
      llmRegistry.switchTo(change.profile)
      fastBrain = llmRegistry.brain
      if (config.keepAlive !== false) llmRegistry.startKeepAlive()
    } else if (change.layer === 'asr') {
      asrRegistry.switchTo(change.profile)
      asr = asrRegistry.adapter
    } else if (change.layer === 'tts') {
      ttsRegistry.switchTo(change.profile, change.voiceId)
      tts = ttsRegistry.adapter
    }
    if (change.botId) {
      const bot = bots.find((item) => item.id === change.botId)
      if (bot) activeBot = bot
      const models = resolveBotModels({
        bot: activeBot,
        overrides: config.botOverrides,
        defaults: { fastBrain: llmRegistry.active().id, asr: asrRegistry.active().id, tts: ttsRegistry.active().id, voiceId: activeBot.voiceId },
        voiceMap: config.voiceMap,
      })
      ttsRegistry.withVoice(models.voiceId)
      tts = ttsRegistry.adapter
    }
    emit({ type: 'models', llm: llmRegistry.active().id, asr: asrRegistry.active().id, tts: ttsRegistry.active().id, botId: activeBot.id })
    return { llm: llmRegistry.active().id, asr: asrRegistry.active().id, tts: ttsRegistry.active().id }
  }

  return {
    config,
    audio,
    machine,
    context,
    get asr() { return asr },
    get tts() { return tts },
    vad,
    aec,
    slowBrain,
    get fastBrain() { return fastBrain },
    llmRegistry,
    asrRegistry,
    ttsRegistry,
    interrupts,
    events,
    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot() {
      return {
        started,
        state: machine.state,
        orb: machine.orbState(),
        inputLevel,
        outputLevel,
        lastPartial,
        lastFinal,
        lastBargeInMs,
        uplinkActive,
        context: context.snapshot(),
        audio: audio.snapshot?.(),
      }
    },
    async start() {
      if (typeof audio.onError === 'function') {
        audio.onError((error) => {
          emit({ type: 'error', code: error?.code ?? 'AUDIO_ERROR', message: messageOf(error) })
        })
      }
      await audio.start()
      audio.onCapture((frame) => {
        captureChain = captureChain.then(() => onCapture(frame)).catch((error) => emit({ type: 'error', message: messageOf(error) }))
      })
      if (slowBrain !== undefined && overrides.connectSlow !== false) {
        await slowBrain.connect()
      }
      if (config.keepAlive !== false) {
        if (typeof llmRegistry.startKeepAliveAndWait === 'function') await llmRegistry.startKeepAliveAndWait()
        else llmRegistry.startKeepAlive()
      }
      started = true
      setVoiceState('listening', 'start')
      return this.snapshot()
    },
    async stop() {
      started = false
      invalidateResponseTurn()
      cancelSpeak()
      await audio.stop()
      slowBrain?.close?.()
      llmRegistry.stopKeepAlive()
      machine.reset('stop')
    },
    ingestSlowEvent(event) {
      const classified = interrupts.ingestSlowEvent(event)
      if (classified.urgent && (machine.state === 'user_speaking' || machine.state === 'listening')) {
        return aiInterrupt({
          action: 'ai_interrupt',
          reason: classified.kind,
          interjection: classified.interjection,
        })
      }
      return classified
    },
    speak,
    switchModels,
    userBargeIn,
    handleFinalUtterance,
    processFrame: onCapture,
    async drain() {
      await captureChain
    },
  }
}

export { VoiceError }
