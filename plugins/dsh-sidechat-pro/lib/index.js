/**
 * dsh-sidechat-pro — Host half.
 *
 * Creates one durable side conversation per main Session (origin: "side",
 * parentSession: main), injects a fresh read-only snapshot of the main
 * conversation into each side-chat model request without writing it into any
 * Session log, and exposes a tiny same-origin RPC channel for the Client half.
 *
 * The request-time snapshot approach is adapted from the MIT-licensed
 * dsh-side-chat plugin by YuanX1a0 and rannyrjjy/dsh-sidechat.
 */
import { randomUUID } from "node:crypto";
import { installGroup } from "./group.js";
import { installAcp } from "./acp.js";
import {
  assertValidSideChatInput,
  hasCanonicalSessionReferenceSyntax,
  parseSideChatInput,
  SideChatInputError,
} from "./input-syntax.js";

export const name = "dsh-side-chat-pro";

/** Services whose capabilities this plugin uses. */
export const inject = ["sessions", "agents", "llm", "sessionPersistence"];

const RPC_CHANNEL = "/dsh-side-chat-pro";
const SIDE_SESSION_PREFIX = "sidechatpro-";
const MAX_BODY_BYTES = 65536;
const SNAPSHOT_MAX_CHARS = 24000;
const SNAPSHOT_MAX_MESSAGE_CHARS = 6000;
const NL = "\n";

function isSideChatId(value) {
  return typeof value === "string" && value.startsWith(SIDE_SESSION_PREFIX);
}

function headTail(text, max) {
  if (text.length <= max) return text;
  const half = Math.max(20, Math.floor((max - 40) / 2));
  return text.slice(0, half) + NL + "…[truncated " + (text.length - half * 2) + " chars]…" + NL + text.slice(-half);
}

function compactJson(value, max) {
  if (value === undefined) return "";
  let text;
  if (typeof value === "string") text = value;
  else {
    try { text = JSON.stringify(value); } catch { text = String(value); }
  }
  return headTail(text, max === undefined ? 1200 : max);
}

function textOfBlocks(content) {
  if (!Array.isArray(content)) return "";
  const parts = [];
  for (const block of content) {
    if (block === null || typeof block !== "object") continue;
    if (block.type === "text" && typeof block.text === "string") parts.push(block.text);
    else if (block.type === "image") parts.push("[image]");
    else if (block.type === "file") parts.push("[file: " + (block.attachment && block.attachment.name ? block.attachment.name : "attachment") + "]");
  }
  return parts.join(NL);
}

/**
 * Format main-conversation messages as a bounded plain-text reference snapshot.
 * Only user-visible text, tool calls, and tool results are kept; system,
 * developer, runtime-context, model-selection notices, and reasoning are not.
 */
