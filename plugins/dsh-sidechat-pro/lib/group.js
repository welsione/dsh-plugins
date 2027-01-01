/**
 * dsh-sidechat-pro — optional group discussion rooms.
 *
 * A room is a plugin-owned, profile-scoped discussion space bound to one main
 * Session. Members are chosen explicitly from registered DSH subagent
 * providers; each user turn starts independent one-shot activations in
 * "caller" delivery mode, so results enter this room and never wake the main
 * Agent. Group rooms do not create DSH side Sessions and do not use the
 * direct side-chat prefix. One prepareCall wrapper remains in index.js.
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { assertValidSideChatInput, parseSideChatInput, SideChatInputError } from "./input-syntax.js";

const ROOM_VERSION = 1;
const RUN_TIMEOUT_MS = 5 * 60 * 1000;
const NL = "\n";
const TERMINAL_RUN_STATUSES = new Set(["completed", "failed", "cancelled", "timed_out", "unknown"]);
const ACTIVE_RUN_STATUSES = new Set(["starting", "running"]);
const MAIN_MEMBER_ID = "__main__";
const MAIN_ALIAS = "主会话";

function nowMs() {
  return Date.now();
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function textOfBlocks(content) {
  if (!Array.isArray(content)) return "";
  const parts = [];
  for (const block of content) {
    if (block && block.type === "text" && typeof block.text === "string") parts.push(block.text);
  }
  return parts.join(NL).trim();
}

function ok(value) {
  return { ok: true, value };
}

function fail(error, code) {
  return { ok: false, error: { code: code || "side-chat/group-failed", message: errorMessage(error), details: {} } };
}

function uniqueAlias(room, wanted) {
  const base = (typeof wanted === "string" && wanted.trim() !== "") ? wanted.trim().slice(0, 32) : "agent";
  const taken = new Set(room.members.map(member => member.alias));
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n += 1) {
    const candidate = base + "-" + n;
    if (!taken.has(candidate)) return candidate;
  }
  return base + "-" + randomUUID().slice(0, 6);
}

function roomFileOf(ctx) {
  try {
    const profile = typeof ctx.get === "function" ? ctx.get("profileContext") : ctx.profileContext;
    if (profile && typeof profile.dir === "string" && profile.dir.trim() !== "") {
      return path.join(profile.dir, "sidechat-pro-rooms.json");
    }
  } catch { /* optional profile context */ }
  try {
    if (typeof process !== "undefined" && process.env && typeof process.env.DSH_PROFILE_DIR === "string" && process.env.DSH_PROFILE_DIR !== "") {
      return path.join(process.env.DSH_PROFILE_DIR, "sidechat-pro-rooms.json");
    }
  } catch { /* ignore */ }
  return undefined;
}

function sanitizeString(value, fallback) {
  return typeof value === "string" ? value : fallback;
}

function normalizeRoom(mainId, raw) {
  if (!raw || typeof raw !== "object" || raw.kind !== "group") return undefined;
  const createdAt = typeof raw.createdAt === "number" ? raw.createdAt : nowMs();
  const room = {
    id: typeof raw.id === "string" && raw.id.startsWith("sidegroup-") ? raw.id : "sidegroup-" + randomUUID(),
    kind: "group",
    mainSessionId: typeof raw.mainSessionId === "string" && raw.mainSessionId !== "" ? raw.mainSessionId : mainId,
    createdAt,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : createdAt,
    members: [],
    messages: [],
    runs: [],
    turns: [],
    includeMainContext: raw.includeMainContext === true,
  };
  if (Array.isArray(raw.members)) {
    for (const member of raw.members) {
      if (!member || typeof member !== "object" || typeof member.id !== "string" || typeof member.providerName !== "string") continue;
      room.members.push({
        id: member.id,
        providerName: member.providerName,
        alias: sanitizeString(member.alias, member.providerName),
        createdAt: typeof member.createdAt === "number" ? member.createdAt : createdAt,
      });
    }
  }
  if (Array.isArray(raw.runs)) {
    for (const run of raw.runs) {
      if (!run || typeof run !== "object" || typeof run.id !== "string") continue;
      let status = sanitizeString(run.status, "unknown");
      let error = typeof run.error === "string" ? run.error : undefined;
      if (ACTIVE_RUN_STATUSES.has(status)) {
        status = "unknown";
        error = error || "interrupted";
      }
      room.runs.push({
        id: run.id,
        turnId: sanitizeString(run.turnId, ""),
        memberId: sanitizeString(run.memberId, ""),
        providerName: sanitizeString(run.providerName, ""),
        messageId: sanitizeString(run.messageId, ""),
        status,
        ...(error === undefined ? {} : { error }),
        createdAt: typeof run.createdAt === "number" ? run.createdAt : createdAt,
        ...(typeof run.startedAt === "number" ? { startedAt: run.startedAt } : {}),
        ...(typeof run.endedAt === "number" ? { endedAt: run.endedAt } : {}),
      });
    }
  }
  if (Array.isArray(raw.messages)) {
    for (const message of raw.messages) {
      if (!message || typeof message !== "object" || typeof message.id !== "string") continue;
      let status = sanitizeString(message.status, "final");
      let error = typeof message.error === "string" ? message.error : undefined;
      if (message.role === "assistant" && (status === "running" || status === "starting")) {
        status = "unknown";
        error = error || "interrupted";
      }
      room.messages.push({
        id: message.id,
        role: message.role === "user" ? "user" : "assistant",
        text: sanitizeString(message.text, ""),
        turnId: sanitizeString(message.turnId, ""),
        createdAt: typeof message.createdAt === "number" ? message.createdAt : createdAt,
        ...(message.role === "user" ? {} : {
          memberId: sanitizeString(message.memberId, ""),
          alias: sanitizeString(message.alias, ""),
          providerName: sanitizeString(message.providerName, ""),
          runId: sanitizeString(message.runId, ""),
          status,
          ...(error === undefined ? {} : { error }),
          ...(typeof message.endedAt === "number" ? { endedAt: message.endedAt } : {}),
        }),
      });
    }
  }
  if (Array.isArray(raw.turns)) {
    for (const turn of raw.turns) {
      if (!turn || typeof turn !== "object" || typeof turn.id !== "string") continue;
      room.turns.push({
        id: turn.id,
        userMessageId: sanitizeString(turn.userMessageId, ""),
        text: sanitizeString(turn.text, ""),
        memberIds: Array.isArray(turn.memberIds) ? turn.memberIds.filter(id => typeof id === "string") : [],
        includeMainContext: turn.includeMainContext === true,
        includeMain: turn.includeMain === true,
        createdAt: typeof turn.createdAt === "number" ? turn.createdAt : createdAt,
        runIds: Array.isArray(turn.runIds) ? turn.runIds.filter(id => typeof id === "string") : [],
      });
    }
  }
  return room;
}

