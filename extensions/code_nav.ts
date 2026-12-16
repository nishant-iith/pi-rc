import { execFile } from "node:child_process";
import { statSync } from "node:fs";
import { extname, isAbsolute, resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

// Structural navigation through the optional external `ast-grep outline` command.
// No runtime dependency: without the binary the tool explains how to install it and the read guard stays off.

export const MAX_LINES = 120;
export const MAX_BYTES = 8 * 1024;
export const TIMEOUT_MS = 5000;
export const DEFAULT_MAX_FILE_BYTES = 24 * 1024;

// Extensions ast-grep can outline today, plus the ones outline extractors commonly cover.
// Only types this repository can justify. An extension outside the list is never guarded, and the guard
// fails open everywhere else too: a navigation failure never leaves a read stuck.
export const defaultTypes = [".java", ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts", ".go", ".py", ".rs"];

export const modes = ["outline", "symbol", "imports", "exports"] as const;
export const details = ["expanded", "signatures", "digest", "names"] as const;
export type Mode = typeof modes[number];
export type Detail = typeof details[number];

// `timedOut` lets a runner say the child was killed by its own timeout. That is a statement about the
// probe, not about the binary, so detection treats it as transient instead of as a verdict.
export interface RunResult { code: number; stdout: string; stderr: string; timedOut?: boolean }
export type Run = (command: string, args: string[], timeout: number, signal?: AbortSignal) => Promise<RunResult>;

const truthy = (value: string | undefined) => /^(1|true|yes|on)$/i.test(value ?? "");
const falsy = (value: string | undefined) => /^(0|false|no|off)$/i.test(value ?? "");

export function config(env: NodeJS.ProcessEnv = process.env) {
  const bytes = Number(env.PI_RC_CODE_NAV_MAX_BYTES);
  const types = (env.PI_RC_CODE_NAV_TYPES ?? "").split(",").map((type) => type.trim().toLowerCase())
    .filter(Boolean).map((type) => type.startsWith(".") ? type : `.${type}`);
  return {
    // Intercepting a native read is opt-in: navigation is useful without changing Pi's default behaviour.
    guard: truthy(env.PI_RC_CODE_NAV_GUARD) && !falsy(env.PI_RC_CODE_NAV),
    maxFileBytes: Number.isFinite(bytes) && bytes > 0 ? bytes : DEFAULT_MAX_FILE_BYTES,
    types: types.length ? types : defaultTypes,
    // A .cmd or .bat shim cannot be executed without a shell, so ask for the native executable instead.
    binary: env.PI_RC_AST_GREP ?? (process.platform === "win32" ? "ast-grep.exe" : "ast-grep"),
  };
}

export const defaultRun: Run = (command, args, timeout, signal) => new Promise((resolveRun) => {
  execFile(command, args, { timeout, maxBuffer: 4 * 1024 * 1024, windowsHide: true, signal }, (error, stdout, stderr) => {
    const code = error ? (typeof (error as NodeJS.ErrnoException).code === "number" ? (error as unknown as { code: number }).code : 1) : 0;
    // A timeout arrives as a nonzero code, so the flag is the only way to tell it apart from a real failure.
    const timedOut = Boolean(error && (error as { killed?: boolean }).killed);
    resolveRun({ code, timedOut, stdout: String(stdout ?? ""), stderr: String(stderr ?? (error ? error.message : "")) });
  });
});

// Detection runs at most once per session, and only on a navigation that asked for it. The two probes
// share one deadline: the remaining budget is recomputed before each launch and the second probe is not
// started once it is spent. A cancelled or expired detection is reported as transient, so a later
// navigation can retry instead of caching a working binary as missing.
export async function detect(run: Run, binary: string, budget?: { signal?: AbortSignal; timeout: number }) {
  const deadline = Date.now() + Math.max(1, budget?.timeout ?? TIMEOUT_MS);
  const remaining = () => deadline - Date.now();
  const signal = budget?.signal;
  if (/\.(cmd|bat)$/i.test(binary)) {
    return { available: false as const, reason: `\`${binary}\` is a Windows shell shim, which cannot be run without a shell; point PI_RC_AST_GREP at ast-grep.exe` };
  }
  if (signal?.aborted) return { available: false as const, transient: true, reason: "cancelled before detection" };
  if (remaining() <= 0) return { available: false as const, transient: true, reason: "ran out of time before detection" };
  // A probe killed by its own timeout also reports a nonzero code, so the deadline is checked before any
  // exit code is classified: a working binary that ran out of time is not a missing or outdated binary.
  const stopped = (probe: string) => signal?.aborted
    ? `cancelled during detection (${probe})`
    : remaining() <= 0 ? `ran out of time during detection (${probe})` : undefined;

  const version = await run(binary, ["--version"], Math.max(1, remaining()), signal).catch(() => undefined);
  const afterVersion = stopped("version probe");
  if (afterVersion) return { available: false as const, transient: true, reason: afterVersion };
  if (version?.timedOut) return { available: false as const, transient: true, reason: "the version probe timed out" };
  if (!version || version.code !== 0) return { available: false as const, reason: `\`${binary}\` was not found or did not run` };
  const outline = await run(binary, ["outline", "--help"], Math.max(1, remaining()), signal).catch(() => undefined);
  const afterOutline = stopped("outline probe");
  if (afterOutline) return { available: false as const, transient: true, reason: afterOutline };
  if (outline?.timedOut) return { available: false as const, transient: true, reason: "the outline probe timed out" };
  if (!outline || outline.code !== 0) return { available: false as const, reason: `\`${binary}\` is too old: it has no outline subcommand` };
  return { available: true as const, version: version.stdout.trim().split("\n")[0] ?? "" };
}

export const installHint = [
  "code_nav needs the optional external ast-grep binary with outline support; nothing was installed automatically.",
  "Install it yourself: `npm install -g @ast-grep/cli`, `cargo install ast-grep`, or your package manager.",
  "Then verify `ast-grep outline --help` works and restart Pi. Without it, use read with offset and limit, grep and find.",
].join("\n");

// Keep the answer small: cap by lines and bytes, and say how to narrow it. The notice is part of the
// budget, so the result never exceeds the advertised limit.
export function cap(text: string, maxLines = MAX_LINES, maxBytes = MAX_BYTES) {
  const lines = text.split("\n");
  const notice = (limitLines: number, limitBytes: number) =>
    `\n… output truncated at ${limitLines} lines or ${Math.round(limitBytes / 1024)} KB. Narrow the request: add a symbol, choose a lower detail level, or outline one file.`;
  const within = (value: string) => Buffer.byteLength(value, "utf8") <= maxBytes && value.split("\n").length <= maxLines;
  if (within(text)) return { text, truncated: false };

  let limitLines = maxLines;
  let limitBytes = maxBytes;
  let kept = "";
  // Shrink the payload until the payload plus its notice fits, then shrink the notice too if it has to.
  for (let attempt = 0; attempt < 4; attempt++) {
    const suffix = notice(limitLines, limitBytes);
    const roomLines = Math.max(1, limitLines - suffix.split("\n").length);
    const roomBytes = Math.max(0, limitBytes - Buffer.byteLength(suffix, "utf8"));
    let candidate = lines.slice(0, roomLines).join("\n");
    if (Buffer.byteLength(candidate, "utf8") > roomBytes) {
      candidate = Buffer.from(candidate, "utf8").subarray(0, roomBytes).toString("utf8").replace(/\uFFFD$/, "");
      candidate = candidate.slice(0, candidate.lastIndexOf("\n") + 1 || candidate.length);
    }
    kept = `${candidate}${suffix}`;
    if (within(kept)) return { text: kept, truncated: true };
    limitLines = Math.max(2, Math.floor(limitLines / 2));
    limitBytes = Math.max(64, Math.floor(limitBytes / 2));
  }
  return { text: kept, truncated: true };
}

export function outlineArgs(mode: Mode, path: string, options: { symbol?: string; detail?: Detail } = {}) {
  const items = mode === "imports" ? "imports" : mode === "exports" ? "exports" : "structure";
  const view = options.detail ?? "digest";
  const args = ["outline", "--items", items, "--view", view, "--color", "never"];
  if (mode === "symbol" && options.symbol) args.push("--match", options.symbol);
  args.push(path);
  return args;
}

// `--match` only looks at top-level items, so a member name finds nothing. Retry without it and keep the
// member lines that match. Matching is literal on purpose: no regular expression ever runs over file
// content, so a pathological pattern cannot stall the event loop.
export function memberMatches(text: string, name: string) {
  const lines = text.split("\n");
  const members = lines.filter((line) => /^\s{2,}\S/.test(line) && line.includes(name));
  return members.length ? [lines[0], ...members] : [];
}

export const wholeFileReason = (path: string, bytes: number) => [
  `Blocked: ${path} is ${Math.round(bytes / 1024)} KB of source and read was called without offset or limit.`,
  "Call code_nav first (mode outline for structure, mode symbol with a name for one symbol, imports or exports),",
  "then read the line range you need with offset and limit. To read from the top anyway, pass offset 1 with an explicit limit.",
].join(" ");

export function guardDecision(input: { path: string; offset?: number; limit?: number }, options: {
  available: boolean; allowed: boolean; cwd: string; settings: ReturnType<typeof config>;
}) {
  if (!options.available || !options.allowed || !options.settings.guard) return undefined;
  if (input.offset !== undefined || input.limit !== undefined) return undefined;
  const path = isAbsolute(input.path) ? input.path : resolve(options.cwd, input.path);
  if (!options.settings.types.includes(extname(path).toLowerCase())) return undefined;
  let bytes: number;
  try {
    const stats = statSync(path);
    if (!stats.isFile()) return undefined;
    bytes = stats.size;
  } catch { return undefined; }
  if (bytes <= options.settings.maxFileBytes) return undefined;
  return wholeFileReason(path, bytes);
}

export function createCodeNav(options: { run: Run; env?: NodeJS.ProcessEnv }) {
  const settings = config(options.env);
  let available = false;
  let detected = false;
  let reason = "";
  let activeTools: string[] = [];
  // Files navigation could not handle. The guard stops blocking them, so a failed outline never leaves a read stuck.
  const failed = new Set<string>();

  return {
    settings,
    get available() { return available; },
    get reason() { return reason; },
    // Detection is lazy: nothing runs until something actually navigates. It shares that call's budget
    // and its cancellation, so a cancelled or timed-out navigation never waits on detection first.
    async start(run = options.run, budget?: { signal?: AbortSignal; timeout: number }) {
      if (detected) return { available, reason };
      if (budget?.signal?.aborted) return { available: false, reason: "cancelled before detection" };
      const result = await detect(run, settings.binary, budget);
      // Only a definitive answer is cached. A cancellation or an expired deadline says nothing about the
      // binary, so the next navigation tries again instead of needing a restart.
      if (!result.available && (result as { transient?: boolean }).transient) {
        return { available: false, reason: result.reason };
      }
      detected = true;
      available = result.available;
      reason = result.available ? "" : result.reason;
      return { available, reason };
    },
    setActiveTools(tools: string[]) { activeTools = tools; },
    guard(input: { path: string; offset?: number; limit?: number }, cwd: string) {
      // Only an active tool set that offers code_nav may block a read. Anything else fails open.
      const allowed = activeTools.includes("code_nav");
      const path = isAbsolute(input.path) ? input.path : resolve(cwd, input.path);
      if (failed.has(path)) return undefined;
      return guardDecision(input, { available, allowed, cwd, settings });
    },
    async outline(input: { mode: Mode; path: string; symbol?: string; detail?: Detail }, cwd: string, signal?: AbortSignal) {
      const path = isAbsolute(input.path) ? input.path : resolve(cwd, input.path);
      // Every failure, cancellation included, is capped like a success and marks the file, so the guard
      // stops blocking a file this tool could not handle.
      const fail = (text: string) => { failed.add(path); return { ok: false as const, text: cap(text).text }; };
      const cancelled = () => fail(`code_nav was cancelled before it could outline ${path}.`);
      if (signal?.aborted) return cancelled();
      // One deadline covers detection, the first run and the fallback, so nothing can double the wait.
      const deadline = Date.now() + TIMEOUT_MS;
      const remaining = () => deadline - Date.now();
      const detectedNow = await this.start(options.run, { signal, timeout: Math.max(1, remaining()) });
      if (signal?.aborted) return cancelled();
      if (!detectedNow.available) return fail(`${installHint}\nDetected: ${detectedNow.reason}`);
      if (input.mode === "symbol") {
        if (!input.symbol?.trim()) return fail("mode symbol needs a symbol name.");
        try { new RegExp(input.symbol); } catch (error) {
          return fail(`Invalid symbol pattern: ${error instanceof Error ? error.message : String(error)}. Pass a valid regular expression.`);
        }
      }
      if (remaining() <= 0) return fail(`code_nav ran out of time before it could start on ${path}.`);
      const result = await options.run(settings.binary, outlineArgs(input.mode, path, input), remaining(), signal)
        .catch((error) => ({ code: 1, stdout: "", stderr: String(error) }));
      if (signal?.aborted) return cancelled();
      const nothingFound = /nothing found/i.test(`${result.stdout}${result.stderr}`);
      if (result.code !== 0 && !nothingFound) {
        return fail(`code_nav failed for ${path}: ${result.stderr.trim() || result.stdout.trim() || `exit ${result.code}`}`);
      }
      if (nothingFound && input.mode !== "symbol") return { ok: true as const, text: cap(`${path}: nothing found`).text };
      if (input.mode === "symbol" && input.symbol && nothingFound) {
        if (remaining() <= 0) return fail(`code_nav ran out of time before the member fallback for ${path}.`);
        const fallback = await options.run(settings.binary, ["outline", "--items", "structure", "--view", "expanded", "--color", "never", path], remaining(), signal)
          .catch((error) => ({ code: 1, stdout: "", stderr: String(error) }));
        if (signal?.aborted) return cancelled();
        const fallbackNothing = /nothing found/i.test(`${fallback.stdout}${fallback.stderr}`);
        if (fallback.code !== 0 && !fallbackNothing) {
          return fail(`code_nav failed for ${path}: ${fallback.stderr.trim() || fallback.stdout.trim() || `exit ${fallback.code}`}`);
        }
        const members = memberMatches(fallback.stdout, input.symbol);
        return members.length
          ? { ok: true as const, text: cap(`${members.join("\n")}\n(members matching ${input.symbol}; --match only covers top-level items)`).text }
          : { ok: true as const, text: cap(`${path}: nothing found for ${input.symbol}`).text };
      }
      return { ok: true as const, text: cap(result.stdout.trimEnd()).text };
    },
  };
}

export default function (pi: ExtensionAPI) {
  const nav = createCodeNav({ run: defaultRun });

  // Pi's active tool set is the authority: it can change after startup, so read it at interception.
  pi.on("before_agent_start", () => {
    nav.setActiveTools(pi.getActiveTools());
  });

  pi.registerTool({
    name: "code_nav",
    label: "Code navigation",
    description: "Outline a source file's structure with ast-grep: top-level items, one symbol, imports or exports. Use it before reading a large file so you can read a targeted line range instead of the whole file.",
    promptSnippet: "Outline a source file: structure, one symbol, imports or exports",
    parameters: Type.Object({
      mode: Type.Union(modes.map((mode) => Type.Literal(mode)), { description: "outline for top-level structure, symbol for one name or pattern, imports or exports" }),
      path: Type.String({ minLength: 1, pattern: "\\S", description: "File to outline, relative to the working directory or absolute" }),
      symbol: Type.Optional(Type.String({ description: "Name or regular expression, used by mode symbol" })),
      detail: Type.Optional(Type.Union(details.map((detail) => Type.Literal(detail)), { description: "How much to show per item; digest is the default" })),
    }),
    executionMode: "sequential",
    async execute(_id, params, signal, _onUpdate, ctx) {
      const result = await nav.outline(params, ctx.cwd, signal);
      return { content: [{ type: "text" as const, text: result.text }], isError: !result.ok, details: { mode: params.mode, ok: result.ok } };
    },
  });

  pi.on("tool_call", (event, ctx) => {
    if (event.toolName !== "read") return undefined;
    nav.setActiveTools(pi.getActiveTools());
    const reason = nav.guard(event.input as { path: string; offset?: number; limit?: number }, ctx.cwd);
    return reason ? { block: true, reason } : undefined;
  });
}
