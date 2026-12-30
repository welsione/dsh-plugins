/**
 * One-shot Codex child lifecycle: spawn the real app-server through the
 * subprocess seam, publish only after initialization and ephemeral thread
 * creation, flatten post-publication failures, and dispose to whole-range
 * quiescence.
 *
 * @module @deepseek-ai/dsh-subagent-codex/run
 */
import type { ContentBlock } from '@deepseek-ai/dsh-llm';
import { type SubagentRun, type SubagentStartRequest, type SubagentStopReason } from '@deepseek-ai/dsh-subagent';
import type { SubprocessHandle, SubprocessSpawnSpec } from '@deepseek-ai/dsh-subprocess';
import { CodexAppServerWire } from './wire.ts';
import type { CodexLaunch, ResolveCodexLaunchOptions } from './resolve.ts';
/** Default POSIX grace between subprocess termination tiers. */
export declare const DEFAULT_DISPOSE_GRACE_MS = 3000;
/** Profile-selectable non-interactive Codex permission mode. */
export type CodexPermissionMode = 'never' | 'approve-for-me' | 'dangerously-bypass-approvals-and-sandbox';
/** Native non-interactive Codex modes mapped to official `thread/start` fields. */
export declare const CODEX_PERMISSION_MODES: readonly ["never", "approve-for-me", "dangerously-bypass-approvals-and-sandbox"];
/** Safe default for unattended Codex runs. */
export declare const DEFAULT_CODEX_PERMISSION_MODE: CodexPermissionMode;
/**
 * Hide an unpublished Host failure behind fixed safe startup facts.
 * @param cause Original Host failure retained for internal diagnostics.
 * @returns A startup failure whose message contains only fixed safe facts.
 */
export declare function codexStartupFailure(cause: unknown): Error;
/** Resolve a host Codex CLI first, falling back to the bundled payload on absence/old version. */
export type CodexLaunchOptions = Omit<ResolveCodexLaunchOptions, 'bundled'>;
export declare function resolveCodexLaunch(options?: CodexLaunchOptions): { ok: true; launch: CodexLaunch } | { ok: false; error: string };
/** Build the app-server argv for the selected host CLI or the bundled payload. */
export declare function codexAppServerArgv(launch?: CodexLaunch): string[];
/** Fully resolved inputs for one Codex app-server run. */
export interface CodexRunSpec {
    /** Selected child working directory, also supplied to `thread/start`. */
    readonly cwd: string;
    /** Profile-selected native model; omitted to preserve Codex settings. */
    readonly model?: string;
    /** Profile-selected native non-interactive permission mode. */
    readonly permissionMode: CodexPermissionMode;
    /** Explicit deployment/test environment layered after the shared scrub. */
    readonly env: Record<string, string>;
    /** Subprocess termination grace passed to the shared managed-range owner. */
    readonly disposeGraceMs: number;
    /** Resolved host or bundled Codex launch for this run. */
    readonly launch?: CodexLaunch;
    /** Shared subprocess service spawn operation. */
    readonly spawn: (spec: SubprocessSpawnSpec) => SubprocessHandle;
    /** Diagnostic sink for a post-publication error flattened into a result. */
    readonly onError?: (error: Error, stopReason: SubagentStopReason) => void;
}
/**
 * Validate and preserve the one-shot task before crossing the process boundary.
 * @param prompt - task content accepted from the shared subagent service.
 * @returns the exact non-empty text block sequence.
 */
export declare function textTask(prompt: readonly ContentBlock[]): string[];
/**
 * Close the private wire, terminate the managed range, and wait for the
 * subprocess owner to prove it is quiescent.
 * @param wire - private app-server protocol connection.
 * @param child - shared-service handle that owns the managed range.
 */
export declare function disposeCodexChild(wire: CodexAppServerWire, child: SubprocessHandle): Promise<void>;
/**
 * Start the real `codex app-server --stdio` child and publish its one-shot run.
 * @param request - resolved shared subagent request.
 * @param spec - Workspace, environment, process service, and diagnostic policy.
 * @returns the published run after initialization and ephemeral thread creation.
 */
export declare function startCodexRun(request: SubagentStartRequest, spec: CodexRunSpec): Promise<SubagentRun>;
//# sourceMappingURL=run.d.ts.map
