/**
 * Downmix multi-channel capture to mono before resampling.
 * Voice-processing input on macOS is often 3 channels; converting that
 * buffer straight to mono can zero every sample. Prefer a live channel
 * (channel 0 when it has energy) or mix the live channels.
 *
 * @module dsh-bot/voice-mac/audio/downmix
 */

const SILENCE = 1e-4

/**
 * @param {ArrayLike<number>} samples
 * @returns {number}
 */
export function channelRms(samples) {
  if (samples == null || samples.length === 0) return 0
  let sum = 0
  for (let i = 0; i < samples.length; i += 1) {
    const value = Number(samples[i]) || 0
    sum += value * value
  }
  return Math.sqrt(sum / samples.length)
}

/**
 * @param {ArrayLike<number>} samples
 * @returns {number}
 */
export function channelPeak(samples) {
  if (samples == null || samples.length === 0) return 0
  let peak = 0
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.abs(Number(samples[i]) || 0)
    if (value > peak) peak = value
  }
  return peak
}

/**
 * Split interleaved PCM into per-channel arrays.
 * @param {ArrayLike<number>} interleaved
 * @param {number} channels
 * @returns {Float32Array[]}
 */
export function deinterleave(interleaved, channels) {
  const count = Math.max(1, channels | 0)
  const frames = Math.floor((interleaved?.length ?? 0) / count)
  const out = Array.from({ length: count }, () => new Float32Array(frames))
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < count; channel += 1) {
      out[channel][frame] = Number(interleaved[frame * count + channel]) || 0
    }
  }
  return out
}

/**
 * @param {Array<ArrayLike<number>>} channels
 * @param {{ preferChannel?: number, silence?: number }} [options]
 * @returns {Float32Array}
 */
export function downmixChannels(channels, options = {}) {
  if (!Array.isArray(channels) || channels.length === 0) return new Float32Array()
  const frames = channels[0]?.length ?? 0
  const mono = new Float32Array(frames)
  if (channels.length === 1) {
    mono.set(channels[0])
    return mono
  }
  const silence = options.silence ?? SILENCE
  const prefer = options.preferChannel ?? 0
  const energies = channels.map((channel) => channelRms(channel))
  const live = []
  for (let i = 0; i < energies.length; i += 1) {
    if (energies[i] > silence) live.push(i)
  }
  let pick
  if (live.length === 0) pick = [Math.min(prefer, channels.length - 1)]
  else if (prefer >= 0 && prefer < channels.length && energies[prefer] > silence) pick = [prefer]
  else pick = live
  if (pick.length === 1) {
    mono.set(channels[pick[0]])
    return mono
  }
  for (let frame = 0; frame < frames; frame += 1) {
    let sum = 0
    for (const index of pick) sum += Number(channels[index][frame]) || 0
    mono[frame] = sum / pick.length
  }
  return mono
}

/**
 * True when the source has signal but the downmix is silent — the Mac
 * 3-channel conversion bug.
 * @param {Array<ArrayLike<number>>} channels
 * @param {ArrayLike<number>} mono
 * @param {{ signal?: number, silence?: number }} [options]
 */
export function conversionSilencedSignal(channels, mono, options = {}) {
  const signal = options.signal ?? 0.01
  const silence = options.silence ?? 1e-6
  const sourcePeak = Math.max(0, ...channels.map((channel) => channelPeak(channel)))
  return sourcePeak >= signal && channelPeak(mono) < silence
}
