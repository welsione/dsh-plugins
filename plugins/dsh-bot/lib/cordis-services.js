/**
 * Cordis 4.3.0 service access for dsh-bot.
 *
 * Reading an un-injected property on a real Cordis context throws
 * `cannot get property "<name>" without inject`. Optional host services
 * (`commands`, `agents`, `sessions`, `workspaceRegistry`, `webServer`, …)
 * must be read with `ctx.get(name)`, which does not require inject.
 * Required services declared in `export const inject` may be read as
 * properties on the plugin context.
 *
 * @module dsh-bot/cordis-services
 */

/**
 * @param {any} ctx
 * @param {string} name
 * @returns {any}
 */
export function serviceOf(ctx, name) {
  if (ctx === undefined || ctx === null) return undefined
  if (typeof ctx.get === 'function') {
    try {
      const value = ctx.get(name)
      if (value !== undefined && value !== null) return value
    } catch {
      return undefined
    }
    return undefined
  }
  // Plain test doubles without Cordis `get` may expose the service directly.
  return ctx[name]
}

/**
 * True when `ctx` is a Cordis context proxy rather than a plain object.
 * @param {any} ctx
 */
export function isCordisContext(ctx) {
  return ctx !== undefined && ctx !== null && typeof ctx.get === 'function' && ctx.reflect !== undefined
}
