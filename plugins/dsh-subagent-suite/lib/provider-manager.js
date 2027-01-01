/**
 * dsh-subagent-suite — modular ProviderManager.
 *
 * Each provider adapter stays an internal module (copied/adapted from the
 * standalone MIT plugins). Providers are disabled unless their suite config
 * explicitly sets enabled: true. Codex is imported lazily so its optional
 * @openai/codex dependency cannot break the suite or the other providers.
 * Existing externally registered providers with the same providerName are
 * reused and never registered twice.
 */
import * as antigravityProvider from "./providers/antigravity/index.js";
import * as piProvider from "./providers/pi/index.js";
import * as zcodeProvider from "./providers/zcode/index.js";

const DEFINITIONS = [
  { id: "codex", providerName: "codex", label: "Codex", lazy: true, load: () => import("./providers/codex/index.js") },
  { id: "antigravity", providerName: "antigravity", label: "Antigravity", module: antigravityProvider },
  { id: "pi", providerName: "pi", label: "Pi", module: piProvider },
  { id: "zcode", providerName: "zcode", label: "ZCode", module: zcodeProvider },
];

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function compatible(provider) {
  return Boolean(provider && provider.continuable !== true && typeof provider.start === "function");
}

export function installProviderManager(ctx, rawConfig) {
  const configs = rawConfig && typeof rawConfig === "object" ? rawConfig : {};
  const records = new Map();
  let disposed = false;
  const warn = (message) => {
    try { ctx.logger?.warn?.("dsh-subagent-suite: " + message); } catch { /* ignore */ }
  };

  function getService() {
    try { return ctx.subagents || (typeof ctx.get === "function" ? ctx.get("subagents") : undefined); } catch { return undefined; }
  }

  function getProvider(name) {
    const service = getService();
    if (!service || typeof service.getProvider !== "function") return undefined;
    try { return service.getProvider(name); } catch { return undefined; }
  }

  function registerProvider(record, module, providerConfig, providerName) {
    if (disposed) {
      record.issue = "suite disposed before provider load";
      return;
    }
    try {
      if (typeof module.apply !== "function") throw new Error("provider module has no apply()");
      module.apply(ctx, providerConfig);
      record.managed = true;
      const provider = getProvider(providerName);
      if (!provider) record.issue = "provider was not registered by adapter";
      else if (!compatible(provider)) record.issue = "provider is not a one-shot provider with start()";
      else record.issue = null;
    } catch (error) {
      record.managed = false;
      record.issue = errorMessage(error);
      warn("provider " + record.id + " failed to load: " + record.issue);
    }
  }

  for (const definition of DEFINITIONS) {
    const raw = configs[definition.id] && typeof configs[definition.id] === "object" ? configs[definition.id] : {};
    const enabled = raw.enabled === true;
    const providerName = typeof raw.providerName === "string" && raw.providerName.trim() !== "" ? raw.providerName.trim() : definition.providerName;
    const providerConfig = { ...raw };
    delete providerConfig.enabled;
    const record = {
      id: definition.id,
      label: definition.label,
      providerName,
      enabled,
      managed: false,
      issue: undefined,
      installed: "unknown",
      login: "unknown",
    };
    records.set(definition.id, record);

    const existing = getProvider(providerName);
    if (existing !== undefined) {
      record.issue = enabled ? "already registered externally; reusing existing provider" : undefined;
      continue;
    }
    if (!enabled) continue;

    if (definition.lazy) {
      record.issue = "loading";
      definition.load().then((module) => {
        if (disposed) return;
        registerProvider(record, module, providerConfig, providerName);
      }, (error) => {
        record.issue = "load failed: " + errorMessage(error);
        warn("provider " + definition.id + " could not be imported: " + record.issue);
      });
    } else {
      registerProvider(record, definition.module, providerConfig, providerName);
    }
  }

  function snapshot() {
    return DEFINITIONS.map((definition) => {
      const record = records.get(definition.id);
      const provider = getProvider(record.providerName);
      const registered = provider !== undefined && provider !== null;
      return {
        id: record.id,
        label: record.label,
        providerName: record.providerName,
        enabled: record.enabled,
        registered,
        compatible: registered ? compatible(provider) : false,
        source: registered ? (record.managed ? "suite" : "external") : "none",
        installed: record.installed,
        login: record.login,
        issue: record.issue === undefined ? null : record.issue,
      };
    });
  }

  function dispose() {
    disposed = true;
  }

  return { snapshot, dispose, definitions: DEFINITIONS.map(definition => definition.id) };
}