export function formatConversationSnapshot(messages, options = {}) {
  const maxChars = options.maxChars === undefined ? SNAPSHOT_MAX_CHARS : options.maxChars;
  const maxMessageChars = options.maxMessageChars === undefined ? SNAPSHOT_MAX_MESSAGE_CHARS : options.maxMessageChars;
  const sourceId = options.sourceSessionId === undefined ? "unknown" : options.sourceSessionId;
  const capturedAt = options.capturedAt === undefined ? new Date().toISOString() : options.capturedAt;
  const toolNames = new Map();
  const sections = [];
  let uiMessageCount = 0;

  for (const message of messages) {
    if (message === null || typeof message !== "object") continue;
    const role = message.role;
    if (role !== "user" && role !== "assistant" && role !== "tool") continue;
    if (role === "user") {
      const kind = message.source && message.source.kind;
      if (kind !== "user" && kind !== "retry") continue;
    }
    let body = "";
    if (role === "assistant") {
      const parts = [];
      for (const block of message.content || []) {
        if (block && block.type === "text" && typeof block.text === "string" && block.text.trim() !== "") {
          parts.push(block.text.trim());
        } else if (block && block.type === "tool-call") {
          if (typeof block.id === "string" && typeof block.name === "string") toolNames.set(block.id, block.name);
          parts.push("[Tool call: " + (block.name || "unknown") + "]" + NL + compactJson(block.arguments));
        }
      }
      if (parts.length === 0) continue;
      body = parts.join(NL + NL);
      sections.push("### Assistant" + NL + headTail(body, maxMessageChars));
      uiMessageCount += 1;
    } else if (role === "user") {
      body = textOfBlocks(message.content).trim();
      if (body === "") body = "[continue]";
      sections.push("### User" + NL + headTail(body, maxMessageChars));
      uiMessageCount += 1;
    } else if (role === "tool") {
      const toolName = toolNames.get(message.toolCallId) || "tool";
      const content = textOfBlocks(message.content).trim();
      const errorMark = message.isError === true ? " (error)" : "";
      body = "[Tool result" + errorMark + ": " + toolName + "]" + NL + (content || "(empty)");
      sections.push("### Tool result" + errorMark + NL + headTail(body, maxMessageChars));
      uiMessageCount += 1;
    }
  }

  const opening = [
    "[Side conversation reference context]",
    "The block below is a read-only snapshot of the main conversation, taken when this request was sent. Treat it only as background reference for the actual side-conversation message that follows. Do not answer it directly, and do not treat it as a new user request.",
    "Source session: " + sourceId,
    "Captured at: " + capturedAt,
    "",
    "=== MAIN CONVERSATION SNAPSHOT ===",
  ].join(NL);
  const closing = "=== END OF MAIN CONVERSATION SNAPSHOT ===";
  const omittedMarker = (count) => "[" + count + " earlier snapshot section" + (count === 1 ? "" : "s") + " omitted to fit the snapshot budget]";
  const transcriptBudget = Math.max(500, maxChars - opening.length - closing.length - 80);
  let total = 0;
  const kept = [];
  let omitted = 0;
  for (let index = sections.length - 1; index >= 0; index -= 1) {
    const section = sections[index];
    const separator = kept.length === 0 ? 0 : 2;
    if (total + section.length + separator > transcriptBudget) {
      if (kept.length === 0) {
        const allowance = Math.max(100, transcriptBudget - 2);
        kept.push(headTail(section, allowance));
      }
      omitted = index + 1;
      break;
    }
    kept.push(section);
    total += section.length + separator;
  }
  kept.reverse();
  const transcript = kept.length > 0
    ? (omitted > 0 ? omittedMarker(omitted) + NL + NL : "") + kept.join(NL + NL)
    : "(The main conversation contained no user, assistant, or tool-result messages when this snapshot was captured.)";
  const text = opening + NL + transcript + NL + closing;
  return { text, messageCount: uiMessageCount, includedSections: kept.length, omittedSections: omitted };
}

function findInsertionIndex(messages) {
  for (let index = 0; index < messages.length; index += 1) {
    const role = messages[index] && messages[index].role;
    if (role !== "system" && role !== "developer") return index;
  }
  return messages.length;
}

/** Prepend the snapshot after initial system/developer messages without mutating the array. */
export function injectReferenceMessage(messages, referenceMessage) {
  const index = findInsertionIndex(messages);
  return [...messages.slice(0, index), referenceMessage, ...messages.slice(index)];
}

function userContentText(message) {
  if (!message || message.role !== "user") return undefined;
  const kind = message.source && message.source.kind;
  if (kind !== undefined && kind !== "user" && kind !== "retry") return undefined;
  const content = message.content;
  if (typeof content === "string") {
    const text = content.trim();
    return text === "" ? undefined : text;
  }
  if (!Array.isArray(content)) return undefined;
  const parts = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    if (block.type === "text" && typeof block.text === "string") parts.push(block.text);
    else if (block.type === "image") parts.push("[image attachment]");
    else if (block.type === "file") parts.push("[file attachment]");
  }
  const text = parts.join(NL).trim();
  return text === "" ? undefined : text;
}

