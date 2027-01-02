/**
 * PCM helpers for local ASR/TTS workers.
 *
 * @module dsh-bot/voice-mac/pcm
 */

/**
 * @param {Int16Array | Buffer} pcm
 * @param {number} [sampleRate]
 * @returns {Buffer}
 */
export function pcmToWav(pcm, sampleRate = 16000) {
  const samples = pcm instanceof Int16Array ? pcm : new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 2))
  const dataSize = samples.length * 2
  const buffer = Buffer.alloc(44 + dataSize)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8)
  buffer.write('fmt ', 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(dataSize, 40)
  Buffer.from(samples.buffer, samples.byteOffset, dataSize).copy(buffer, 44)
  return buffer
}

/**
 * @param {Buffer} wav
 * @returns {Int16Array}
 */
export function wavToPcm(wav) {
  if (wav.length < 44) return new Int16Array()
  const dataIndex = wav.indexOf(Buffer.from('data'))
  const offset = dataIndex >= 0 ? dataIndex + 8 : 44
  return new Int16Array(wav.buffer, wav.byteOffset + offset, Math.floor((wav.length - offset) / 2))
}
