// plugins/dsh-subagent-codex/src/index.ts
import z from "@deepseek-ai/schemastery";
import { MAX_TIMER_DELAY_MS } from "@deepseek-ai/dsh-timeout";
import {
  assertPositiveFinite,
  NO_START_CAPABILITIES,
  assertUsableCwd
} from "@deepseek-ai/dsh-subagent";

// plugins/dsh-subagent-codex/src/run.ts
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { brandString } from "@deepseek-ai/dsh-brand";

// plugins/dsh-subagent-codex/src/resolve.ts
import { spawnSync } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { posix, win32 } from "node:path";
var CODEX_ENV_OVERRIDE = "DSH_CODEX_COMMAND";
var MIN_HOST_CODEX_VERSION = "0.180.0";
function platformPath(platform) {
  return platform === "win32" ? win32 : posix;
}
function executableNames(platform = process.platform) {
  return platform === "win32" ? ["codex.exe", "codex.cmd", "codex.bat", "codex"] : ["codex"];
}
function searchDirectories(options = {}) {
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();
  const platform = options.platform ?? process.platform;
  const pathApi = platformPath(platform);
  const delimiter = platform === "win32" ? ";" : ":";
  const dirs = [];
  for (const entry of String(env.PATH ?? env.Path ?? "").split(delimiter)) {
    if (entry !== "") dirs.push(entry);
  }
  if (platform === "win32") {
    if (typeof env.APPDATA === "string" && env.APPDATA !== "") dirs.push(pathApi.join(env.APPDATA, "npm"));
    if (typeof env.LOCALAPPDATA === "string" && env.LOCALAPPDATA !== "") dirs.push(pathApi.join(env.LOCALAPPDATA, "Programs"));
    dirs.push(
      pathApi.join(home, ".local", "bin"),
      pathApi.join(home, "bin"),
      pathApi.join(home, "AppData", "Roaming", "npm"),
      pathApi.join(home, "AppData", "Local", "Programs")
    );
  } else {
    dirs.push(
      pathApi.join(home, ".local", "bin"),
      pathApi.join(home, "bin"),
      pathApi.join(home, ".npm-global", "bin"),
      "/opt/homebrew/bin",
      "/usr/local/bin",
      "/opt/local/bin"
    );
  }
  return [...new Set(dirs)];
}
function defaultProbe(path, platform) {
  try {
    if (!statSync(path).isFile()) return false;
    if (platform !== "win32") accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
function isExecutableFile(path, options = {}) {
  const platform = options.platform ?? process.platform;
  const probe = options.probe ?? defaultProbe;
  try {
    return probe(path, platform) === true;
  } catch {
    return false;
  }
}
function expandHome(value, home, pathApi) {
  if (value === "~") return home;
  if (value.startsWith("~/") || value.startsWith("~\\")) return pathApi.join(home, value.slice(2));
  return value;
}
function resolveCodexExecutable(options = {}) {
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();
  const platform = options.platform ?? process.platform;
  const pathApi = platformPath(platform);
  const probe = options.probe;
  const names = executableNames(platform);
  const configured = typeof options.command === "string" ? options.command.trim() : "";
  const envCommand = typeof env[CODEX_ENV_OVERRIDE] === "string" ? env[CODEX_ENV_OVERRIDE].trim() : "";
  const explicit = configured !== "" ? configured : envCommand;
  const explicitSource = configured !== "" ? "configured" : "env";
  if (explicit !== "") {
    const expanded = expandHome(explicit, home, pathApi);
    if (pathApi.isAbsolute(expanded) || expanded.includes("/") || expanded.includes("\\")) {
      if (isExecutableFile(expanded, { platform, probe })) return { ok: true, command: expanded, source: explicitSource };
      const from2 = explicitSource === "configured" ? "configured command" : CODEX_ENV_OVERRIDE;
      return { ok: false, error: `${from2} is not an executable file: ${expanded}. Fix it or clear it to auto-detect Codex.` };
    }
    const lookupNames = names.includes(explicit) ? names : [explicit];
    for (const dir of searchDirectories({ env, home, platform })) {
      for (const name2 of lookupNames) {
        const candidate = pathApi.join(dir, name2);
        if (isExecutableFile(candidate, { platform, probe })) return { ok: true, command: candidate, source: explicitSource };
      }
    }
    const from = explicitSource === "configured" ? "configured command" : CODEX_ENV_OVERRIDE;
    return { ok: false, error: `${from} "${explicit}" was not found in PATH or the usual install locations.` };
  }
  const pathValue = String(env.PATH ?? env.Path ?? "");
  const pathDirs = new Set(pathValue.split(platform === "win32" ? ";" : ":").filter((entry) => entry !== ""));
  for (const dir of searchDirectories({ env, home, platform })) {
    for (const name2 of names) {
      const candidate = pathApi.join(dir, name2);
      if (isExecutableFile(candidate, { platform, probe })) {
        return { ok: true, command: candidate, source: pathDirs.has(dir) ? "path" : "search" };
      }
    }
  }
  return {
    ok: false,
    error: `Codex CLI (codex) was not found. Install it (for example with "npm install -g @openai/codex"), verify with "codex --version", or set the provider's "command" option; the bundled Codex payload is used when available.`
  };
}
function parseCodexVersion(output) {
  if (typeof output !== "string") return void 0;
  const match = /(?:^|[^0-9A-Za-z])v?(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.-]+)?/u.exec(output);
  if (match === null) return void 0;
  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}`;
}
function versionAtLeast(version, minimum) {
  const parse = (value) => {
    const match = /^(\d+)\.(\d+)\.(\d+)/u.exec(value.trim());
    return match === null ? void 0 : [Number(match[1]), Number(match[2]), Number(match[3])];
  };
  const actual = parse(version);
  const required = parse(minimum);
  if (actual === void 0 || required === void 0) return false;
  for (let index = 0; index < 3; index += 1) {
    if (actual[index] > required[index]) return true;
    if (actual[index] < required[index]) return false;
  }
  return true;
}
function probeCodexVersion(command, options = {}) {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const timeoutMs = options.timeoutMs ?? 3e3;
  const spawnSyncImpl = options.spawnSyncImpl ?? spawnSync;
  const isShim = platform === "win32" && /\.(?:cmd|bat)$/iu.test(command);
  try {
    const result = spawnSyncImpl(command, ["--version"], {
      encoding: "utf8",
      env,
      timeout: timeoutMs,
      windowsHide: true,
      ...isShim ? { shell: true } : {}
    });
    if (result?.error !== void 0 && result.error !== null) {
      return { ok: false, error: "could not execute --version: " + result.error.message };
    }
    const output = `${result.stdout ?? ""}
${result.stderr ?? ""}`;
    if (result.status !== 0) {
      return { ok: false, error: `--version exited with status ${String(result.status ?? result.signal ?? "unknown")}` };
    }
    const version = parseCodexVersion(output);
    if (version === void 0) return { ok: false, error: "could not parse version from --version output" };
    return { ok: true, version };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
function selectCodexLaunch(options) {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const allowBundledFallback = options.allowBundledFallback !== false;
  const bundledLaunch = {
    kind: "bundled",
    command: options.bundled.command,
    version: options.bundled.version,
    source: "bundled"
  };
  const explicit = typeof options.command === "string" && options.command.trim() !== "" || typeof env[CODEX_ENV_OVERRIDE] === "string" && env[CODEX_ENV_OVERRIDE].trim() !== "";
  const resolved = resolveCodexExecutable({
    command: options.command,
    env,
    ...options.home === void 0 ? {} : { home: options.home },
    platform,
    ...options.probe === void 0 ? {} : { probe: options.probe }
  });
  if (!resolved.ok) {
    if (explicit || !allowBundledFallback) {
      return {
        ok: false,
        error: resolved.error + (allowBundledFallback ? "" : " Bundled fallback is disabled.")
      };
    }
    return { ok: true, launch: bundledLaunch };
  }
  const versionProbe = options.versionProbe ?? ((command) => probeCodexVersion(command, { env, platform }));
  const probed = versionProbe(resolved.command);
  const minVersion = options.minHostVersion ?? MIN_HOST_CODEX_VERSION;
  if (!probed.ok || !versionAtLeast(probed.version, minVersion)) {
    const reason = probed.ok ? `found ${probed.version}, require >= ${minVersion}` : probed.error;
    if (resolved.source === "configured" || resolved.source === "env" || !allowBundledFallback) {
      return {
        ok: false,
        error: `Codex CLI at ${resolved.command} is not usable (${reason}). Upgrade Codex or clear the command setting.`
      };
    }
    return { ok: true, launch: bundledLaunch };
  }
  return {
    ok: true,
    launch: {
      kind: "host",
      command: resolved.command,
      version: probed.version,
      source: resolved.source
    }
  };
}

// plugins/dsh-subagent-codex/src/run.ts
import {
  settleRunResult,
  subprocessRunHandle
} from "@deepseek-ai/dsh-subagent";

// plugins/dsh-subagent-codex/src/wire.ts
import { errorMessage } from "@deepseek-ai/dsh-error";
import { JsonRpcLineTransport } from "@deepseek-ai/dsh-sdk-protocol";
var THREAD_PERMISSION_PARAMS = {
  never: { approvalPolicy: "never" },
  "approve-for-me": {
    approvalPolicy: "on-request",
    approvalsReviewer: "auto_review",
    sandbox: "workspace-write"
  },
  "dangerously-bypass-approvals-and-sandbox": {
    approvalPolicy: "never",
    sandbox: "danger-full-access"
  }
};
function object(value, label) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`subagent-codex: app-server returned invalid ${label}`);
  }
  return value;
}
function string(value, label) {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`subagent-codex: app-server returned invalid ${label}`);
  }
  return value;
}
function unattendedDecision(params) {
  const available = params.availableDecisions;
  if (available === void 0 || available === null) return "decline";
  if (Array.isArray(available)) {
    if (available.includes("cancel")) return "cancel";
    if (available.includes("decline")) return "decline";
  }
  throw new Error("subagent-codex: app-server offered no unattended approval decision");
}
function numericHttpStatus(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 65535 ? value : void 0;
}
function objectFailureInfo(value) {
  const keys = Object.keys(value);
  const category = keys[0];
  if (keys.length !== 1 || category === void 0) {
    return { category: "unknown" };
  }
  const detail = value[category];
  if (detail === null || typeof detail !== "object" || Array.isArray(detail)) {
    return { category: "unknown" };
  }
  const fields = detail;
  switch (category) {
    case "httpConnectionFailed":
    case "responseStreamConnectionFailed":
    case "responseStreamDisconnected":
    case "responseTooManyFailedAttempts": {
      const httpStatus = numericHttpStatus(fields.httpStatusCode);
      return httpStatus === void 0 ? { category: "transport" } : { category: "transport", httpStatus };
    }
    case "activeTurnNotSteerable":
      return { category: "product-error" };
    default:
      return { category: "unknown" };
  }
}
function failureInfo(turn) {
  if (turn.status !== "failed") return { category: "unknown" };
  const error = turn.error;
  if (error === null || typeof error !== "object" || Array.isArray(error)) {
    return { category: "unknown" };
  }
  const info = error.codexErrorInfo;
  if (typeof info === "string") {
    switch (info) {
      case "contextWindowExceeded":
        return { category: "limit", maxTokens: true };
      case "sessionBudgetExceeded":
      case "usageLimitExceeded":
        return { category: "limit" };
      case "serverOverloaded":
      case "internalServerError":
        return { category: "service" };
      case "cyberPolicy":
      case "misalignmentPolicyViolation":
      case "unauthorized":
        return { category: "access-policy" };
      case "badRequest":
      case "threadRollbackFailed":
      case "other":
        return { category: "product-error" };
      case "sandboxError":
        return { category: "access-policy", sandboxFailure: true };
      default:
        return { category: "unknown" };
    }
  }
  return info !== null && typeof info === "object" && !Array.isArray(info) ? objectFailureInfo(info) : { category: "unknown" };
}
function unattendedDiagnostic(mode, request, decision, reason) {
  return `Codex unattended decision (mode: ${mode}; request: ${request}; decision: ${decision}): ${reason}`;
}
function thrown(value) {
  return value instanceof Error ? value : new Error(String(value));
}
function abortError(signal) {
  return signal.reason instanceof Error ? signal.reason : new Error(`subagent-codex: app-server request aborted: ${errorMessage(signal.reason)}`);
}
async function raceAbort(pending, signal) {
  if (signal.aborted) {
    void pending.catch(() => {
    });
    throw abortError(signal);
  }
  let rejectAbort;
  const aborted = new Promise((_resolve, reject) => {
    rejectAbort = reject;
  });
  const onAbort = () => {
    rejectAbort(abortError(signal));
  };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    return await Promise.race([pending, aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}
var CodexAppServerWire = class {
  constructor(input, output, permissionMode, model) {
    this.input = input;
    this.permissionMode = permissionMode;
    this.model = model;
    this.transport = new JsonRpcLineTransport(input, output);
    void this.fatal.promise.catch(() => {
    });
    this.transport.onRequest((method, params) => this.handleServerRequest(method, params));
    this.transport.onNotification((method, params) => {
      try {
        this.handleNotification(method, params);
      } catch (error) {
        this.fail(thrown(error));
      }
    });
    this.input.on("error", this.onInputError);
    this.input.on("end", this.onInputEnd);
    output.on("error", this.onOutputError);
  }
  transport;
  fatal = Promise.withResolvers();
  threadId;
  turnId;
  pendingTurnId;
  turnCompleted;
  earlyTurnNotifications = [];
  lastFinalAnswer;
  lastPartialAnswer;
  lastUnphasedAnswer;
  diagnostic;
  failure;
  /** Model and reasoning effort reported by the app-server's `thread/start` response. */
  threadModel;
  threadReasoningEffort;
  /** Latest protocol-reported token usage for this thread. */
  tokenUsage;
  /** Latest account rate-limit snapshot reported by the app-server. */
  rateLimits;
  diagnosticOrder = 0;
  observationOrder = 0;
  pendingDiagnostic;
  inputEnded = false;
  terminalObserved = false;
  closed = false;
  /** Start reading app-server frames. */
  start() {
    this.transport.start();
  }
  /**
   * Whether protocol output ended before a terminal turn notification.
   * @returns `true` only for an early protocol close without a terminal turn.
   */
  endedBeforeTerminal() {
    return this.inputEnded && !this.terminalObserved;
  }
  /**
   * Perform the required app-server initialize/initialized handshake.
   * @param signal - unpublished-start cancellation.
   */
  async initialize(signal) {
    object(await this.guarded(this.transport.request("initialize", {
      clientInfo: {
        name: "deepseek-harness",
        title: "DeepSeek Harness",
        version: "0.0.1"
      },
      capabilities: {
        experimentalApi: false,
        requestAttestation: false
      }
    }, signal), signal), "initialize response");
    this.transport.notify("initialized");
    await this.guarded(this.transport.flush(), signal);
  }
  /**
   * Create the run's private ephemeral thread and retain its identity.
   * @param cwd - selected child working directory.
   * @param signal - unpublished-start cancellation.
   */
  async startThread(cwd, signal) {
    const response = object(await this.guarded(this.transport.request("thread/start", {
      cwd,
      ephemeral: true,
      ...this.model === void 0 ? {} : { model: this.model },
      ...THREAD_PERMISSION_PARAMS[this.permissionMode]
    }, signal), signal), "thread/start response");
    const thread = object(response.thread, "thread/start thread");
    const id = string(thread.id, "thread/start thread id");
    if (thread.ephemeral !== true) {
      throw new Error("subagent-codex: app-server did not create an ephemeral thread");
    }
    if (typeof thread.model === "string" && thread.model.length > 0) this.threadModel = thread.model;
    if (typeof thread.reasoningEffort === "string" && thread.reasoningEffort.length > 0) {
      this.threadReasoningEffort = thread.reasoningEffort;
    }
    this.threadId = id;
  }
  /**
   * Submit the one text-only task and wait for this thread/turn's authoritative
   * terminal notification.
   * @param texts - already validated task text blocks.
   * @param signal - local cancellation for the published run.
   * @returns the shared subagent result.
   */
  async runTurn(texts, signal) {
    const completion = Promise.withResolvers();
    this.turnCompleted = completion;
    const threadId = this.threadId;
    try {
      const response = object(await this.guarded(this.transport.request("turn/start", {
        threadId,
        input: texts.map((text) => ({ type: "text", text, text_elements: [] }))
      }, signal), signal), "turn/start response");
      const turn = object(response.turn, "turn/start turn");
      this.commitTurnId(string(turn.id, "turn/start turn id"));
    } catch (error) {
      this.recordFailure({ stage: "turn-start", category: "unknown" });
      throw error;
    }
    let completed;
    let terminal;
    try {
      completed = await this.guarded(completion.promise, signal);
      terminal = object(completed.params.turn, "turn/completed turn");
    } catch (error) {
      this.recordFailure({ stage: "turn", category: "unknown" });
      throw error;
    }
    const status = terminal.status;
    if (status !== "completed") {
      const parsed = failureInfo(terminal);
      this.recordFailure(parsed.httpStatus === void 0 ? { stage: "turn", category: parsed.category } : {
        stage: "turn",
        category: parsed.category,
        httpStatus: parsed.httpStatus
      });
      if (parsed.sandboxFailure) {
        this.recordDiagnostic(
          "sandbox execution",
          "failed",
          "Codex reported a sandbox failure",
          completed.order
        );
      }
      if (parsed.maxTokens) {
        return { output: this.collectOutput(), stopReason: "max-tokens" };
      }
      const detail = status === "failed" ? `: ${parsed.category}` : "";
      throw new Error(`subagent-codex: Codex turn ended with status ${String(status)}${detail}`);
    }
    const output = this.collectOutput();
    if (output.length === 0) {
      this.recordFailure({ stage: "turn", category: "invalid-result" });
      throw new Error("subagent-codex: Codex completed without an answer");
    }
    const usage = this.collectUsageDiagnostic(terminal.durationMs);
    return {
      output,
      stopReason: "completed",
      ...usage === void 0 ? {} : { diagnostic: usage }
    };
  }
  /**
   * Build one compact, model-visible usage line from protocol-reported data.
   * Token counts come from `thread/tokenUsage/updated`; account limits from
   * `account/rateLimits/updated`. Returns undefined when none was observed.
   * @param durationMs - terminal turn duration reported by `turn/completed`.
   * @returns safe usage diagnostic text, or undefined.
   */
  collectUsageDiagnostic(durationMs) {
    const parts = [];
    if (this.threadModel !== void 0) {
      parts.push(`model=${this.threadModel}${this.threadReasoningEffort === void 0 ? "" : ` (${this.threadReasoningEffort})`}`);
    }
    const usage = this.tokenUsage;
    if (usage !== void 0) {
      const total = typeof usage.total === "object" && usage.total !== null && !Array.isArray(usage.total) ? usage.total : void 0;
      if (total !== void 0) {
        const fields = [];
        for (const [label, key] of [
          ["total", "totalTokens"],
          ["input", "inputTokens"],
          ["cached", "cachedInputTokens"],
          ["output", "outputTokens"],
          ["reasoning", "reasoningOutputTokens"]
        ]) {
          const value = total[key];
          if (typeof value === "number" && Number.isFinite(value)) fields.push(`${label}=${value}`);
        }
        if (fields.length > 0) parts.push(`tokens ${fields.join(" ")}`);
      }
      const window = usage.modelContextWindow;
      if (typeof window === "number" && Number.isFinite(window)) parts.push(`context_window=${window}`);
    }
    const limits = this.rateLimits;
    if (limits !== void 0) {
      const windows = [];
      for (const [label, key] of [["5h", "primary"], ["7d", "secondary"]]) {
        const entry = limits[key];
        if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
        const used = entry.usedPercent;
        if (typeof used === "number" && Number.isFinite(used)) windows.push(`${label}:${used}%`);
      }
      const plan = typeof limits.planType === "string" ? limits.planType : void 0;
      if (windows.length > 0 || plan !== void 0) {
        parts.push(`limit=${[plan, ...windows].filter(Boolean).join(" ")}`);
      }
    }
    if (typeof durationMs === "number" && Number.isFinite(durationMs) && durationMs >= 0) {
      parts.push(`duration=${Number((durationMs / 1e3).toFixed(2))}s`);
    }
    return parts.length === 0 ? void 0 : `Usage: ${parts.join("; ")}`;
  }
  /**
   * Best-effort remote cancellation. Local settlement and process teardown
   * remain authoritative when the child no longer accepts protocol requests.
   */
  interrupt() {
    if (this.threadId === void 0 || this.turnId === void 0 || this.closed) return;
    void this.transport.request("turn/interrupt", {
      threadId: this.threadId,
      turnId: this.turnId
    }).catch(() => {
    });
  }
  /**
   * The best non-commentary answer observed so far, preserving exact bytes:
   * the latest `final_answer`, else the latest `partial_answer`, else the
   * latest nullable-phase message.
   * @returns the selected text block, if any.
   */
  collectOutput() {
    const selected = this.lastFinalAnswer ?? this.lastPartialAnswer ?? this.lastUnphasedAnswer;
    return selected !== void 0 && selected.trim().length > 0 ? [{ type: "text", text: selected }] : [];
  }
  /**
   * The latest safe unattended permission fact observed for this run.
   * @returns provider-authored diagnostic text, when one was observed.
   */
  collectDiagnostic() {
    return this.diagnostic;
  }
  /**
   * The structured failure fact observed for this published turn.
   * Call only after a non-completed return or rejection from {@link runTurn}.
   * @returns the fixed stage/category pair and optional HTTP status.
   */
  collectFailure() {
    return this.failure;
  }
  /** Detach JSON-RPC listeners and reject outstanding requests. Idempotent. */
  close() {
    if (this.closed) return;
    this.closed = true;
    this.input.off("end", this.onInputEnd);
    this.transport.close();
  }
  async guarded(pending, signal) {
    const withFatal = Promise.race([this.fatal.promise, pending]);
    return raceAbort(withFatal, signal);
  }
  fail(error) {
    this.fatal.reject(error);
  }
  onInputError = (error) => {
    this.fail(error);
  };
  onOutputError = (error) => {
    this.fail(error);
  };
  onInputEnd = () => {
    this.inputEnded = true;
    this.fail(new Error("subagent-codex: app-server protocol stream closed"));
  };
  observePendingTurnId(id) {
    if (this.turnCompleted === void 0) {
      throw new Error("subagent-codex: app-server referenced a turn before turn/start");
    }
    if (this.pendingTurnId !== void 0 && this.pendingTurnId !== id) {
      throw new Error("subagent-codex: app-server referenced conflicting turns");
    }
    this.pendingTurnId = id;
  }
  commitTurnId(id) {
    if (this.pendingTurnId !== void 0 && this.pendingTurnId !== id) {
      throw new Error("subagent-codex: turn/start response did not match the active turn");
    }
    this.turnId = id;
    const pendingDiagnostic = this.pendingDiagnostic;
    this.pendingDiagnostic = void 0;
    if (pendingDiagnostic !== void 0) {
      this.recordDiagnostic(
        pendingDiagnostic.request,
        pendingDiagnostic.decision,
        pendingDiagnostic.reason,
        pendingDiagnostic.order
      );
    }
    const notifications = this.earlyTurnNotifications.splice(0);
    for (const notification of notifications) {
      this.handleNotification(
        notification.method,
        notification.params,
        notification.order
      );
    }
  }
  /**
   * Validate the request's thread and turn association.
   * @returns `true` when the matching turn is still provisional, so the caller
   * defers its diagnostic until `commitTurnId()`.
   */
  validateRunIds(params, nullableTurn = false) {
    if (params.threadId !== this.threadId) {
      throw new Error("subagent-codex: app-server request referenced another thread");
    }
    if (nullableTurn && params.turnId === null) return false;
    const id = string(params.turnId, "server request turn id");
    if (this.turnId === void 0) {
      this.observePendingTurnId(id);
      return true;
    }
    if (id !== this.turnId) {
      throw new Error("subagent-codex: app-server request referenced another turn");
    }
    return false;
  }
  recordRequestDiagnostic(provisional, request, decision, reason) {
    const order = this.nextObservationOrder();
    if (provisional) {
      this.pendingDiagnostic = {
        order,
        request,
        decision,
        reason
      };
      return;
    }
    this.recordDiagnostic(request, decision, reason, order);
  }
  recordDiagnostic(request, decision, reason, order = this.nextObservationOrder()) {
    if (order < this.diagnosticOrder) return;
    this.diagnosticOrder = order;
    this.diagnostic = unattendedDiagnostic(
      this.permissionMode,
      request,
      decision,
      reason
    );
  }
  recordFailure(facts) {
    this.failure = facts;
  }
  nextObservationOrder() {
    this.observationOrder += 1;
    return this.observationOrder;
  }
  recordDeclinedItem(item, order) {
    if (item.type === "commandExecution" && item.status === "declined") {
      this.recordDiagnostic(
        "command execution",
        "declined",
        "Codex declined the command under the selected permission mode",
        order
      );
      return true;
    }
    if (item.type === "fileChange" && item.status === "declined") {
      this.recordDiagnostic(
        "file change",
        "declined",
        "Codex declined the file change under the selected permission mode",
        order
      );
      return true;
    }
    return false;
  }
  handleServerRequest(method, params) {
    try {
      switch (method) {
        case "item/commandExecution/requestApproval": {
          const provisional = this.validateRunIds(params);
          const decision = unattendedDecision(params);
          this.recordRequestDiagnostic(
            provisional,
            "command approval",
            decision === "cancel" ? "cancelled" : "declined",
            "the provider does not grant interactive approval"
          );
          return Promise.resolve({ decision });
        }
        case "item/fileChange/requestApproval": {
          const provisional = this.validateRunIds(params);
          const decision = unattendedDecision(params);
          this.recordRequestDiagnostic(
            provisional,
            "file approval",
            decision === "cancel" ? "cancelled" : "declined",
            "the provider does not grant interactive approval"
          );
          return Promise.resolve({ decision });
        }
        case "item/permissions/requestApproval":
          this.recordRequestDiagnostic(
            this.validateRunIds(params),
            "permission grant",
            "denied",
            "the provider grants no additional turn permissions"
          );
          return Promise.resolve({ permissions: {}, scope: "turn" });
        case "item/tool/requestUserInput":
          this.recordRequestDiagnostic(
            this.validateRunIds(params),
            "user input",
            "empty response",
            "the provider does not collect interactive answers"
          );
          return Promise.resolve({ answers: {} });
        case "mcpServer/elicitation/request":
          this.recordRequestDiagnostic(
            this.validateRunIds(params, true),
            "MCP elicitation",
            "declined",
            "the provider does not collect interactive MCP input"
          );
          return Promise.resolve({ action: "decline", content: null, _meta: null });
        default:
          throw new Error(`subagent-codex: unsupported app-server request ${JSON.stringify(method)}`);
      }
    } catch (error) {
      const normalized = thrown(error);
      this.fail(normalized);
      return Promise.reject(normalized);
    }
  }
  handleNotification(method, params, order) {
    if (method === "thread/tokenUsage/updated") {
      if (params.threadId === this.threadId) {
        this.tokenUsage = typeof params.tokenUsage === "object" && params.tokenUsage !== null && !Array.isArray(params.tokenUsage) ? params.tokenUsage : void 0;
      }
      return;
    }
    if (method === "account/rateLimits/updated") {
      this.rateLimits = typeof params.rateLimits === "object" && params.rateLimits !== null && !Array.isArray(params.rateLimits) ? params.rateLimits : void 0;
      return;
    }
    if (method === "turn/started") {
      const threadId2 = string(params.threadId, "turn/started thread id");
      if (threadId2 !== this.threadId) return;
      const turn2 = object(params.turn, "turn/started turn");
      if (this.turnCompleted !== void 0 && this.turnId === void 0) {
        this.observePendingTurnId(string(turn2.id, "turn/started turn id"));
      }
      return;
    }
    if (method === "item/completed") {
      const threadId2 = string(params.threadId, "item/completed thread id");
      if (threadId2 !== this.threadId) return;
      const id2 = string(params.turnId, "item/completed turn id");
      if (this.turnId === void 0) {
        if (this.turnCompleted !== void 0) {
          this.observePendingTurnId(id2);
          this.earlyTurnNotifications.push({
            method,
            params,
            order: this.nextObservationOrder()
          });
        }
        return;
      }
      if (id2 !== this.turnId) return;
      const item = object(params.item, "item/completed item");
      if (this.recordDeclinedItem(item, order)) return;
      if (item.type !== "agentMessage") return;
      const text = typeof item.text === "string" ? item.text : (() => {
        throw new Error("subagent-codex: app-server returned an invalid agent message");
      })();
      if (item.phase === "final_answer") {
        this.lastFinalAnswer = text;
      } else if (item.phase === "partial_answer") {
        this.lastPartialAnswer = text;
      } else if (item.phase === null) {
        this.lastUnphasedAnswer = text;
      } else if (item.phase !== "commentary") {
        throw new Error(`subagent-codex: app-server returned an unknown agent message phase ${JSON.stringify(item.phase)}`);
      }
      return;
    }
    if (method !== "turn/completed") return;
    const threadId = string(params.threadId, "turn/completed thread id");
    if (threadId !== this.threadId) return;
    const turn = object(params.turn, "turn/completed turn");
    const id = string(turn.id, "turn/completed turn id");
    const turnCompleted = this.turnCompleted;
    if (turnCompleted === void 0) return;
    if (this.turnId === void 0) {
      this.observePendingTurnId(id);
      this.earlyTurnNotifications.push({
        method,
        params,
        order: this.nextObservationOrder()
      });
      return;
    }
    if (id !== this.turnId) return;
    this.terminalObserved = true;
    if (!["completed", "interrupted", "failed"].includes(String(turn.status))) {
      throw new Error(`subagent-codex: app-server returned invalid terminal turn status ${String(turn.status)}`);
    }
    turnCompleted.resolve({
      params,
      order: order ?? this.nextObservationOrder()
    });
  }
};

// plugins/dsh-subagent-codex/src/run.ts
var DEFAULT_DISPOSE_GRACE_MS = 3e3;
var codexPackageJsonPath = createRequire(import.meta.url).resolve("@openai/codex/package.json");
var codexPackageManifest = JSON.parse(
  readFileSync(codexPackageJsonPath, "utf8")
);
var CODEX_PACKAGE_BIN = resolve(
  dirname(codexPackageJsonPath),
  codexPackageManifest.bin.codex
);
var CODEX_PACKAGE_VERSION = codexPackageManifest.version ?? "unknown";
var CODEX_PERMISSION_MODES = [
  "never",
  "approve-for-me",
  "dangerously-bypass-approvals-and-sandbox"
];
var DEFAULT_CODEX_PERMISSION_MODE = "never";
function failureDiagnostic(facts) {
  const fields = [
    "product: Codex",
    `stage: ${facts.stage}`,
    `category: ${facts.category}`
  ];
  if (facts.httpStatus !== void 0) {
    fields.push(`HTTP status: ${facts.httpStatus}`);
  }
  const processFields = [
    ["exit code", facts.outcome?.exitCode],
    ["signal", facts.outcome?.signal]
  ];
  for (const [label, value] of processFields) {
    if (value !== null && value !== void 0) fields.push(`${label}: ${value}`);
  }
  return `Product subagent failure (${fields.join("; ")})`;
}
var CodexRunFailure = class extends Error {
  constructor(facts, cause) {
    super(
      `subagent-codex: ${failureDiagnostic(facts)}`,
      cause === void 0 ? void 0 : { cause }
    );
    this.facts = facts;
    this.name = "CodexRunFailure";
  }
};
function codexStartupFailure(cause) {
  return new CodexRunFailure({
    stage: "initialize",
    category: "unknown"
  }, cause);
}
function bundledCodexLaunch() {
  return {
    kind: "bundled",
    command: CODEX_PACKAGE_BIN,
    version: CODEX_PACKAGE_VERSION,
    source: "bundled"
  };
}
function resolveCodexLaunch(options = {}) {
  return selectCodexLaunch({
    ...options,
    bundled: { command: CODEX_PACKAGE_BIN, version: CODEX_PACKAGE_VERSION }
  });
}
function codexAppServerArgv(launch = bundledCodexLaunch()) {
  if (launch.kind === "bundled") return [process.execPath, CODEX_PACKAGE_BIN, "app-server", "--stdio"];
  return [launch.command, "app-server", "--stdio"];
}
function thrown2(value) {
  return value instanceof Error ? value : new Error(String(value));
}
function textTask(prompt) {
  if (prompt.length === 0) {
    throw new Error("subagent-codex: the one-shot task must contain only text blocks");
  }
  const texts = [];
  for (const block of prompt) {
    if (block.type !== "text") {
      throw new Error("subagent-codex: the one-shot task must contain only text blocks");
    }
    texts.push(block.text);
  }
  if (texts.every((text) => text.trim().length === 0)) {
    throw new Error("subagent-codex: the one-shot task must not be empty");
  }
  return texts;
}
async function disposeCodexChild(wire, child) {
  wire.close();
  let outcome;
  void child.done.then(
    (value) => {
      outcome = value;
    },
    () => {
    }
  );
  try {
    child.stdin?.end();
  } catch (_stdinAlreadyClosed) {
  }
  child.terminate();
  try {
    await child.waitForExit();
  } catch (error) {
    throw new CodexRunFailure({
      stage: "teardown",
      category: "unknown",
      outcome
    }, thrown2(error));
  }
  await child.done.catch(() => {
  });
}
async function startCodexRun(request, spec) {
  const texts = textTask(request.prompt);
  if (request.signal.aborted) {
    throw new Error("subagent-codex: request was aborted before app-server startup");
  }
  let child;
  try {
    child = spec.spawn({
      argv: codexAppServerArgv(spec.launch),
      cwd: spec.cwd,
      stdio: { stdin: "pipe", stdout: "pipe", stderr: "pipe" },
      graceMs: spec.disposeGraceMs,
      env: spec.env
    });
  } catch (error) {
    throw new CodexRunFailure({
      stage: "initialize",
      category: "unknown"
    }, thrown2(error));
  }
  const wire = new CodexAppServerWire(
    child.stdout,
    child.stdin,
    spec.permissionMode,
    spec.model
  );
  const onStderr = (chunk) => {
    const bytes = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    try {
      writeFileSync(process.stderr.fd, bytes);
    } catch (_hostStderrWriteFailed) {
    }
  };
  const onStderrError = () => {
  };
  child.stderr?.on("data", onStderr);
  child.stderr?.on("error", onStderrError);
  const disposeProcess = async () => {
    try {
      await disposeCodexChild(wire, child);
      await new Promise((resolve2) => {
        setImmediate(resolve2);
      });
    } finally {
      child.stderr?.off("data", onStderr);
      child.stderr?.off("error", onStderrError);
    }
  };
  let processFailureFacts;
  const processFailure = child.done.then(
    (outcome) => {
      processFailureFacts = {
        stage: "process",
        category: "process",
        outcome
      };
      throw new CodexRunFailure(processFailureFacts);
    },
    (error) => {
      processFailureFacts = {
        stage: "process",
        category: "unknown"
      };
      throw new CodexRunFailure(processFailureFacts, thrown2(error));
    }
  );
  processFailure.catch(() => {
  });
  const runAbort = new AbortController();
  const requestCancel = () => {
    if (runAbort.signal.aborted) return;
    runAbort.abort(new Error("subagent-codex: run cancelled locally"));
    wire.interrupt();
  };
  const onAbort = () => {
    requestCancel();
  };
  request.signal.addEventListener("abort", onAbort, { once: true });
  let startupStage = "initialize";
  try {
    wire.start();
    await Promise.race([wire.initialize(request.signal), processFailure]);
    startupStage = "thread-start";
    await Promise.race([wire.startThread(spec.cwd, request.signal), processFailure]);
  } catch (error) {
    request.signal.removeEventListener("abort", onAbort);
    const cancelledBeforeCleanup = runAbort.signal.aborted;
    if (!(error instanceof CodexRunFailure) && !cancelledBeforeCleanup) {
      await new Promise((resolve2) => {
        setImmediate(resolve2);
      });
    }
    const failure = new CodexRunFailure({
      stage: startupStage,
      category: "unknown",
      outcome: error instanceof CodexRunFailure ? error.facts.outcome : processFailureFacts?.outcome
    }, thrown2(error));
    try {
      await disposeProcess();
    } catch (disposeError) {
      const cleanupFailure = thrown2(disposeError);
      throw new AggregateError(
        [failure, cleanupFailure],
        `${failure.message}; ${cleanupFailure.message}`
      );
    }
    if (cancelledBeforeCleanup) {
      throw new Error("subagent-codex: request was aborted before run publication");
    }
    try {
      request.signal.throwIfAborted();
    } catch {
      throw new Error("subagent-codex: request was aborted before run publication");
    }
    throw failure;
  }
  const collectOutput = () => wire.collectOutput();
  let diagnostic;
  const recordFailureDiagnostic = (facts) => {
    const failure = failureDiagnostic(facts);
    const permission = wire.collectDiagnostic();
    diagnostic = permission === void 0 ? failure : `${failure}
${permission}`;
    return diagnostic;
  };
  const withProcessOutcome = (facts) => {
    const outcome = processFailureFacts?.outcome;
    return outcome === void 0 ? facts : { ...facts, outcome };
  };
  const publishedProcessFailure = processFailure.catch(
    async (error) => {
      await new Promise((resolve2) => {
        setImmediate(resolve2);
      });
      throw error;
    }
  );
  const result = settleRunResult({
    attempt: async () => {
      try {
        const terminal = await Promise.race([
          wire.runTurn(texts, runAbort.signal),
          publishedProcessFailure
        ]);
        if (terminal.stopReason === "completed") return terminal;
        await new Promise((resolve2) => {
          setImmediate(resolve2);
        });
        const facts = withProcessOutcome(wire.collectFailure());
        return { ...terminal, diagnostic: recordFailureDiagnostic(facts) };
      } catch (error) {
        await new Promise((resolve2) => {
          setImmediate(resolve2);
        });
        const endedBeforeTerminal = wire.endedBeforeTerminal();
        if (endedBeforeTerminal && processFailureFacts === void 0 && !runAbort.signal.aborted) {
          try {
            if (await child.waitForExit(AbortSignal.timeout(Math.ceil(spec.disposeGraceMs)))) await child.done;
          } catch (_exitObservationFailed) {
          }
        }
        const facts = error instanceof CodexRunFailure ? error.facts : endedBeforeTerminal && processFailureFacts !== void 0 ? processFailureFacts : withProcessOutcome(wire.collectFailure());
        recordFailureDiagnostic(facts);
        throw error instanceof CodexRunFailure ? error : new CodexRunFailure(facts, thrown2(error));
      }
    },
    collectOutput,
    collectDiagnostic: () => diagnostic,
    cancelled: () => runAbort.signal.aborted,
    onError: spec.onError,
    signal: request.signal,
    onAbort
  });
  return subprocessRunHandle({
    id: brandString(randomUUID()),
    result,
    signal: request.signal,
    onAbort,
    requestCancel,
    teardown: disposeProcess
  });
}

// plugins/dsh-subagent-codex/src/index.ts
var name = "subagent-codex";
var inject = ["subagents", "subprocess"];
var DEFAULT_PROVIDER_NAME = "codex";
var Config = z.object({
  providerName: z.string().min(1).default(DEFAULT_PROVIDER_NAME),
  model: z.string().min(1),
  command: z.string().default(""),
  allowBundledFallback: z.boolean().default(true),
  env: z.dict(z.string()).default({}),
  permissionMode: z.union([...CODEX_PERMISSION_MODES]).default(DEFAULT_CODEX_PERMISSION_MODE),
  disposeGraceMs: z.number().default(DEFAULT_DISPOSE_GRACE_MS)
});
var CodexProvider = class {
  constructor(name2, ctx, config) {
    this.name = name2;
    this.ctx = ctx;
    this.config = config;
  }
  capabilities = NO_START_CAPABILITIES;
  inheritsParentContext = false;
  resolvedLaunch;
  resolveLaunch() {
    if (this.resolvedLaunch !== void 0) return this.resolvedLaunch;
    const resolved = resolveCodexLaunch({
      command: this.config.command,
      allowBundledFallback: this.config.allowBundledFallback
    });
    if (!resolved.ok) throw new Error("subagent-codex: " + resolved.error);
    this.resolvedLaunch = resolved.launch;
    return this.resolvedLaunch;
  }
  start(request) {
    let cwd;
    try {
      cwd = assertUsableCwd("subagent-codex", "child cwd", request.cwd);
    } catch (error) {
      if (request.signal.aborted) {
        throw new Error(
          "subagent-codex: request was aborted before app-server startup"
        );
      }
      throw codexStartupFailure(error);
    }
    const launch = this.resolveLaunch();
    const spec = {
      cwd,
      ...this.config.model === void 0 ? {} : { model: this.config.model },
      permissionMode: this.config.permissionMode,
      env: this.config.env,
      disposeGraceMs: this.config.disposeGraceMs,
      launch,
      spawn: (spawnSpec) => this.ctx.subprocess.spawn(spawnSpec),
      onError: (error, stopReason) => {
        this.ctx.logger.warn(
          `subagent-codex "${this.name}": child run failed (${stopReason}): ${error.message}`
        );
      }
    };
    return startCodexRun(request, spec);
  }
};
function apply(ctx, config) {
  const resolved = {
    providerName: config.providerName ?? DEFAULT_PROVIDER_NAME,
    ...config.model === void 0 ? {} : { model: config.model },
    command: config.command ?? "",
    allowBundledFallback: config.allowBundledFallback ?? true,
    env: config.env,
    permissionMode: config.permissionMode ?? DEFAULT_CODEX_PERMISSION_MODE,
    disposeGraceMs: config.disposeGraceMs
  };
  assertPositiveFinite(
    "subagent-codex",
    "disposeGraceMs",
    resolved.disposeGraceMs
  );
  if (resolved.disposeGraceMs > MAX_TIMER_DELAY_MS) {
    throw new Error(
      `subagent-codex: disposeGraceMs must be no greater than ${MAX_TIMER_DELAY_MS}`
    );
  }
  ctx.subagents.registerProvider(new CodexProvider(
    resolved.providerName,
    ctx,
    resolved
  ));
}
export {
  CODEX_ENV_OVERRIDE,
  Config,
  MIN_HOST_CODEX_VERSION,
  apply,
  codexAppServerArgv,
  executableNames,
  inject,
  name,
  parseCodexVersion,
  probeCodexVersion,
  resolveCodexExecutable,
  resolveCodexLaunch,
  searchDirectories,
  versionAtLeast
};