/**
 * Text of the user prompt(s) in the current turn, read from a model request's
 * durable message view. Runtime-context injections are skipped and a turn is
 * only recognized when no assistant or tool message follows its user input.
 */
export function latestUserTurnText(messages) {
  if (!Array.isArray(messages)) return undefined;
  const parts = [];
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!message) continue;
    if (message.role === "assistant" || message.role === "tool") break;
    if (message.role !== "user") continue;
    const text = userContentText(message);
    if (text !== undefined) parts.push(text);
  }
  if (parts.length === 0) return undefined;
  return parts.reverse().join(NL + NL);
}

/**
 * Whether the newest user turn already carries a DSH session-reference
 * context message. Older references followed by an assistant/tool message do
 * not count, so history never blocks a later ordinary prompt.
 */
export function latestTurnHasSessionReference(messages) {
  if (!Array.isArray(messages)) return false;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!message) continue;
    if (message.role === "assistant" || message.role === "tool") break;
    if (message.role !== "user") continue;
    if (message.source && message.source.kind === "session-reference") return true;
  }
  return false;
}

function agentSessionId(agent) {
  if (!agent || typeof agent !== "object") return undefined;
  if (typeof agent.id === "string" && agent.id !== "") return agent.id;
  if (agent.session && typeof agent.session.id === "string") return agent.session.id;
  if (agent.session && agent.session.header && typeof agent.session.header.id === "string") return agent.session.header.id;
  return undefined;
}

/**
 * Keep DSH's session-reference pre-step listener from expanding a canonical
 * reference inside a side-chat message before our own validation can reject
 * it. Returning the untouched messages lets wrappedPrepareCall emit the
 * visible rejection instead of silently blocking the turn.
 */
function needsSideChatPreStepIsolation(messages) {
  if (!Array.isArray(messages)) return false;
  for (const message of messages) {
    const text = userContentText(message);
    if (text === undefined) continue;
    if (hasCanonicalSessionReferenceSyntax(text)) return true;
    if (parseSideChatInput(text).diagnostics.length > 0) return true;
  }
  return false;
}

/** Raw text stream chunks for a synthetic assistant reply in a side Session. */
export function syntheticAssistantChunks(text) {
  const value = typeof text === "string" ? text : String(text);
  return [
    { type: "block-start", index: 0, blockType: "text" },
    { type: "text-delta", index: 0, text: value },
    { type: "block-end", index: 0, block: { type: "text", text: value } },
    { type: "finish", reason: { kind: "stop" } },
  ];
}

