/**
 * Host Codex CLI discovery and version probing for the Codex subagent provider.
 */
import type { spawnSync } from 'node:child_process';
export declare const CODEX_ENV_OVERRIDE = 'DSH_CODEX_COMMAND';
export declare const MIN_HOST_CODEX_VERSION = '0.180.0';
export type CodexCommandSource = 'configured' | 'env' | 'path' | 'search';
export interface ResolvedCodexExecutable { ok: true; command: string; source: CodexCommandSource; }
export interface CodexResolveFailure { ok: false; error: string; }
export type CodexExecutableResult = ResolvedCodexExecutable | CodexResolveFailure;
export interface VersionProbeSuccess { ok: true; version: string; }
export interface VersionProbeFailure { ok: false; error: string; }
export type VersionProbeResult = VersionProbeSuccess | VersionProbeFailure;
export interface CodexLaunch { readonly kind: 'host' | 'bundled'; readonly command: string; readonly version: string; readonly source: CodexCommandSource | 'bundled'; }
export interface BundledCodex { readonly command: string; readonly version: string; }
export interface ResolveCodexExecutableOptions { command?: string; env?: NodeJS.ProcessEnv; home?: string; platform?: NodeJS.Platform; probe?: (path: string, platform: NodeJS.Platform) => boolean; }
export interface ProbeCodexVersionOptions { env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; timeoutMs?: number; spawnSyncImpl?: typeof spawnSync; }
export interface ResolveCodexLaunchOptions extends ResolveCodexExecutableOptions { allowBundledFallback?: boolean; versionProbe?: (command: string) => VersionProbeResult; minHostVersion?: string; bundled: BundledCodex; }
export type CodexLaunchResult = { ok: true; launch: CodexLaunch } | { ok: false; error: string };
export declare function executableNames(platform?: NodeJS.Platform): string[];
export declare function searchDirectories(options?: { env?: NodeJS.ProcessEnv; home?: string; platform?: NodeJS.Platform }): string[];
export declare function isExecutableFile(path: string, options?: { platform?: NodeJS.Platform; probe?: (path: string, platform: NodeJS.Platform) => boolean }): boolean;
export declare function resolveCodexExecutable(options?: ResolveCodexExecutableOptions): CodexExecutableResult;
export declare function parseCodexVersion(output: unknown): string | undefined;
export declare function versionAtLeast(version: string, minimum: string): boolean;
export declare function probeCodexVersion(command: string, options?: ProbeCodexVersionOptions): VersionProbeResult;
export declare function selectCodexLaunch(options: ResolveCodexLaunchOptions): CodexLaunchResult;