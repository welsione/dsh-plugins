/**
 * Public API for the Mac Studio local full-duplex voice engine.
 *
 * @module dsh-bot/voice-mac
 */

export { createVoiceEngine } from './engine.js'
export { resolveVoiceConfig } from './config.js'
export { createVoiceStateMachine, VOICE_STATES, ORB_STATE_FOR_VOICE } from './state-machine.js'
export { createMockAudioIo } from './audio/mock.js'
export { createEchoCanceller } from './audio/aec.js'
export { createEnergyVad } from './vad/energy.js'
export { createSileroVad } from './vad/silero.js'
export { createMockAsr } from './asr/mock.js'
export { createMockTts } from './tts/mock.js'
export { chunkUtterance, createStreamChunker } from './tts/chunker.js'
export { createFastBrain, pickServedModelId, listServedModelIds } from './brains/fast.js'
export { downmixChannels } from './audio/downmix.js'
export { resolveVoiceDataDir, loadSavedVoiceConfig } from './config.js'
export { createFastBrainRegistry } from './brains/registry.js'
export { createKeepAlive } from './models/keepalive.js'
export { discoverModels } from './models/discover.js'
export { createAsrRegistry, createTtsRegistry } from './models/registry.js'
export { resolveBotModels } from './models/voices.js'
export { createSlowBrain } from './brains/slow.js'
export { detectBotIntent, detectSafetyPartial } from './brains/router.js'
export { createInterruptController } from './interrupt/controller.js'
export { truncateSpoken, createSpokenContext } from './context.js'
export { VoiceError } from './errors.js'