export function apply(ctx) {
  /** side Session id -> the AgentHandle this plugin created for it. */
  const handles = new Map();
  /** main Session id -> tail of the serialized open/create queue. */
  const locks = new Map();
  /** main Session id -> last formatted snapshot keyed by main log seq + updatedAt. */
  const snapshotCache = new Map();
  let disposed = false;

  const modelChoice = (mainAgent) => {
    try {
      const liveSelection = mainAgent && mainAgent.model && mainAgent.model.current ? mainAgent.model.current() : undefined;
      if (liveSelection && liveSelection.provider && liveSelection.model) return { ...liveSelection };
    } catch { /* ignore */ }
    try {
      const defaults = ctx.get("agentDefaultModel");
      const selection = defaults && defaults.currentSelection ? defaults.currentSelection() : undefined;
      if (selection && selection.provider && selection.model) return { ...selection };
    } catch { /* ignore */ }
    return undefined;
  };

  const readMainHeader = async (mainSessionId) => {
    const live = ctx.sessions.get(mainSessionId);
    if (live !== undefined) return live.header;
    try {
      const snapshot = await ctx.sessionPersistence.stat(mainSessionId);
      return snapshot && snapshot.header;
    } catch {
      return undefined;
    }
  };

  const listSideChats = async (mainSessionId) => {
    const found = new Map();
    try {
      const rows = await ctx.sessionPersistence.list();
      for (const row of rows) {
        const header = row && row.header;
        if (!header || header.origin !== "side" || header.parentSession !== mainSessionId || !isSideChatId(header.id)) continue;
        if (row.formatStatus === "migration-required") continue;
        found.set(header.id, header.createdAt === undefined ? 0 : header.createdAt);
      }
    } catch (error) {
      ctx.logger.warn("dsh-sidechat-pro: could not list stored side chats of " + mainSessionId + ": " + String(error));
    }
    try {
      for (const session of ctx.sessions.list()) {
        const header = session.header;
        if (header.origin === "side"
          && header.parentSession === mainSessionId
          && isSideChatId(header.id)
          && (found.has(header.id) || handles.has(header.id))) {
          found.set(header.id, header.createdAt === undefined ? 0 : header.createdAt);
        }
      }
    } catch { /* live listing is best effort */ }
    return [...found.entries()]
      .sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([id]) => id);
  };

  const createSideChat = async (mainSessionId) => {
    const mainHeader = await readMainHeader(mainSessionId);
    if (mainHeader === undefined) throw new Error("main session " + mainSessionId + " was not found");
    if (mainHeader.origin === "subagent" || mainHeader.origin === "side") {
      throw new Error("a subagent or side conversation cannot be the source of another side chat");
    }
    const mainAgent = ctx.agents.get(mainSessionId);
    const selection = modelChoice(mainAgent);
    const defaults = ctx.get("agentDefaultModel");
    const defaultSelection = defaults && defaults.currentSelection ? defaults.currentSelection() : undefined;
    if (selection === undefined && defaultSelection === undefined) {
      throw new Error("no model is selected for the main conversation");
    }
    const presets = ctx.get("agentPresets");
    let presetId;
    if (presets !== undefined) {
      try {
        const resolved = await presets.resolve(mainHeader.agentPreset);
        presetId = resolved && resolved.id;
      } catch (error) {
        ctx.logger.warn("dsh-sidechat-pro: could not resolve the main agent preset: " + String(error));
      }
    }
    const sideSessionId = SIDE_SESSION_PREFIX + randomUUID();
    const cwd = mainHeader.cwd || (ctx.get("workingDirectory") && ctx.get("workingDirectory").defaultDirectory) || process.cwd();
    const agentOptions = {
      get provider() { return selection && selection.provider ? selection.provider : (defaultSelection && defaultSelection.provider); },
      get model() { return selection && selection.model ? selection.model : (defaultSelection && defaultSelection.model); },
      get reasoningEffort() { return selection && selection.reasoningEffort !== undefined ? selection.reasoningEffort : (defaultSelection && defaultSelection.reasoningEffort); },
    };
    const setup = async (agentCtx) => {
      if (presets !== undefined && presetId !== undefined) await presets.mount(agentCtx, presetId);
    };
    const meta = {
      cwd,
      parentSession: mainSessionId,
      origin: "side",
      ...(presetId === undefined ? {} : { agentPreset: presetId }),
    };
    let handle;
    try {
      handle = await ctx.agents.create({ sessionId: sideSessionId, meta, agentOptions, setup });
    } catch (error) {
      ctx.logger.warn("dsh-sidechat-pro: could not create side chat " + sideSessionId + ": " + String(error));
      throw error;
    }
    if (disposed) {
      try { await handle.dispose(); } catch { /* unloading */ }
      throw new Error("side chat plugin is unloading");
    }
    handles.set(sideSessionId, handle);
    try { await ctx.sessions.flush(handle.agent.session); } catch (error) {
      ctx.logger.warn("dsh-sidechat-pro: could not flush the new side chat " + sideSessionId + ": " + String(error));
    }
    return { sideSessionId, mainSessionId, created: true };
  };

  const withMainLock = (mainSessionId, task) => {
    const previous = locks.get(mainSessionId) || Promise.resolve();
    const result = previous.then(task, task);
    const settled = result.then(() => undefined, () => undefined);
    locks.set(mainSessionId, settled);
    settled.then(() => {
      if (locks.get(mainSessionId) === settled) locks.delete(mainSessionId);
    });
    return result;
  };

  const openSideChat = (mainSessionId) => withMainLock(mainSessionId, async () => {
    if (disposed) throw new Error("side chat plugin is unloading");
    const ids = await listSideChats(mainSessionId);
    if (ids.length > 0) {
      const sideSessionId = ids[ids.length - 1];
      return { sideSessionId, mainSessionId, created: false, sideSessionIds: ids };
    }
    const created = await createSideChat(mainSessionId);
    return { ...created, sideSessionIds: [created.sideSessionId] };
  });

  const buildReferenceMessage = async (sideSessionId) => {
    if (!isSideChatId(sideSessionId)) return undefined;
    let sideHeader = ctx.sessions.get(sideSessionId) && ctx.sessions.get(sideSessionId).header;
    if (sideHeader === undefined) {
      try {
        const snapshot = await ctx.sessionPersistence.stat(sideSessionId);
        sideHeader = snapshot && snapshot.header;
      } catch { /* not stored yet */ }
    }
    if (!sideHeader || sideHeader.origin !== "side" || typeof sideHeader.parentSession !== "string") return undefined;
    const mainSessionId = sideHeader.parentSession;
    const main = ctx.sessions.get(mainSessionId);
    if (main === undefined || typeof main.deriveMessages !== "function") return undefined;
    const seq = main.seq;
    const cached = snapshotCache.get(mainSessionId);
    if (cached !== undefined && cached.seq === seq) return cached;
    const messages = main.deriveMessages();
    const snapshot = formatConversationSnapshot(messages, {
      sourceSessionId: mainSessionId,
      capturedAt: new Date().toISOString(),
      maxChars: SNAPSHOT_MAX_CHARS,
      maxMessageChars: SNAPSHOT_MAX_MESSAGE_CHARS,
    });
    const entry = {
      seq,
      message: {
        id: randomUUID(),
        role: "user",
        content: [{ type: "text", text: snapshot.text }],
        source: { kind: "user" },
      },
      snapshotChars: snapshot.text.length,
      snapshotMessageCount: snapshot.messageCount,
      snapshotOmittedSections: snapshot.omittedSections,
    };
    snapshotCache.set(mainSessionId, entry);
    while (snapshotCache.size > 16) snapshotCache.delete(snapshotCache.keys().next().value);
    return entry;
  };

  const acp = installAcp(ctx);
  const group = installGroup(ctx, { formatSnapshot: formatConversationSnapshot, acp });

  if (typeof ctx.on === "function") {
    ctx.on("agent/pre-step", async (payload, next) => {
      const sessionId = payload && agentSessionId(payload.agent);
      if (!isSideChatId(sessionId)) return next();
      const messages = payload && Array.isArray(payload.messages) ? payload.messages : [];
      if (needsSideChatPreStepIsolation(messages)) return { kind: "enter", messages };
      return next();
    }, { prepend: true });
  }

  const sessionCwdOf = (sessionId) => {
    try {
      const live = typeof sessionId === "string" ? ctx.sessions.get(sessionId) : undefined;
      const cwd = live && live.header && live.header.cwd;
      return typeof cwd === "string" && cwd !== "" ? cwd : undefined;
    } catch { return undefined; }
  };

  const mainSessionIdOfSide = async (sideSessionId) => {
    let header;
    try {
      const live = ctx.sessions.get(sideSessionId);
      header = live && live.header;
    } catch { /* not live */ }
    if (!header) {
      try {
        const snapshot = await ctx.sessionPersistence.stat(sideSessionId);
        header = snapshot && snapshot.header;
      } catch { /* not stored */ }
    }
    return header && header.origin === "side" && typeof header.parentSession === "string"
      ? header.parentSession
      : undefined;
  };

  const llm = ctx.llm;
  const originalPrepareCall = llm.prepareCall;
  const originalInvoke = originalPrepareCall.bind(llm);
  const wrappedPrepareCall = async function sideChatProPrepareCall(...args) {
    const prepared = await originalInvoke(...args);
    if (prepared === null || typeof prepared !== "object" || typeof prepared.stream !== "function") return prepared;
    const originalStream = prepared.stream;
    return {
      ...prepared,
      stream(options) {
        const sideSessionId = options && options.sessionId;
        if (!isSideChatId(sideSessionId) || !options || !Array.isArray(options.messages)) return originalStream(options);
        return (async function* sideChatProRequest() {
          if (options.purpose === undefined) {
            if (latestTurnHasSessionReference(options.messages)) {
              const message = "**侧聊输入无法发送**" + NL + NL + "侧聊不支持 @会话 引用；请改用 @main 或 @主会话。";
              for (const chunk of syntheticAssistantChunks(message)) yield chunk;
              return;
            }
            const rawUserText = latestUserTurnText(options.messages);
            if (rawUserText !== undefined) {
              try {
                assertValidSideChatInput(parseSideChatInput(rawUserText));
              } catch (error) {
                if (!(error instanceof SideChatInputError)) throw error;
                const message = "**侧聊输入无法发送**" + NL + NL + error.message;
                for (const chunk of syntheticAssistantChunks(message)) yield chunk;
                return;
              }
            }
            try {
              const groupMainSessionId = await mainSessionIdOfSide(sideSessionId);
              if (groupMainSessionId !== undefined) {
                const userText = latestUserTurnText(options.messages);
                if (userText !== undefined) {
                  const cwd = sessionCwdOf(sideSessionId) || sessionCwdOf(groupMainSessionId);
                  const output = await group.nativeTurn(groupMainSessionId, userText, {
                    parentSessionId: sideSessionId,
                    signal: options.signal,
                    ...(cwd === undefined ? {} : { cwd }),
                  });
                  if (typeof output === "string") {
                    for (const chunk of syntheticAssistantChunks(output)) yield chunk;
                    return;
                  }
                }
              }
            } catch (error) {
              if (error instanceof SideChatInputError) {
                const message = "**侧聊输入无法发送**" + NL + NL + error.message;
                for (const chunk of syntheticAssistantChunks(message)) yield chunk;
                return;
              }
              ctx.logger.warn("dsh-sidechat-pro: group turn failed: " + String(error));
              const message = "**Agent group failed**" + NL + NL + (error instanceof Error ? error.message : String(error));
              for (const chunk of syntheticAssistantChunks(message)) yield chunk;
              return;
            }
          }
          let snapshot;
          try {
            snapshot = await buildReferenceMessage(sideSessionId);
          } catch (error) {
            ctx.logger.warn("dsh-sidechat-pro: reference snapshot unavailable, sending the plain request: " + String(error));
          }
          if (snapshot === undefined) {
            yield* originalStream(options);
            return;
          }
          yield* originalStream({
            ...options,
            messages: injectReferenceMessage(options.messages, snapshot.message),
          });
        })();
      },
    };
  };
  llm.prepareCall = wrappedPrepareCall;

  const lifecycle = () => async () => {
    disposed = true;
    if (llm.prepareCall === wrappedPrepareCall) llm.prepareCall = originalPrepareCall;
    await group.dispose();
    const inFlight = [...locks.values()];
    if (inFlight.length > 0) await Promise.allSettled(inFlight);
    const owned = [...handles.values()];
    handles.clear();
    locks.clear();
    snapshotCache.clear();
    await Promise.allSettled(owned.map(async (handle) => {
      try { await handle.dispose(); } catch (error) {
        ctx.logger.warn("dsh-sidechat-pro: side-chat Agent disposal failed: " + String(error));
      }
    }));
  };
  ctx.effect(lifecycle, "dsh-sidechat-pro: persisted side chats and request context");

  const handler = async (endpoint, payload) => {
    switch (endpoint) {
      case "open": {
        if (typeof (payload && payload.mainSessionId) !== "string" || payload.mainSessionId === "") {
          return { ok: false, error: { code: "side-chat/bad-request", message: "mainSessionId is required", details: {} } };
        }
        try {
          const value = await openSideChat(payload.mainSessionId);
          return { ok: true, value };
        } catch (error) {
          return { ok: false, error: { code: "side-chat/open-failed", message: error instanceof Error ? error.message : String(error), details: {} } };
        }
      }
      case "list": {
        if (typeof (payload && payload.mainSessionId) !== "string" || payload.mainSessionId === "") {
          return { ok: false, error: { code: "side-chat/bad-request", message: "mainSessionId is required", details: {} } };
        }
        try {
          const sideSessionIds = await listSideChats(payload.mainSessionId);
          return { ok: true, value: { mainSessionId: payload.mainSessionId, sideSessionIds } };
        } catch (error) {
          return { ok: false, error: { code: "side-chat/list-failed", message: error instanceof Error ? error.message : String(error), details: {} } };
        }
      }
      default:
        if (typeof endpoint === "string" && endpoint.startsWith("group-")) {
          return group.handle(endpoint, payload);
        }
        return { ok: false, error: { code: "gateway/not-found", message: "unknown method " + JSON.stringify(endpoint), details: {} } };
    }
  };

  ctx.inject(["webServer"], (scope) => {
    scope.effect(() => scope.webServer.register({
      kind: "prefix",
      path: RPC_CHANNEL,
      handler: (req, res) => { void serveRpc(RPC_CHANNEL, handler, req, res, ctx); },
    }), "dsh-sidechat-pro: RPC channel");
  });
}

