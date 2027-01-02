/**
 * Sentence / clause chunking so TTS playback can start on the first clause
 * and cancel mid-chunk.
 *
 * @module dsh-bot/voice-mac/tts/chunker
 */

const CLAUSE_SPLIT = /(?<=[。！？!?；;，,.:：\n])/u

/**
 * @param {string} text
 * @returns {string[]}
 */
export function chunkUtterance(text) {
  const source = String(text ?? '')
  if (source.trim() === '') return []
  const parts = source.split(CLAUSE_SPLIT).map((part) => part).filter((part) => part !== '')
  if (parts.length === 0) return [source]
  const chunks = []
  let buffer = ''
  for (const part of parts) {
    buffer += part
    if (/[。！？!?；;\n.]/u.test(part) || buffer.trim().length >= 24) {
      chunks.push(buffer)
      buffer = ''
    }
  }
  if (buffer !== '') chunks.push(buffer)
  return chunks
}

/**
 * Split a long first clause so macOS `say` can start synthesizing sooner.
 * @param {string} text
 * @param {number} [leadChars]
 * @returns {string[]}
 */
export function chunkUtteranceForSay(text, leadChars = 12) {
  const chunks = chunkUtterance(text)
  if (chunks.length === 0) return chunks
  const first = chunks[0]
  if (first.trim().length <= leadChars) return chunks
  const lead = first.slice(0, leadChars)
  const rest = first.slice(leadChars)
  return [lead, rest, ...chunks.slice(1)].filter((part) => part !== '')
}

/**
 * Incremental chunker for streaming LLM tokens.
 */
export function createStreamChunker() {
  let buffer = ''
  return {
    push(delta) {
      buffer += String(delta ?? '')
      const ready = []
      const chunks = chunkUtterance(buffer)
      if (chunks.length === 0) return ready
      const last = chunks[chunks.length - 1]
      const complete = /[。！？!?；;\n.]$/u.test(buffer) || last.trim().length >= 24
      const emitCount = complete ? chunks.length : Math.max(0, chunks.length - 1)
      for (let i = 0; i < emitCount; i += 1) ready.push(chunks[i])
      buffer = chunks.slice(emitCount).join('')
      return ready
    },
    flush() {
      const rest = buffer
      buffer = ''
      return rest === '' ? [] : [rest]
    },
    peek() {
      return buffer
    },
    reset() {
      buffer = ''
    },
  }
}