export function installGroup(ctx, options = {}) {
  const formatSnapshot = typeof options.formatSnapshot === "function" ? options.formatSnapshot : (() => ({ text: "" }));
  const acp = options.acp && typeof options.acp.resolve === "function" ? options.acp : undefined;
  const roomFile = roomFileOf(ctx);
  const rooms = new Map();
  const activeRuns = new Map();
  const runWaiters = new Map();
  let disposed = false;

  const warn = (message) => {
    try { ctx.logger?.warn?.("dsh-sidechat-pro: " + message); } catch { /* ignore */ }
  };

  if (roomFile !== undefined) {
    try {
      const parsed = JSON.parse(fs.readFileSync(roomFile, "utf8"));
      if (parsed && parsed.version === ROOM_VERSION && parsed.rooms && typeof parsed.rooms === "object") {
        let normalizedAny = false;
        for (const [mainId, raw] of Object.entries(parsed.rooms)) {
          const room = normalizeRoom(mainId, raw);
          if (room !== undefined) {
            if (acp) {
              const next = [];
              const seenAcp = new Set();
              let changed = false;
              for (const member of room.members) {
                let descriptor;
                try { descriptor = acp.resolve(member.providerName); } catch { descriptor = undefined; }
                if (descriptor) {
                  if (member.providerName !== descriptor.id) {
                    member.providerName = descriptor.id;
                    changed = true;
                  }
                  if (seenAcp.has(descriptor.id)) {
                    changed = true;
                    continue;
                  }
                  seenAcp.add(descriptor.id);
                }
                next.push(member);
              }
              if (changed) {
                room.members = next;
                normalizedAny = true;
              }
            }
            rooms.set(room.mainSessionId, room);
            if (room.runs.some(run => run.status === "unknown") || room.messages.some(m => m.role === "assistant" && m.status === "unknown")) normalizedAny = true;
          }
        }
        if (normalizedAny) persistRooms();
      }
    } catch (error) {
      if (error && error.code !== "ENOENT") warn("could not read group rooms: " + errorMessage(error));
    }
  }

  function persistRooms() {
    if (roomFile === undefined) return false;
    try {
      fs.mkdirSync(path.dirname(roomFile), { recursive: true });
      const tmp = roomFile + "." + process.pid + ".tmp";
      const data = { version: ROOM_VERSION, rooms: Object.fromEntries(rooms) };
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
      fs.renameSync(tmp, roomFile);
      return true;
    } catch (error) {
      warn("could not persist group rooms: " + errorMessage(error));
      return false;
    }
  }

  function getSubagents() {
    try { return typeof ctx.get === "function" ? ctx.get("subagents") : undefined; } catch { return undefined; }
  }

  function acpDescriptor(providerName) {
    if (!acp) return undefined;
    try { return acp.resolve(providerName); } catch { return undefined; }
  }

  function participantState(providerName) {
    const descriptor = acpDescriptor(providerName);
    if (descriptor) return { acp: descriptor, compatible: descriptor.ready === true };
    const state = providerState(providerName);
    return state ? { ...state, acp: undefined } : undefined;
  }

  function sameProvider(a, b) {
    const left = acpDescriptor(a);
    const right = acpDescriptor(b);
    if (left && right) return left.id === right.id;
    if (left || right) return false;
    return a === b;
  }

  function memberMentioned(member, tokens) {
    if (tokens.has(String(member.alias || "").toLowerCase())) return true;
    if (tokens.has(String(member.providerName || "").toLowerCase())) return true;
    const descriptor = acpDescriptor(member.providerName);
    return Boolean(descriptor && Array.isArray(descriptor.aliases)
      && descriptor.aliases.some(alias => tokens.has(String(alias).toLowerCase())));
  }

  function agentOf(id) {
    try {
      return typeof id === "string" && ctx.agents && typeof ctx.agents.get === "function" ? ctx.agents.get(id) : undefined;
    } catch { return undefined; }
  }

  function sessionCwd(mainSessionId) {
    try {
      const live = ctx.sessions && typeof ctx.sessions.get === "function" ? ctx.sessions.get(mainSessionId) : undefined;
      const cwd = live && live.header && live.header.cwd;
      if (typeof cwd === "string" && cwd !== "") return cwd;
    } catch { /* fall through */ }
    return process.cwd();
  }

  function participantIssue(descriptor) {
    if (!descriptor) return "ACP 参与者不可用";
    return "ACP 参与者不可用: " + (descriptor.displayName || descriptor.name || descriptor.id || "unknown")
      + (descriptor.issue ? " (" + descriptor.issue + ")" : "");
  }

  function availableProviders() {
    const out = [];
    if (acp && typeof acp.list === "function") {
      for (const participant of acp.list()) {
        if (!participant || typeof participant.id !== "string" || participant.id === "") continue;
        const name = typeof participant.name === "string" && participant.name !== "" ? participant.name : participant.id;
        out.push({
          name,
          providerName: participant.id,
          alias: name,
          aliases: Array.isArray(participant.aliases) ? participant.aliases.slice() : [name],
          compatible: participant.ready === true,
          kind: "acp",
          acp: true,
          label: typeof participant.displayName === "string" && participant.displayName !== "" ? participant.displayName : name,
          ...(typeof participant.issue === "string" && participant.issue !== "" ? { issue: participant.issue } : {}),
        });
      }
    }
    const service = getSubagents();
    const map = service && service.providers;
    if (map && typeof map.forEach === "function") {
      map.forEach((provider, key) => {
        if (!provider || typeof provider !== "object") return;
        const name = typeof provider.name === "string" && provider.name !== "" ? provider.name : key;
        if (typeof name !== "string" || name === "") return;
        if (acpDescriptor(name)) return;
        out.push({
          name,
          providerName: name,
          alias: name,
          aliases: [name],
          compatible: provider.continuable !== true && typeof provider.start === "function",
          continuable: provider.continuable === true,
          kind: "subagent",
          acp: false,
        });
      });
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
  }

  function providerState(providerName) {
    const service = getSubagents();
    if (!service || typeof service.getProvider !== "function") return undefined;
    const provider = service.getProvider(providerName);
    if (!provider) return undefined;
    return { provider, compatible: provider.continuable !== true && typeof provider.start === "function" };
  }

  function getRoomOrThrow(mainSessionId) {
    if (typeof mainSessionId !== "string" || mainSessionId.trim() === "") throw new Error("mainSessionId is required");
    const room = rooms.get(mainSessionId);
    if (!room) throw new Error("group room does not exist");
    return room;
  }

  function ensureRoom(mainSessionId) {
    if (typeof mainSessionId !== "string" || mainSessionId.trim() === "") throw new Error("mainSessionId is required");
    let room = rooms.get(mainSessionId);
    if (!room) {
      const now = nowMs();
      room = {
        id: "sidegroup-" + randomUUID(),
        kind: "group",
        mainSessionId,
        createdAt: now,
        updatedAt: now,
        members: [],
        messages: [],
        runs: [],
        turns: [],
        includeMainContext: false,
      };
      rooms.set(mainSessionId, room);
      persistRooms();
    }
    return room;
  }

  function roomView(room) {
    return {
      ...room,
      members: room.members.map(member => ({ ...member, acp: Boolean(acpDescriptor(member.providerName)) })),
      messages: room.messages.map(message => ({ ...message })),
      runs: room.runs.map(run => ({ ...run })),
      turns: room.turns.map(turn => ({ ...turn, memberIds: [...turn.memberIds], runIds: [...turn.runIds] })),
    };
  }

  function fileReferenceLines(fileRefs) {
    if (!Array.isArray(fileRefs) || fileRefs.length === 0) return [];
    const seen = new Set();
    const lines = [];
    for (const file of fileRefs) {
      if (!file || typeof file.path !== "string" || file.path === "") continue;
      const key = (file.directory === true ? "d:" : "f:") + file.path;
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push("- " + file.path + (file.directory === true ? " (directory)" : ""));
    }
    if (lines.length === 0) return [];
    return [
      "The user explicitly referenced these workspace paths (paths only, not file contents; relative paths resolve against the current working directory):",
      ...lines,
    ];
  }

  function buildParticipantPrompt(member, userText, snapshotText, fileRefs = []) {
    const lines = [
      "[Side group discussion]",
      "You are \"" + member.alias + "\", one participant in a side group discussion inside DeepSeek Harness.",
      "The user is asking one or more independent agents in parallel. Each agent answers independently from the same frozen input.",
      "Answer the user directly and concisely. Do not address other agents with @mentions and do not assume their replies.",
      "This is a side discussion rather than the main conversation. Do not modify files or run mutating commands unless the user explicitly asks.",
    ];
    if (snapshotText !== "") {
      lines.push("The user explicitly chose to include a read-only snapshot of the main conversation as reference:", snapshotText);
    }
    for (const line of fileReferenceLines(fileRefs)) lines.push(line);
    lines.push("User message:", userText);
    return lines.join(NL + NL);
  }

  function buildMainSnapshot(mainSessionId) {
    let main;
    try { main = ctx.sessions.get(mainSessionId); } catch { main = undefined; }
    if (!main || typeof main.deriveMessages !== "function") throw new Error("主会话当前未打开，无法附带主对话上下文");
    const snapshot = formatSnapshot(main.deriveMessages(), {
      sourceSessionId: mainSessionId,
      capturedAt: new Date().toISOString(),
      maxChars: 24000,
      maxMessageChars: 6000,
    });
    return snapshot && typeof snapshot.text === "string" ? snapshot.text : "";
  }

  function settleRun(active, status, text, error) {
    if (active.settled) return;
    active.settled = true;
    if (active.timer !== undefined) { clearTimeout(active.timer); active.timer = undefined; }
    const room = active.room;
    const now = nowMs();
    const run = room.runs.find(item => item.id === active.runId);
    if (run && !TERMINAL_RUN_STATUSES.has(run.status)) {
      run.status = status;
      run.endedAt = now;
      if (error !== undefined && error !== "") run.error = error;
      else delete run.error;
    }
    const message = room.messages.find(item => item.id === active.messageId);
    if (message && (message.status === "running" || message.status === "starting")) {
      message.status = status;
      message.endedAt = now;
      if (typeof text === "string") message.text = text;
      if (error !== undefined && error !== "") message.error = error;
      else delete message.error;
    }
    room.updatedAt = now;
    activeRuns.delete(active.runId);
    persistRooms();
    resolveRunWaiters(room, active.runId);
  }

  function snapshotRunResult(room, runId) {
    const run = room.runs.find(item => item.id === runId);
    const message = room.messages.find(item => item.role === "assistant" && item.runId === runId);
    return {
      runId,
      memberId: message ? message.memberId : run ? run.memberId : "",
      status: run ? run.status : message ? message.status : "unknown",
      alias: message ? message.alias : "",
      providerName: message ? message.providerName : run ? run.providerName : "",
      text: message && typeof message.text === "string" ? message.text : "",
      error: (message && message.error) || (run && run.error) || undefined,
    };
  }

  function resolveRunWaiters(room, runId) {
    const waiters = runWaiters.get(runId);
    if (!waiters) return;
    runWaiters.delete(runId);
    const result = snapshotRunResult(room, runId);
    for (const resolve of waiters) resolve(result);
  }

  function waitForRun(room, runId) {
    const current = snapshotRunResult(room, runId);
    if (TERMINAL_RUN_STATUSES.has(current.status)) return Promise.resolve(current);
    return new Promise((resolve) => {
      let waiters = runWaiters.get(runId);
      if (!waiters) {
        waiters = new Set();
        runWaiters.set(runId, waiters);
      }
      waiters.add(resolve);
    });
  }

  function formatNativeResults(results) {
    const sections = results.map((result) => {
      const alias = result.alias || result.providerName || "Agent";
      const provider = result.memberId !== MAIN_MEMBER_ID && result.providerName && result.providerName !== alias
        ? " (" + result.providerName + ")"
        : "";
      const label = "**" + alias + "**" + provider;
      const body = typeof result.text === "string" ? result.text.trim() : "";
      if (result.status === "completed") {
        return label + "\n\n" + (body === "" ? "_Empty reply_" : body);
      }
      const status = result.status || "unknown";
      const note = result.error || status;
      const separator = body === "" ? "" : body + "\n\n";
      return label + " — " + status + "\n\n" + separator + "_" + note + "_";
    });
    return sections.join("\n\n---\n\n");
  }

  async function launchRun(room, member, run, promptText, parent, service, cwd) {
    const controller = new AbortController();
    const active = {
      runId: run.id,
      messageId: run.messageId,
      room,
      controller,
      settled: false,
      stopReason: undefined,
      activation: undefined,
      timer: undefined,
    };
    activeRuns.set(run.id, active);
    active.timer = setTimeout(() => {
      if (active.settled) return;
      active.stopReason = "timed_out";
      try { controller.abort(); } catch { /* ignore */ }
      settleRun(active, "timed_out", "", "timeout after " + Math.round(RUN_TIMEOUT_MS / 1000) + "s");
    }, RUN_TIMEOUT_MS);

    try {
      const descriptor = acpDescriptor(member.providerName);
      let activation;
      if (descriptor) {
        if (descriptor.ready !== true) throw new Error(participantIssue(descriptor));
        if (typeof descriptor.start !== "function") throw new Error("ACP 参与者未就绪: " + (descriptor.id || member.providerName));
        activation = await descriptor.start({
          promptText,
          cwd: typeof cwd === "string" && cwd !== "" ? cwd : sessionCwd(room.mainSessionId),
          signal: controller.signal,
          parent,
        });
      } else {
        if (!service || typeof service.startActivation !== "function") throw new Error("子智能体服务不可用");
        activation = await service.startActivation({
          provider: member.providerName,
          label: "sidechat group " + member.alias,
          parent,
          prompt: [{ type: "text", text: promptText }],
          signal: controller.signal,
          delivery: "caller",
          ...(member.agentOptions ? { agentOptions: member.agentOptions } : {}),
        });
      }
      active.activation = activation;
      if (disposed) {
        active.stopReason = "unknown";
        try { controller.abort(); } catch { /* ignore */ }
        settleRun(active, "unknown", "", "plugin disposed");
        return;
      }
      const result = await activation.result;
      if (active.settled) return;
      const stopReason = result && result.stopReason;
      const status = stopReason === "completed" ? "completed" : stopReason === "aborted" ? "cancelled" : "failed";
      const text = textOfBlocks(result && result.output);
      const error = status === "completed" ? undefined : (result && result.diagnostic ? String(result.diagnostic) : "stopReason: " + String(stopReason));
      settleRun(active, status, text, error);
    } catch (error) {
      if (active.settled) return;
      const status = active.stopReason === "unknown" ? "unknown"
        : active.stopReason === "timed_out" ? "timed_out"
          : active.stopReason === "cancelled" ? "cancelled"
            : controller.signal.aborted ? "cancelled" : "failed";
      settleRun(active, status, "", errorMessage(error));
    } finally {
      try { await active.activation?.dispose?.(); } catch { /* disposal failure is not a run result */ }
      if (!active.settled) settleRun(active, disposed ? "unknown" : active.stopReason === "cancelled" ? "cancelled" : "failed", "", "run ended without result");
    }
  }

  function startRun(room, turn, member, promptText, parent, service) {
    const now = nowMs();
    const runId = "run-" + randomUUID();
    const messageId = "msg-" + randomUUID();
    const run = {
      id: runId,
      turnId: turn.id,
      memberId: member.id,
      providerName: member.providerName,
      messageId,
      status: "running",
      createdAt: now,
      startedAt: now,
    };
    const message = {
      id: messageId,
      role: "assistant",
      text: "",
      turnId: turn.id,
      memberId: member.id,
      alias: member.alias,
      providerName: member.providerName,
      runId,
      status: "running",
      createdAt: now,
    };
    room.runs.push(run);
    room.messages.push(message);
    turn.runIds.push(runId);
    room.updatedAt = now;
    return { run, message };
  }

  function prepareTargets(room, payload) {
    const requested = Array.isArray(payload?.memberIds) ? payload.memberIds : [];
    const targets = [];
    const seen = new Set();
    for (const id of requested) {
      if (typeof id !== "string" || seen.has(id)) continue;
      seen.add(id);
      const member = room.members.find(item => item.id === id);
      if (!member) throw new Error("member not found in this room");
      targets.push(member);
    }
    if (targets.length === 0) throw new Error("请先选择至少一个群聊成员");
    return targets;
  }

  function validateTargetsReady(targets) {
    const service = getSubagents();
    let needsDirect = false;
    for (const member of targets) {
      const descriptor = acpDescriptor(member.providerName);
      if (descriptor) {
        if (descriptor.ready !== true) throw new Error(participantIssue(descriptor));
        if (typeof descriptor.start !== "function") throw new Error("ACP 参与者未就绪: " + (descriptor.id || member.providerName));
        continue;
      }
      needsDirect = true;
      const state = providerState(member.providerName);
      if (!state) throw new Error("Provider 未注册: " + member.providerName);
      if (!state.compatible) throw new Error("Provider 不支持一次性群聊调用: " + member.providerName);
    }
    if (needsDirect && (!service || typeof service.startActivation !== "function")) throw new Error("子智能体服务不可用");
    return service;
  }

  function handleGroupRoom(payload) {
    try {
      const mainSessionId = payload && payload.mainSessionId;
      const room = ensureRoom(mainSessionId);
      return ok({ room: roomView(room), availableProviders: availableProviders(), persistence: roomFile !== undefined, timeoutMs: RUN_TIMEOUT_MS });
    } catch (error) { return fail(error, "side-chat/bad-request"); }
  }

  function handleAddMember(payload) {
    try {
      const room = ensureRoom(payload && payload.mainSessionId);
      const providerName = payload && payload.providerName;
      if (typeof providerName !== "string" || providerName === "") throw new Error("providerName is required");
      const state = participantState(providerName);
      if (!state) throw new Error("Provider 未注册: " + providerName);
      if (!state.compatible) {
        if (state.acp) throw new Error(participantIssue(state.acp));
        throw new Error("Provider 不支持一次性群聊调用: " + providerName);
      }
      const canonicalName = state.acp ? state.acp.id : providerName;
      if (room.members.some(member => sameProvider(member.providerName, canonicalName))) throw new Error("该 Provider 已在群聊成员中");
      const defaultAlias = state.acp ? (state.acp.name || state.acp.id) : providerName;
      const member = {
        id: "member-" + randomUUID().slice(0, 8),
        providerName: canonicalName,
        alias: uniqueAlias(room, payload && typeof payload.alias === "string" && payload.alias.trim() !== "" ? payload.alias : defaultAlias),
        createdAt: nowMs(),
      };
      room.members.push(member);
      room.updatedAt = nowMs();
      persistRooms();
      return ok({ room: roomView(room), availableProviders: availableProviders(), memberId: member.id });
    } catch (error) { return fail(error, "side-chat/group-member-failed"); }
  }

  function handleRemoveMember(payload) {
    try {
      const room = getRoomOrThrow(payload && payload.mainSessionId);
      const memberId = payload && payload.memberId;
      const index = room.members.findIndex(member => member.id === memberId);
      if (index < 0) throw new Error("member not found in this room");
      const active = room.runs.some(run => run.memberId === memberId && !TERMINAL_RUN_STATUSES.has(run.status));
      if (active) throw new Error("该成员正在运行，请先停止后再移除");
      room.members.splice(index, 1);
      room.updatedAt = nowMs();
      persistRooms();
      return ok({ room: roomView(room), availableProviders: availableProviders() });
    } catch (error) { return fail(error, "side-chat/group-member-failed"); }
  }

  function handleSend(payload, parentOverride) {
    let room;
    try {
      const mainSessionId = payload && payload.mainSessionId;
      room = getRoomOrThrow(mainSessionId);
      const text = typeof (payload && payload.text) === "string" ? payload.text.trim() : "";
      if (text === "") throw new Error("消息内容不能为空");
      const parsed = parseSideChatInput(text);
      assertValidSideChatInput(parsed);
      const targets = prepareTargets(room, payload);
      for (const member of targets) {
        if (!acpDescriptor(member.providerName)) continue;
        if (!memberMentioned(member, parsed.mentions)) {
          throw new SideChatInputError("ACP 成员必须在消息中显式 @ 提及: " + (member.alias || member.providerName));
        }
      }
      const service = validateTargetsReady(targets);
      const directTargets = targets.filter(member => !acpDescriptor(member.providerName));
      const parent = parentOverride || agentOf(mainSessionId);
      if (directTargets.length > 0 && !parent) throw new Error("主会话当前未打开，无法启动子 Agent");
      const includeMainContext = payload && payload.includeMainContext === true;
      let snapshotText = "";
      if (includeMainContext) snapshotText = buildMainSnapshot(mainSessionId);
      const cwd = sessionCwd(mainSessionId);
      const now = nowMs();
      const turnId = "turn-" + randomUUID();
      const userMessage = { id: "msg-" + randomUUID(), role: "user", text, turnId, createdAt: now };
      room.messages.push(userMessage);
      const turn = {
        id: turnId,
        userMessageId: userMessage.id,
        text,
        memberIds: targets.map(member => member.id),
        includeMainContext,
        createdAt: now,
        runIds: [],
      };
      room.turns.push(turn);
      const started = [];
      for (const member of targets) {
        const promptText = buildParticipantPrompt(member, text, snapshotText, parsed.files);
        const { run } = startRun(room, turn, member, promptText, parent, service);
        started.push({ run, member, promptText });
      }
      room.updatedAt = now;
      persistRooms();
      for (const item of started) {
        void launchRun(room, item.member, item.run, item.promptText, parent, service, cwd);
      }
      return ok({ room: roomView(room), turnId, runIds: started.map(item => item.run.id) });
    } catch (error) {
      return fail(error, error instanceof SideChatInputError ? error.code : "side-chat/group-send-failed");
    }
  }

  function handleCancel(payload) {
    try {
      const room = getRoomOrThrow(payload && payload.mainSessionId);
      const wantedRunId = payload && payload.runId;
      const active = [...activeRuns.values()].filter(item => item.room === room && (wantedRunId === undefined || item.runId === wantedRunId));
      for (const item of active) {
        item.stopReason = "cancelled";
        try { item.controller.abort(); } catch { /* ignore */ }
        settleRun(item, "cancelled", "", "cancelled by user");
      }
      return ok({ room: roomView(room), cancelled: active.map(item => item.runId) });
    } catch (error) { return fail(error, "side-chat/group-cancel-failed"); }
  }

  function handleRetry(payload) {
    let room;
    try {
      const mainSessionId = payload && payload.mainSessionId;
      room = getRoomOrThrow(mainSessionId);
      const runId = payload && payload.runId;
      const oldRun = room.runs.find(item => item.id === runId);
      if (!oldRun) throw new Error("run not found");
      const member = room.members.find(item => item.id === oldRun.memberId);
      if (!member) throw new Error("member no longer exists");
      const turn = room.turns.find(item => item.id === oldRun.turnId);
      if (!turn) throw new Error("turn not found");
      if (room.runs.some(item => item.memberId === member.id && item.turnId === turn.id && !TERMINAL_RUN_STATUSES.has(item.status))) {
        throw new Error("该成员本轮仍在运行");
      }
      const service = validateTargetsReady([member]);
      const parent = agentOf(mainSessionId);
      if (!acpDescriptor(member.providerName) && !parent) throw new Error("主会话当前未打开，无法启动子 Agent");
      let snapshotText = "";
      if (turn.includeMainContext) snapshotText = buildMainSnapshot(mainSessionId);
      const cwd = sessionCwd(mainSessionId);
      const parsed = parseSideChatInput(turn.text);
      const promptText = buildParticipantPrompt(member, turn.text, snapshotText, parsed.files);
      const { run } = startRun(room, turn, member, promptText, parent, service);
      persistRooms();
      void launchRun(room, member, run, promptText, parent, service, cwd);
      return ok({ room: roomView(room), runId: run.id });
    } catch (error) { return fail(error, "side-chat/group-retry-failed"); }
  }

  function handleSetContext(payload) {
    try {
      const room = getRoomOrThrow(payload && payload.mainSessionId);
      room.includeMainContext = payload && payload.includeMainContext === true;
      room.updatedAt = nowMs();
      persistRooms();
      return ok({ room: roomView(room), availableProviders: availableProviders() });
    } catch (error) {
      return fail(error, "side-chat/group-context-failed");
    }
  }

  function hasSubagentProvider(service, name) {
    if (!service) return false;
    try {
      if (typeof service.getProvider === "function") return Boolean(service.getProvider(name));
      if (service.providers && typeof service.providers.get === "function") return Boolean(service.providers.get(name));
      if (service.providers && typeof service.providers.has === "function") return service.providers.has(name);
    } catch { /* ignore */ }
    return false;
  }

  function mainAgentOptions(mainAgent) {
    try {
      const selection = mainAgent && mainAgent.model && typeof mainAgent.model.current === "function"
        ? mainAgent.model.current()
        : undefined;
      if (selection && typeof selection.provider === "string" && typeof selection.model === "string") {
        return {
          provider: selection.provider,
          model: selection.model,
          ...(selection.reasoningEffort !== undefined ? { reasoningEffort: selection.reasoningEffort } : {}),
        };
      }
    } catch { /* optional */ }
    return undefined;
  }

  function resolveMainParticipant(service, agentOf, mainSessionId, sideSessionId) {
    if (!service || typeof service.startActivation !== "function") throw new Error("子智能体服务不可用");
    const mainAgent = agentOf(mainSessionId);
    const sideAgent = sideSessionId && sideSessionId !== mainSessionId ? agentOf(sideSessionId) : undefined;
    if (sideAgent && hasSubagentProvider(service, "spawn")) {
      return {
        provider: "spawn",
        parent: sideAgent,
        inheritedMainContext: false,
        agentOptions: mainAgentOptions(mainAgent),
      };
    }
    if (mainAgent && hasSubagentProvider(service, "fork")) {
      return { provider: "fork", parent: mainAgent, inheritedMainContext: true, agentOptions: undefined };
    }
    throw new Error("当前 DSH 无法启动主会话参与者（需要 spawn 且侧聊 Agent 在线，或 fork 且主会话在线）");
  }

  function buildMainParticipantPrompt(userText, inheritedMainContext, snapshotText, fileRefs = []) {
    const lines = [
      "[Side group discussion — main session participant]",
      "You are the main conversation's agent invited into a side group chat because the user addressed you with @主会话 or @main.",
      "Answer the user directly and concisely. Do not assume other agents' replies.",
      "This is a side discussion; do not modify files or run mutating commands unless the user explicitly asks.",
    ];
    if (!inheritedMainContext && snapshotText !== "") {
      lines.push("The following is a read-only snapshot of the main conversation for reference:", snapshotText);
    }
    for (const line of fileReferenceLines(fileRefs)) lines.push(line);
    lines.push("User message:", userText);
    return lines.join(NL + NL);
  }

  function startNativeTurn(room, mainSessionId, text, targets, includeMain, includeMainContext, externalParent, mainPlan, service, cwd, fileRefs) {
    let snapshotText = "";
    if (includeMainContext) snapshotText = buildMainSnapshot(mainSessionId);
    let mainSnapshotText = "";
    if (includeMain && mainPlan && !mainPlan.inheritedMainContext) {
      mainSnapshotText = snapshotText || buildMainSnapshot(mainSessionId);
    }
    const now = nowMs();
    const turnId = "turn-" + randomUUID();
    const userMessage = { id: "msg-" + randomUUID(), role: "user", text, turnId, createdAt: now };
    room.messages.push(userMessage);
    const turn = {
      id: turnId,
      userMessageId: userMessage.id,
      text,
      memberIds: targets.map(member => member.id),
      includeMainContext,
      includeMain,
      createdAt: now,
      runIds: [],
    };
    room.turns.push(turn);
    const started = [];
    for (const member of targets) {
      const promptText = buildParticipantPrompt(member, text, snapshotText, fileRefs);
      const { run } = startRun(room, turn, member, promptText, externalParent, service);
      started.push({ run, member, promptText, parent: externalParent });
    }
    if (includeMain) {
      const mainMember = {
        id: MAIN_MEMBER_ID,
        providerName: mainPlan.provider,
        alias: MAIN_ALIAS,
        ...(mainPlan.agentOptions ? { agentOptions: mainPlan.agentOptions } : {}),
      };
      const promptText = buildMainParticipantPrompt(text, mainPlan.inheritedMainContext, mainSnapshotText, fileRefs);
      const { run } = startRun(room, turn, mainMember, promptText, mainPlan.parent, service);
      started.push({ run, member: mainMember, promptText, parent: mainPlan.parent });
    }
    room.updatedAt = now;
    persistRooms();
    for (const item of started) {
      void launchRun(room, item.member, item.run, item.promptText, item.parent, service, cwd);
    }
    return { room: roomView(room), turnId, runIds: started.map(item => item.run.id) };
  }

  async function nativeTurn(mainSessionId, text, options = {}) {
    const content = typeof text === "string" ? text.trim() : "";
    if (content === "") return undefined;
    const parsed = parseSideChatInput(content);
    assertValidSideChatInput(parsed);
    const tokens = parsed.mentions;
    for (const provider of availableProviders()) {
      if (!provider.compatible) continue;
      const names = [provider.name, provider.providerName, ...(Array.isArray(provider.aliases) ? provider.aliases : [])]
        .filter(name => typeof name === "string" && name !== "")
        .map(name => name.toLowerCase());
      if (!names.some(name => tokens.has(name))) continue;
      const canonical = provider.providerName || provider.name;
      const current = rooms.get(mainSessionId);
      if (current && current.members.some(member => sameProvider(member.providerName, canonical))) continue;
      handleAddMember({ mainSessionId, providerName: canonical });
    }
    const currentRoom = rooms.get(mainSessionId);
    const members = currentRoom ? currentRoom.members : [];
    const memberMentions = members.filter(member => memberMentioned(member, tokens));
    const mainMentioned = tokens.has("main") || tokens.has("主会话");
    const anyRecognized = memberMentions.length > 0 || mainMentioned;
    let targets;
    let includeMain;
    if (anyRecognized) {
      targets = memberMentions;
      includeMain = mainMentioned;
    } else {
      // ACP participants are explicit-target-only: they never join a no-@ broadcast.
      targets = members.filter(member => !acpDescriptor(member.providerName));
      includeMain = false;
      if (targets.length === 0) return undefined;
    }
    if (targets.length === 0 && !includeMain) return undefined;
    const room = currentRoom || ensureRoom(mainSessionId);
    const service = getSubagents();
    if (targets.length > 0) validateTargetsReady(targets);
    const directTargets = targets.filter(member => !acpDescriptor(member.providerName));
    let externalParent;
    if (directTargets.length > 0) {
      externalParent = agentOf(mainSessionId)
        || (typeof options.parentSessionId === "string" ? agentOf(options.parentSessionId) : undefined);
      if (!externalParent) throw new Error("当前会话未打开，无法启动子 Agent");
    }
    let mainPlan;
    if (includeMain) {
      mainPlan = resolveMainParticipant(service, agentOf, mainSessionId, options.parentSessionId);
    }
    const cwd = typeof options.cwd === "string" && options.cwd !== "" ? options.cwd : sessionCwd(mainSessionId);
    const started = startNativeTurn(room, mainSessionId, content, targets, includeMain, room.includeMainContext === true, externalParent, mainPlan, service, cwd, parsed.files);
    const runIds = started.runIds;
    const signal = options.signal;
    const cancelRuns = () => {
      for (const runId of runIds) handleCancel({ mainSessionId, runId });
    };
    if (signal && signal.aborted) cancelRuns();
    else if (signal) signal.addEventListener("abort", cancelRuns, { once: true });
    try {
      const results = await Promise.all(runIds.map(runId => waitForRun(room, runId)));
      return formatNativeResults(results);
    } finally {
      if (signal) signal.removeEventListener("abort", cancelRuns);
    }
  }

  function hasMembers(mainSessionId) {
    const room = rooms.get(mainSessionId);
    return Boolean(room && room.members.length > 0);
  }

  async function handle(endpoint, payload) {
    if (disposed) return fail(new Error("side chat plugin is unloading"), "side-chat/disposed");
    switch (endpoint) {
      case "group-room": return handleGroupRoom(payload);
      case "group-add-member": return handleAddMember(payload);
      case "group-remove-member": return handleRemoveMember(payload);
      case "group-send": return handleSend(payload);
      case "group-cancel": return handleCancel(payload);
      case "group-retry": return handleRetry(payload);
      case "group-set-context": return handleSetContext(payload);
      default: return fail(new Error("unknown group method " + JSON.stringify(endpoint)), "gateway/not-found");
    }
  }

  async function dispose() {
    if (disposed) return;
    disposed = true;
    const active = [...activeRuns.values()];
    for (const item of active) {
      item.stopReason = "unknown";
      try { item.controller.abort(); } catch { /* ignore */ }
      settleRun(item, "unknown", "", "interrupted by plugin unload");
    }
    activeRuns.clear();
    persistRooms();
  }

  return { handle, dispose, nativeTurn, hasMembers };
}

export { RUN_TIMEOUT_MS, ROOM_VERSION, normalizeRoom };