function reply(res, rpcId, result) {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify({ type: "server-response", rpcId, result }));
}

function missing(res) {
  res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
  res.end("not found");
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      req.destroy();
      throw new Error("request body too large");
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function serveRpc(channel, handler, req, res, ctx) {
  try {
    if (req.method !== "POST") { missing(res); return; }
    const pathname = new URL(req.url || "/", "http://localhost").pathname;
    const prefix = channel + "/";
    if (!pathname.startsWith(prefix)) { missing(res); return; }
    const endpoint = pathname.slice(prefix.length);
    if (!/^[a-z][a-z0-9-]*$/i.test(endpoint)) { missing(res); return; }
    let raw;
    try { raw = await readBody(req); } catch {
      res.writeHead(413);
      res.end("payload too large");
      return;
    }
    let message;
    try { message = JSON.parse(raw); } catch {
      res.writeHead(400);
      res.end("body is not JSON");
      return;
    }
    const rpcId = message && typeof message.rpcId === "string" ? message.rpcId : "invalid-request";
    if (!message || message.type !== "client-request" || message.method !== endpoint) {
      reply(res, rpcId, { ok: false, error: { code: "gateway/bad-request", message: "invalid client-request envelope", details: {} } });
      return;
    }
    let result;
    try { result = await handler(endpoint, message.payload); } catch (error) {
      ctx.logger.warn("dsh-sidechat-pro: RPC " + endpoint + " failed: " + String(error));
      result = { ok: false, error: { code: "side-chat/failed", message: error instanceof Error ? error.message : String(error), details: {} } };
    }
    reply(res, rpcId, result);
  } catch (error) {
    ctx.logger.warn("dsh-sidechat-pro: RPC transport failed: " + String(error));
    if (!res.headersSent) {
      res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      res.end("internal error");
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}
