/**
 * Bridge to the local emobile-cli installation (public node modules imported by
 * file URL from the configured directory). The bridge keeps one LiveIM
 * connection alive for the plugin lifetime and normalizes messages for tools.
 */
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export function resolveCliDir(preferred = '', env = process.env, homeDir = homedir()) {
  const candidates = [
    typeof preferred === 'string' ? preferred.trim() : '',
    typeof env.EMOBILE_CLI_PATH === 'string' ? env.EMOBILE_CLI_PATH.trim() : '',
    '/Volumes/Data/coding/rea/emobile-cli',
    join(homeDir, 'emobile-cli'),
    join(homeDir, '.emobile-cli'),
  ].filter(Boolean)
  for (const candidate of candidates) {
    try {
      if (existsSync(join(candidate, 'bin', 'emobile.mjs')) && existsSync(join(candidate, 'lib', 'live.mjs'))) return candidate
    } catch {}
  }
  return ''
}

export function createEmobileBridge({ cliPath = '', logger = console } = {}) {
  const dir = resolveCliDir(cliPath)
  const state = { loaded: null, mods: null, viewCache: null, live: null, disposed: false }

  function status() {
    if (!dir) return { available: false, path: '', error: '未找到 emobile-cli 目录：请安装或在配置里设置 emobileCliPath（也可设 EMOBILE_CLI_PATH 环境变量）' }
    return { available: true, path: dir, error: '' }
  }

  async function load() {
    if (state.mods) return state.mods
    if (!dir) throw new Error('未找到 emobile-cli 目录')
    if (state.loaded) return state.loaded
    state.loaded = (async () => {
      const url = (rel) => pathToFileURL(join(dir, rel)).href
      const [liveMod, sendMod, sessionviewMod, namesMod, employeesMod, historyMod, queryMod, mentionsMod, credsMod, mediaMod, replyMod, uploadMod, searchMod, recallMod, forwardMod, peopleMod, flowMod, watchMod] = await Promise.all([
        import(url('lib/live.mjs')),
        import(url('lib/send.mjs')),
        import(url('lib/sessionview.mjs')),
        import(url('lib/names.mjs')),
        import(url('lib/employees.mjs')),
        import(url('lib/history.mjs')),
        import(url('lib/query.mjs')),
        import(url('lib/mentions.mjs')),
        import(url('lib/creds.mjs')),
        import(url('lib/media.mjs')),
        import(url('lib/reply.mjs')),
        import(url('lib/upload.mjs')),
        import(url('lib/search.mjs')),
        import(url('lib/recall.mjs')),
        import(url('lib/forward.mjs')),
        import(url('lib/people.mjs')),
        import(url('lib/flow.mjs')),
        import(url('lib/watch.mjs')),
      ])
      const mods = {
        LiveIM: liveMod.LiveIM,
        sendChat: sendMod.sendChat,
        myDisplayName: sendMod.myDisplayName,
        buildSessionView: sessionviewMod.buildSessionView,
        findTarget: sessionviewMod.findTarget,
        probeGroup: sessionviewMod.probeGroup,
        probeSingleChat: sessionviewMod.probeSingleChat,
        buildNameIndex: namesMod.buildNameIndex,
        getEmployees: employeesMod.getEmployees,
        fetchHistory: historyMod.fetchHistory,
        toJsonMessage: queryMod.toJsonMessage,
        autoResolveFromText: mentionsMod.autoResolveFromText,
        resolveMentions: mentionsMod.resolveMentions,
        buildMentionContent: mentionsMod.buildMentionContent,
        fetchGroupMembers: mentionsMod.fetchGroupMembers,
        sendImageTo: sendMod.sendImageTo,
        sendFileTo: sendMod.sendFileTo,
        uploadFile: uploadMod.uploadFile,
        imageSize: uploadMod.imageSize,
        mimeOf: uploadMod.mimeOf,
        downloadFile: mediaMod.downloadFile,
        getCreds: credsMod.getCreds,
        findByMsgId: replyMod.findByMsgId,
        buildReplyInfo: replyMod.buildReplyInfo,
        searchMessagesServer: searchMod.searchMessagesServer,
        recallGroupMessage: recallMod.recallGroupMessage,
        forwardOneByOne: forwardMod.forwardOneByOne,
        buildPeopleIndex: peopleMod.buildPeopleIndex,
        searchPeople: peopleMod.searchPeople,
        searchPeopleOnline: peopleMod.searchPeopleOnline,
        listFlows: flowMod.listFlows,
        countFlows: flowMod.countFlows,
        getFlowDetail: flowMod.getFlowDetail,
        flowPageUrl: flowMod.flowPageUrl,
        fmtFlowRow: flowMod.fmtFlowRow,
        pollWatchOnce: watchMod.pollOnce,
        drainUnsolicited: watchMod.drainUnsolicited,
        watchDefaults: watchMod.DEFAULTS,
        watchSilentLog: watchMod.silentLog,
      }
      state.mods = mods
      state.live = new mods.LiveIM({ onInvalidate: () => { state.viewCache = null } })
      return mods
    })()
    try {
      return await state.loaded
    } catch (error) {
      state.loaded = null
      state.mods = null
      state.live = null
      throw new Error('加载 emobile-cli 失败（' + dir + '）：' + String(error?.message || error))
    }
  }

  function liveIM() {
    if (!state.live) throw new Error('emobile-cli 尚未加载')
    return state.live
  }

  async function ensureView(force = false) {
    const mods = await load()
    const bridgeLive = liveIM()
    const fresh = state.viewCache && state.viewCache.builtAt && (Date.now() - state.viewCache.builtAt) < 120000
      && state.viewCache.im === bridgeLive.current && bridgeLive.current?.alive
    if (!force && fresh) return state.viewCache
    const built = await bridgeLive.with(async (c) => {
      const list = (await c.sessions()).list
      const myName = mods.myDisplayName(list, c.uid)
      const ni = await mods.buildNameIndex(c, { myName })
      const view = await mods.buildSessionView(c, list, ni.index)
      return { im: c, list, view }
    })
    state.viewCache = { ...built, builtAt: Date.now() }
    return state.viewCache
  }

  function targetInfo(v) {
    return {
      key: v.key,
      name: v.title || v.key,
      kind: v.cls?.kind === 'group' ? 'group' : 'private',
      canSend: v.cls?.canSend !== false,
    }
  }

  async function locate(key, { probe = true } = {}) {
    const mods = await load()
    const k = String(key ?? '').trim()
    if (!k || k === '0') throw new Error('会话 key 无效：单聊用 uid:<uid>，群聊用 group_id')
    let info = await ensureView()
    let v = mods.findTarget(info.view, k)
    if (!v) {
      info = await ensureView(true)
      v = mods.findTarget(info.view, k)
    }
    if (!v && probe) {
      if (k.startsWith('uid:')) {
        const uid = k.slice(4)
        if (/^\d{15,}$/.test(uid)) v = await liveIM().with((c) => mods.probeSingleChat(c, uid)).catch(() => null)
      } else if (/^\d{10,}$/.test(k)) {
        v = await liveIM().with((c) => mods.probeGroup(c, k)).catch(() => null)
      }
    }
    if (!v) throw new Error('未找到会话 ' + k + '（单聊用 uid:<uid>，群聊用 group_id；可先用 emobile_list_sessions 确认）')
    return { v, info }
  }

  function parseMessageJson(raw) {
    try { return raw && typeof raw.msg === 'string' ? JSON.parse(raw.msg) : null } catch { return null }
  }

  function extractAttachments(json) {
    const out = []
    if (!json || !Array.isArray(json.dt)) return out
    for (const el of json.dt) {
      if (!el || typeof el !== 'object') continue
      if (el.img && el.img.src) {
        out.push({ kind: 'image', fileid: String(el.img.src), name: String(el.img.nm || '图片'), size: Number(el.img.s) || 0, width: Number(el.img.w) || 0, height: Number(el.img.h) || 0 })
      } else if (el.file && (el.file.src || el.file.id)) {
        out.push({ kind: 'file', fileid: String(el.file.src || el.file.id), name: String(el.file.nm || '文件'), size: Number(el.file.s) || 0 })
      } else if (el.media && el.media.src) {
        out.push({ kind: 'video', fileid: String(el.media.src), name: String(el.media.nm || '视频'), size: Number(el.media.s) || 0, thumb: String(el.media.thumb || '') })
      } else if (el.audio || el.voice) {
        const audio = el.audio || el.voice
        if (audio && audio.src) out.push({ kind: 'audio', fileid: String(audio.src), name: '语音', size: Number(audio.s) || 0 })
      }
    }
    return out
  }

  function textOnlyOf(json) {
    if (!json || !Array.isArray(json.dt)) return ''
    const parts = []
    for (const el of json.dt) {
      if (!el || !el.txt) continue
      let text = typeof el.txt.v === 'string' ? el.txt.v : ''
      if (Array.isArray(el.txt.aus)) {
        for (const aus of el.txt.aus) {
          if (aus && aus.id && aus.nm) {
            text = text.split(':@' + aus.id + ';').join('@' + aus.nm + ' ').split('@' + aus.id).join('@' + aus.nm + ' ')
          }
        }
      }
      if (text.trim()) parts.push(text)
    }
    return parts.join(' ').replace(/[ \t]+/g, ' ').trim()
  }

  async function normalizeMessages(rawMessages, options = {}) {
    const mods = await load()
    const truncate = options.truncate !== false
    const im = await liveIM().ensure()
    const myUid = String(im.c.uid)
    const uids = [...new Set(rawMessages.map((m) => String(m.from_uid ?? '')).filter((u) => u && u !== myUid && /^\d{15,}$/.test(u)))]
    let employees = new Map()
    if (uids.length) {
      try { employees = await mods.getEmployees(uids) } catch {}
    }
    const out = []
    for (const m of rawMessages) {
      const from = String(m.from_uid ?? '')
      const mine = from === myUid
      const sender = mine ? '我' : (employees.get(from)?.name || ('uid ' + from.slice(0, 8) + '…'))
      let j
      try { j = mods.toJsonMessage(m, { myUid, sender }) } catch { continue }
      const msgid = String(j.msgid ?? m.ser_msgid ?? '')
      const ts = Number(j.msgtime ?? m.msgtime) || 0
      if (!msgid || !ts) continue
      const content = String(j.content ?? '')
      const json = parseMessageJson(m)
      const attachments = extractAttachments(json)
      out.push({
        msgid,
        ts,
        time: String(j.time ?? ''),
        sender,
        mine,
        kind: String(j.kind ?? ''),
        content: truncate && content.length > 1200 ? content.slice(0, 1200) + '…（已截断）' : content,
        ...(attachments.length ? { attachments, text: textOnlyOf(json) } : {}),
        ...(j.reply_to_msgid ? { replyToMsgid: String(j.reply_to_msgid) } : {}),
      })
    }
    return out
  }

  function parseTitlePreview(rawTitle, myUid) {
    try {
      const parsed = JSON.parse(String(rawTitle || '{}'))
      const first = Array.isArray(parsed.dt) ? parsed.dt[0] || {} : {}
      let preview = ''
      if (first && first.txt && typeof first.txt.v === 'string') preview = first.txt.v.replace(/:@\d+;/g, '@').replace(/\s+/g, ' ').trim()
      else if (first && first.img) preview = '[图片]'
      else if (first && first.file) preview = '[文件]'
      else if (first && first.media) preview = '[视频]'
      else if (typeof parsed.des === 'string' && parsed.des.trim()) preview = parsed.des.trim()
      const sender = String(parsed.suid ?? '') === myUid ? '我' : (typeof parsed.sname === 'string' ? parsed.sname : '')
      return { preview, sender }
    } catch {
      return { preview: '', sender: '' }
    }
  }

  async function listSessions(options = {}) {
    const info = await ensureView(options.force !== false)
    const im = await liveIM().ensure()
    const myUid = String(im.c.uid)
    const sessions = info.view.map((v) => {
      const raw = v.session || {}
      const parsed = parseTitlePreview(raw.title, myUid)
      const clsKind = v.cls?.kind
      const kind = clsKind === 'group' ? 'group'
        : clsKind === 'service' ? 'service'
          : clsKind === 'system' ? 'notice'
            : (clsKind === 'single' ? 'private' : 'notice')
      const readable = Boolean(v.key) && kind !== 'notice'
      const sessionId = String(v.session_id ?? raw.session_id ?? '')
      return {
        key: readable ? v.key : null,
        rowId: readable ? v.key : 'notice:' + sessionId,
        sessionId,
        name: v.title || (v.key ?? ''),
        kind,
        readable,
        lastActivity: Number(v.update_tm) || 0,
        unread: Number(v.unread) || 0,
        pinned: v.pinned === true,
        muted: v.muted === true,
        departed: v.departed === true,
        canSend: readable && v.cls?.canSend !== false,
        preview: parsed.preview,
        previewSender: parsed.sender,
        lastMsgid: String(raw.last_msgid ?? ''),
      }
    })
    const shown = sessions.filter((s) => !(s.kind === 'notice' && !s.preview && !s.lastActivity))
    shown.sort((a, b) => (Number(b.readable) - Number(a.readable)) || (Number(b.pinned) - Number(a.pinned)) || ((b.lastActivity || 0) - (a.lastActivity || 0)))
    return { sessions: shown, myUid }
  }

  async function fetchChat(options = {}) {
    const mods = await load()
    const key = String(options.key ?? '').trim()
    if (!key) throw new Error('缺少会话 key')
    const { v } = await locate(key)
    const limit = Math.max(1, Math.min(100, Number(options.maxNum) || 40))
    const sinceSec = Number(options.sinceSec)
    const incremental = Number.isFinite(sinceSec) && sinceSec > 0
    const older = typeof options.beforeMsgid === 'string' && options.beforeMsgid !== ''
    const res = await liveIM().with((c) => mods.fetchHistory(c, v.session, {
      ...(incremental ? { sinceSec } : {}),
      ...(older ? { beforeMsgid: options.beforeMsgid } : {}),
      maxNum: limit,
      maxPages: 1,
      fromNewest: !older,
      kind: v.cls.kind,
    }))
    if (res.error) throw new Error(String(res.error))
    if (res.skipped) return { ok: true, target: targetInfo(v), messages: [], hasMore: false, skipped: String(res.skipped) }
    const messages = await normalizeMessages(res.messages || [], { truncate: false })
    const hasMore = incremental ? false : (messages.length >= limit)
    return { ok: true, target: targetInfo(v), messages, hasMore }
  }

  async function describe(key) {
    const { v } = await locate(key)
    return targetInfo(v)
  }

  async function fetchSince(key, sinceSec, options = {}) {
    const mods = await load()
    const { v } = await locate(key)
    const maxPages = Math.max(1, Math.min(80, Number(options.maxPages) || 30))
    const untilSec = Math.floor(Date.now() / 1000)
    const res = await liveIM().with((c) => mods.fetchHistory(c, v.session, {
      sinceSec,
      untilSec,
      maxNum: 100,
      maxPages,
      fromNewest: true,
      kind: v.cls.kind,
    }))
    if (res.error) return { ok: false, error: String(res.error), target: targetInfo(v) }
    if (res.skipped) return { ok: true, skipped: String(res.skipped), messages: [], scanComplete: true, target: targetInfo(v) }
    const messages = await normalizeMessages(res.messages || [])
    return { ok: true, target: targetInfo(v), messages, scanComplete: res.scanComplete !== false }
  }

  async function sendText(key, text, idempotencyKey, options = {}) {
    const mods = await load()
    const { v, info } = await locate(key)
    if (v.cls?.canSend === false) throw new Error('该会话不支持发送（' + (v.cls?.label || v.cls?.kind || '未知类型') + '）')
    const im = await liveIM().ensure()
    let bodyText = String(text)
    let aus = null
    const isGroup = v.cls?.kind === 'group'
    if (isGroup && Array.isArray(options.mentions) && options.mentions.length) {
      try {
        aus = await liveIM().with((c) => mods.resolveMentions(c, String(v.session.group_id), options.mentions))
        if (aus && aus.length) bodyText = mods.buildMentionContent(bodyText, aus).v
        else aus = null
      } catch (error) {
        throw new Error('@提及解析失败：' + String(error?.message || error))
      }
    } else if (isGroup && bodyText.includes('@')) {
      try {
        const auto = await liveIM().with((c) => mods.autoResolveFromText(c, String(v.session.group_id), bodyText))
        if (auto && Array.isArray(auto.aus) && auto.aus.length) {
          aus = auto.aus
          bodyText = auto.v
        }
      } catch {}
    }
    let reply = null
    if (options.replyToMsgid) {
      const mode = options.replyMode === 'quote' ? 'quote' : 'reply'
      try {
        const target = await liveIM().with((c) => mods.findByMsgId(c, v.session, String(options.replyToMsgid), { kind: v.cls.kind }))
        reply = { mode, info: mods.buildReplyInfo(target, { mode }) }
      } catch (error) {
        throw new Error((mode === 'quote' ? '引用' : '回复') + '解析失败：' + String(error?.message || error))
      }
    }
    const senderName = mods.myDisplayName(info.list, im.c.uid)
    const route = isGroup
      ? { isGroup: true, groupId: String(v.session.group_id ?? '0'), senderName }
      : { isGroup: false, toCid: String(v.peer?.cid ?? ''), toUid: String(v.peer?.uid ?? ''), senderName }
    if (!isGroup && (!route.toCid || !route.toUid)) throw new Error('该会话缺少可用的对端信息，无法发送')
    const res = await mods.sendChat(im, route, { text: bodyText, aus, ...(reply ? { reply } : {}) }, { idempotencyKey })
    return {
      sent: res.skipped !== true,
      skipped: res.skipped === true,
      cliMsgId: String(res.cliMsgId ?? res.record?.cliMsgId ?? ''),
      ret: String(res.ret ?? res.record?.ret ?? ''),
      mentions: Array.isArray(aus) ? aus.map((x) => x.nm) : [],
    }
  }

  async function groupMembers(key) {
    const mods = await load()
    const { v } = await locate(key)
    if (v.cls?.kind !== 'group') return []
    const members = await liveIM().with((c) => mods.fetchGroupMembers(c, String(v.session.group_id ?? '0')))
    const uids = members.map((m) => m.uid).filter((u) => /^\d{15,}$/.test(u))
    let employees = new Map()
    if (uids.length) {
      try { employees = await mods.getEmployees(uids) } catch {}
    }
    return members
      .map((m) => ({ uid: m.uid, name: employees.get(m.uid)?.name || ('成员 ' + String(m.uid).slice(-4)), role: m.roleType || '' }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh-CN'))
  }

  async function downloadMedia(options = {}) {
    const mods = await load()
    const fileid = String(options.fileid ?? '').trim()
    if (!/^\d{5,}$/.test(fileid)) throw new Error('fileid 无效')
    const { v } = await locate(String(options.key ?? ''))
    const ctx = {}
    if (options.msgid) ctx.msgid = String(options.msgid)
    if (v.cls?.kind === 'group') ctx.groupId = String(v.session.group_id ?? '0')
    else { ctx.cid = String(v.peer?.cid ?? ''); ctx.uid = String(v.peer?.uid ?? '') }
    let sid
    try { sid = (await mods.getCreds()).sid } catch {}
    const got = await mods.downloadFile(fileid, { format: options.thumb ? 'small' : '', sid, ...ctx })
    return { buf: got.buf, mime: got.mime, size: got.size }
  }

  async function sendMedia(options = {}) {
    const mods = await load()
    const { v, info } = await locate(String(options.key ?? ''))
    if (v.cls?.canSend === false) throw new Error('该会话不支持发送（' + (v.cls?.label || v.cls?.kind || '未知类型') + '）')
    const im = await liveIM().ensure()
    const senderName = mods.myDisplayName(info.list, im.c.uid)
    const isGroup = v.cls?.kind === 'group'
    const target = {
      isGroup,
      groupId: String(v.session.group_id ?? '0'),
      toCid: String(v.peer?.cid ?? ''),
      toUid: String(v.peer?.uid ?? ''),
      senderName,
    }
    if (!isGroup && (!target.toCid || !target.toUid)) throw new Error('该会话缺少可用的对端信息，无法发送')
    const buf = options.buf
    const name = String(options.name || 'file')
    const mime = mods.mimeOf(name) || 'application/octet-stream'
    const isImage = /^image\//i.test(mime) || /\.(png|jpe?g|gif|bmp|webp)$/i.test(name)
    const fileObj = await mods.uploadFile(buf, { name, mime })
    const res = isImage
      ? await mods.sendImageTo(im, target, fileObj, { dims: mods.imageSize(buf) ?? undefined, idempotencyKey: options.idempotencyKey })
      : await mods.sendFileTo(im, target, fileObj, { idempotencyKey: options.idempotencyKey })
    return {
      sent: res.skipped !== true,
      skipped: res.skipped === true,
      fileid: String(fileObj.fileid ?? ''),
      kind: isImage ? 'image' : 'file',
      type: String(fileObj.type || mime),
    }
  }

  async function searchMessages(options = {}) {
    const mods = await load()
    const keyword = String(options.keyword ?? '').trim()
    if (!keyword) throw new Error('搜索关键词不能为空')
    const days = Math.max(1, Math.min(365, Number(options.days) || 30))
    const limit = Math.max(1, Math.min(100, Number(options.limit) || 50))
    const now = Math.floor(Date.now() / 1000)
    const since = Number(options.sinceSec) || Math.max(0, now - days * 86400)
    const until = now
    let targets
    if (options.key) {
      const { v } = await locate(String(options.key))
      if (v.cls?.kind === 'system') return { hits: [], total: 0, scanned: 0, skipped: 1 }
      targets = [v]
    } else {
      const listed = await listSessions({ force: true })
      const keys = new Set(listed.sessions.filter((s) => s.readable).slice(0, Math.max(1, Math.min(40, Number(options.sessions) || 24))).map((s) => s.key))
      const view = (await ensureView(false)).view
      targets = view.filter((v) => keys.has(v.key) && v.cls?.kind !== 'system')
    }
    const im = await liveIM().ensure()
    const myUid = String(im.c.uid)
    const hits = []
    const skipped = []
    const queue = [...targets]
    const worker = async () => {
      while (queue.length) {
        const v = queue.shift()
        if (!v) break
        const scope = v.cls?.kind === 'group'
          ? { groupId: String(v.session.group_id ?? '0') }
          : (v.peer?.uid ? { tUser: { cid: String(v.peer.cid), uid: String(v.peer.uid) } } : null)
        if (!scope) { skipped.push(v.title || v.key); continue }
        try {
          const res = await mods.searchMessagesServer(im, { keyword, ...scope, since, until, pageSize: 100, maxPages: 3 })
          if (res.error) { skipped.push(v.title || v.key); continue }
          for (const item of res.items || []) {
            hits.push({
              key: v.key,
              name: v.title || v.key,
              kind: v.cls?.kind === 'group' ? 'group' : 'private',
              msgid: String(item.msgId ?? item.msgid ?? ''),
              ts: Number(item.sendTime) || 0,
              sender: String(item.senderName ?? ''),
              content: String(item.content ?? '').slice(0, 300),
              mine: String(item.sender?.uid ?? '') === myUid && String(item.sender?.uid ?? '') !== '',
            })
          }
        } catch (error) {
          skipped.push(v.title || v.key)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(6, queue.length || 1) }, () => worker()))
    hits.sort((a, b) => b.ts - a.ts)
    return { hits: hits.slice(0, limit), total: hits.length, scanned: targets.length, skipped }
  }

  async function recallMessage(options = {}) {
    const mods = await load()
    const { v, info } = await locate(String(options.key ?? ''))
    if (v.cls?.kind !== 'group') throw new Error('仅支持撤回群聊消息')
    const msgid = String(options.msgid ?? '').trim()
    if (!msgid) throw new Error('缺少 msgid')
    const im = await liveIM().ensure()
    const operatorName = mods.myDisplayName(info.list, im.c.uid) || '我'
    const res = await liveIM().with((c) => mods.recallGroupMessage(c, {
      groupId: String(v.session.group_id ?? '0'),
      msgid,
      operatorName,
      myCid: String(im.c.cid),
      myUid: String(im.c.uid),
    }))
    if (!res || res.recalled !== true) throw new Error('撤回失败：' + String(res?.error || '未知错误'))
    return { recalled: true }
  }

  async function forwardMessage(options = {}) {
    const mods = await load()
    const from = await locate(String(options.fromKey ?? ''))
    const to = await locate(String(options.toKey ?? ''))
    if (!from.v.key || from.v.cls?.kind === 'system') throw new Error('源会话不可读，不能转发')
    if (to.v.cls?.canSend === false) throw new Error('目标会话不支持发送')
    const msgid = String(options.msgid ?? '').trim()
    if (!msgid) throw new Error('缺少 msgid')
    const im = await liveIM().ensure()
    const raw = await liveIM().with((c) => mods.findByMsgId(c, from.v.session, msgid, { kind: from.v.cls.kind, maxPages: 5 }))
    const target = to.v.cls?.kind === 'group'
      ? { isGroup: true, group_id: String(to.v.session.group_id ?? '0') }
      : { isGroup: false, peer_cid: String(to.v.peer?.cid ?? ''), peer_uid: String(to.v.peer?.uid ?? '') }
    if (!target.isGroup && (!target.peer_cid || !target.peer_uid)) throw new Error('目标会话缺少可用的对端信息')
    const senderName = mods.myDisplayName(to.info.list, im.c.uid)
    const out = await mods.forwardOneByOne(im, target, [raw], { senderName, myUid: String(im.c.uid) })
    if (!out || !out.length) throw new Error('转发失败')
    return { forwarded: true, content: String(out[0].content ?? '').slice(0, 200) }
  }

  async function searchContacts(options = {}) {
    const mods = await load()
    const keyword = String(options.keyword ?? '').trim()
    if (!keyword) return { people: [], online: false, indexStats: null, note: '' }
    const limit = Math.max(1, Math.min(50, Number(options.limit) || 20))
    const im = liveIM()
    const idx = await im.with((c) => mods.buildPeopleIndex(c))
    const norm = (p) => ({
      uid: String(p.uid || ''),
      key: p.key || ('uid:' + String(p.uid || '')),
      name: p.name || '',
      position: p.position || '',
      department: p.department || '',
      subCompany: p.subCompany || '',
      match: p.匹配 || p.match || '',
      hasSession: Boolean(p.在会话列表 ?? p.hasSession),
      groups: Number(p.共同群数 ?? (Array.isArray(p.groups) ? p.groups.length : 0)) || 0,
      nameHit: /姓名(完全匹配|包含)/.test(String(p.匹配 || p.match || '')),
      source: p.source || 'local',
    })
    const local = mods.searchPeople(idx, keyword, { limit }).map(norm)
    let online = []
    const wantOnline = options.online === true || !local.some((p) => p.nameHit)
    if (wantOnline) {
      try {
        const res = await im.with((c) => mods.searchPeopleOnline(c, keyword, { limit }))
        const have = new Set(local.map((p) => p.uid))
        online = (res.hits || []).filter((p) => !have.has(String(p.uid || ''))).map((p) => ({ ...norm(p), source: 'online' }))
      } catch (error) { /* online search is best-effort */ }
    }
    return {
      people: [...local, ...online].slice(0, limit),
      online: online.length > 0,
      indexStats: { people: idx.stats?.people || 0, cached: idx.cached === true },
      note: idx.cached === true ? '' : '首次建立同事索引可能耗时较长（约十几秒）',
    }
  }

  async function listFlows(options = {}) {
    const mods = await load()
    const kind = ['todo', 'done', 'mine', 'all'].includes(options.kind) ? options.kind : 'todo'
    const page = Math.max(1, Math.floor(Number(options.page) || 1))
    const limit = Math.max(1, Math.min(50, Math.floor(Number(options.limit) || 20)))
    const keyword = String(options.keyword ?? '').trim()
    const normalize = (rows, emps) => rows.map((row) => {
      const f = mods.fmtFlowRow(row)
      const creatorCode = String(row.creater ?? '')
      const creator = emps?.get(creatorCode)?.name || row.creatorcode || f.who || ''
      return {
        requestId: f.requestId,
        title: f.title,
        node: f.node,
        creator,
        creatorCode,
        time: f.time,
        overdue: f.overdue,
        template: row.workflowname || '',
        url: f.requestId ? mods.flowPageUrl(f.requestId) : '',
      }
    })
    let rows = []
    let hasMore = false
    let scannedPages = 0
    const maxPages = keyword ? 5 : 1
    const seen = new Set()
    for (let p = page; p < page + maxPages; p++) {
      const result = await mods.listFlows(kind, { page: p, pageSize: 20 })
      scannedPages++
      hasMore = result.hasMore === true
      const part = result.rows || []
      const hit = keyword ? part.filter((row) => String(row.requestnameTitle || row.requestname || '').toLowerCase().includes(keyword.toLowerCase())) : part
      for (const row of hit) {
        const id = String(row.requestid ?? '')
        if (id && seen.has(id)) continue
        if (id) seen.add(id)
        rows.push(row)
      }
      if (!hasMore || rows.length >= limit || (!keyword && part.length === 0)) break
    }
    rows = rows.slice(0, limit)
    const codes = [...new Set(rows.map((row) => String(row.creater ?? '')).filter(Boolean))]
    let emps = null
    if (codes.length) {
      try { emps = await mods.getEmployees(codes) } catch (error) { emps = null }
    }
    let total = 0
    try { total = await mods.countFlows(kind) } catch (error) { total = 0 }
    return {
      kind, page, hasMore, total, scannedPages,
      rows: normalize(rows, emps),
      kinds: { todo: '待办', done: '已办', mine: '我发起的', all: '全部' },
    }
  }

  async function getFlowDetail(requestId) {
    const mods = await load()
    const rid = String(requestId ?? '').trim()
    const info = await mods.getFlowDetail(rid)
    return {
      requestId: String(info.requestId || rid),
      title: info.requestName || '',
      status: info.statusName || '',
      currentNode: info.currentNodeName || '',
      template: info.workflowName || '',
      type: info.workflowTypeName || '',
      creator: info.creatorName || '',
      creatorJob: info.creatorJobName || '',
      creatorDept: info.creatorDeptName || '',
      creatorCompany: info.creatorSubComName || '',
      submittedAt: info.creatorDatetimeFormat || '',
      url: mods.flowPageUrl(info.requestId || rid),
    }
  }

  async function pollNewMessages(watchState, options = {}) {
    const mods = await load()
    const im = liveIM()
    return im.with(async (c) => {
      try { mods.drainUnsolicited(c, watchState, mods.watchSilentLog) } catch (error) { /* unsolicited frames are best-effort */ }
      const cfg = { ...mods.watchDefaults, ...(options.cfg || {}) }
      return mods.pollWatchOnce({ im: c, state: watchState, cfg, log: mods.watchSilentLog, deps: options.deps || {} })
    })
  }

  function dispose() {
    state.disposed = true
    try { state.live?.close() } catch {}
    state.live = null
    state.mods = null
    state.loaded = null
    state.viewCache = null
  }

  return { dir, status, describe, listSessions, fetchChat, fetchSince, sendText, sendMedia, downloadMedia, groupMembers, searchMessages, recallMessage, forwardMessage, searchContacts, listFlows, getFlowDetail, pollNewMessages, dispose }
}
