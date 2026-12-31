/**
 * Sequential, stop-on-failure draft sender. The user clicks "发送" in the
 * reply card; this runner sends each unsent item in order with a per-item
 * idempotency key and stops at the first failure. Uncertain outcomes (the
 * frame may have been delivered) are never retried automatically.
 */
import { createHash } from 'node:crypto'
import {
  DeskError, updateDraftTexts, beginItemSend, settleItemSent, settleItemFailed, finalizeDraftState,
} from './store.js'

function hashText(value) {
  return createHash('sha1').update(String(value)).digest('hex').slice(0, 12)
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export function idempotencyKeyFor(draft, item, attempt) {
  return 'emdesk-' + draft.id + '-' + item.id + '-' + attempt + '-' + hashText(draft.targetKey + '\n' + item.text)
}

export async function runDraftSend({ store, bridge, draftId, items, config = {}, sleep = defaultSleep, now = () => Date.now() }) {
  if (!store.getDraft(draftId)) throw new DeskError('NOT_FOUND', '草稿不存在：' + String(draftId ?? ''))
  if (items !== undefined) {
    if (!Array.isArray(items)) throw new DeskError('VALIDATION_ERROR', 'items 必须是数组')
    store.mutate((state) => updateDraftTexts(state, draftId, items, now()))
  }
  const before = store.getDraft(draftId)
  if (before.state === 'superseded') throw new DeskError('DRAFT_SUPERSEDED', '该回复卡片已被更新的卡片替代，请使用最新卡片发送')
  if (before.state === 'sent') return before
  if (before.state === 'sending' || before.items.some((item) => item.status === 'sending')) {
    throw new DeskError('DRAFT_SENDING', '正在发送中，请稍候')
  }
  if (before.items.some((item) => item.uncertain)) {
    throw new DeskError('DRAFT_UNCERTAIN', '有消息发送状态不确定，请先在该条卡片上确认是否已送达')
  }
  const availability = bridge.status()
  if (!availability.available) throw new DeskError('EMOBILE_UNAVAILABLE', availability.error || 'emobile-cli 不可用')

  const gap = Math.max(0, Math.min(5000, Number(config.sendGapMs) || 0))
  for (let index = 0; index < before.items.length; index++) {
    let current = store.getDraft(draftId)
    if (current.state === 'superseded') break
    const item = current.items[index]
    if (!item || item.status === 'sent') continue
    if (item.status === 'sending' || item.uncertain) break
    const attempt = (Number(item.attempts) || 0) + 1
    const key = idempotencyKeyFor(current, item, attempt)
    store.mutate((state) => beginItemSend(state, draftId, item.id, now()))
    try {
      const res = await bridge.sendText(current.targetKey, item.text, key)
      store.mutate((state) => settleItemSent(state, draftId, item.id, { cliMsgId: res?.cliMsgId || '' }, now()))
    } catch (error) {
      const uncertain = error?.mayHaveSent === true
      store.mutate((state) => settleItemFailed(state, draftId, item.id, {
        error: String(error?.message || error),
        uncertain,
      }, now()))
      break
    }
    current = store.getDraft(draftId)
    const rest = current.items.slice(index + 1).some((entry) => entry.status !== 'sent')
    if (rest && gap > 0) await sleep(gap)
  }
  const result = store.getDraft(draftId)
  if (result && result.state === 'sending') {
    store.mutate((state) => {
      const draft = state.drafts.find((entry) => entry.id === draftId)
      if (draft && draft.state === 'sending') finalizeDraftState(draft)
      return null
    })
  }
  return store.getDraft(draftId)
}
