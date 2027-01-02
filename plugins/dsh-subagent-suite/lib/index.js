/**
 * dsh-subagent-suite — Host entry.
 *
 * One Suite bundle: the ProviderManager owns modular provider adapters
 * (default disabled) and the existing Router implementation is mounted in the
 * same bundle. Standalone provider and router plugins stay supported; the
 * suite reuses externally registered providers and refuses to register a
 * second delegate tool when an external router already owns it.
 */
import { installProviderManager } from "./provider-manager.js";
import { apply as applyRouter } from "./router/index.js";

export const name = "dsh-subagent-suite";

/** Required runtime services shared by the router and the provider adapters. */
export const inject = ["subagents", "tools", "systemPrompt", "subprocess"];

function sendState(req, res, body) {
  if (req.method !== "GET") {
    res.writeHead(405, { "content-type": "application/json; charset=utf-8", allow: "GET" });
    res.end(JSON.stringify({ ok: false, error: "method not allowed" }));
    return;
  }
  res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

export function apply(ctx, rawConfig = {}) {
  const config = rawConfig && typeof rawConfig === "object" ? rawConfig : {};
  const providersConfig = config.providers && typeof config.providers === "object" ? config.providers : {};
  const manager = installProviderManager(ctx, providersConfig);
  const routerRaw = config.router && typeof config.router === "object" ? config.router : {};
  const routerModeRaw = typeof config.routerMode === "string" ? config.routerMode : "managed";
  const routerMode = routerModeRaw === "external" || routerModeRaw === "auto" || routerModeRaw === "managed" ? routerModeRaw : "managed";
  const routerEnabled = config.routerEnabled !== false && routerRaw.enabled !== false;
  const routerConfig = { ...routerRaw };
  delete routerConfig.enabled;
  let routerActive = false;
  let routerIssue = null;
  let delegateAlready = false;

  if (!routerEnabled) {
    routerIssue = "disabled";
  } else if (routerMode === "external") {
    routerIssue = "external router mode";
  } else {
    try {
      delegateAlready = Boolean(ctx.tools && typeof ctx.tools.get === "function" && ctx.tools.get("delegate"));
    } catch { delegateAlready = false; }
    if (delegateAlready) {
      routerIssue = "delegate tool already registered (external router)";
    } else {
      try {
        applyRouter(ctx, routerConfig);
        routerActive = true;
      } catch (error) {
        routerIssue = error instanceof Error ? error.message : String(error);
        try { ctx.logger?.warn?.("dsh-subagent-suite: router failed: " + routerIssue); } catch { /* ignore */ }
      }
    }
  }

  const state = () => ({
    ok: true,
    name,
    router: { active: routerActive, mode: routerMode, issue: routerIssue },
    providers: manager.snapshot(),
  });

  if (typeof ctx.inject === "function") {
    ctx.inject(["webServer"], (scope) => {
      scope.effect(() => scope.webServer.register({
        kind: "exact",
        path: "/api/subagent-suite/state",
        auth: "required",
        handler: (req, res) => { sendState(req, res, state()); },
      }), "dsh-subagent-suite: state API");
    });
  }

  // Cordis 4.3.1 treats function plugins as effects: a plain object return
  // fails the fiber with `TypeError: Invalid effect`. Return the disposer
  // itself (the same shape dsh-bot uses) and expose the diagnostic state on
  // it so module callers and tests keep `apply(...).state()` while older
  // Cordis versions, which construct function plugins, still clean up via
  // the registered effect below.
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    manager.dispose();
  };
  if (typeof ctx.effect === "function") {
    ctx.effect(() => dispose, "dsh-subagent-suite: lifecycle");
  }
  dispose.state = state;
  return dispose;
}
