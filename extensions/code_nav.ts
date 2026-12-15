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
export const defaultTypes = [
  ".java", ".kt", ".kts", ".scala", ".cs", ".fs", ".swift", ".m", ".mm",
  ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts", ".vue", ".svelte",
  ".go", ".rs", ".py", ".rb", ".php", ".lua", ".ex", ".exs", ".dart",
  ".c", ".h", ".cc", ".cpp", ".cxx", ".hpp", ".hh", ".zig",
];

export const modes = ["outline", "symbol", "imports", "exports"] as const;
export const details = ["expanded", "signatures", "digest", "names"] as const;
export type Mode = typeof modes[number];
export type Detail = typeof details[number];

export interface RunResult { code: number; stdout: string; stderr: string }
export type Run = (command: string, args: string[], timeout: number) => Promise<RunResult>;

const truthy = (value: string | undefined) => /^(1|true|yes|on)$/i.test(value ?? "");
const falsy = (value: string | undefined) => /^(0|false|no|off)$/i.test(value ?? "");

export function config(env: NodeJS.ProcessEnv = process.env) {
  const bytes = Number(env.PI_RC_CODE_NAV_MAX_BYTES);
  const types = (env.PI_RC_CODE_NAV_TYPES ?? "").split(",").map((type) => type.trim().toLowerCase())
    .filter(Boolean).map((type) => type.startsWith(".") ? type : `.${type}`);
  return {
    guard: !falsy(env.PI_RC_CODE_NAV),
    maxFileBytes: Number.isFinite(bytes) && bytes > 0 ? bytes : DEFAULT_MAX_FILE_BYTES,
    types: types.length ? types : defaultTypes,
    binary: env.PI_RC_AST_GREP ?? (process.platform === "win32" ? "ast-grep.cmd" : "ast-grep"),
  };
}

export const defaultRun: Run = (command, args, timeout) => new Promise((resolveRun) => {
  execFile(command, args, { timeout, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
    const code = error ? (typeof (error as NodeJS.ErrnoException).code === "number" ? (error as unknown as { code: number }).code : 1) : 0;
    resolveRun({ code, stdout: String(stdout ?? ""), stderr: String(stderr ?? (error ? error.message : "")) });
  });
});

// Detected once per session: the binary must exist and its outline subcommand must be supported.
export async function detect(run: Run, binary: string) {
  const version = await run(binary, ["--version"], TIMEOUT_MS).catch(() => undefined);
  if (!version || version.code !== 0) return { available: false as const, reason: `\`${binary}\` was not found or did not run` };
  const outline = await run(binary, ["outline", "--help"], TIMEOUT_MS).catch(() => undefined);
  if (!outline || outline.code !== 0) return { available: false as const, reason: `\`${binary}\` is too old: it has no outline subcommand` };
  return { available: true as const, version: version.stdout.trim().split("\n")[0] ?? "" };
}

export const installHint = [
  "code_nav needs the optional external ast-grep binary with outline support; nothing was installed automatically.",
  "Install it yourself: `npm install -g @ast-grep/cli`, `cargo install ast-grep`, or your package manager.",
  "Then verify `ast-grep outline --help` works and restart Pi. Without it, use read with offset and limit, grep and find.",
].join("\n");

// Keep the answer small: cap by lines and bytes, and say how to narrow it.
export function cap(text: string, maxLines = MAX_LINES, maxBytes = MAX_BYTES) {
  const lines = text.split("\n");
  let kept = lines.slice(0, maxLines).join("\n");
  let truncated = lines.length > maxLines;
  if (Buffer.byteLength(kept, "utf8") > maxBytes) {
    truncated = true;
    kept = Buffer.from(kept, "utf8").subarray(0, maxBytes).toString("utf8").replace(/\uFFFD$/, "");
    kept = kept.slice(0, kept.lastIndexOf("\n") + 1 || kept.length);
  }
  if (!truncated) return { text, truncated };
  return {
    text: `${kept}\n… output truncated at ${maxLines} lines or ${Math.round(maxBytes / 1024)} KB. Narrow the request: add a symbol, choose a lower detail level, or outline one file.`,
    truncated,
  };
}

export function outlineArgs(mode: Mode, path: string, options: { symbol?: string; detail?: Detail } = {}) {
  const items = mode === "imports" ? "imports" : mode === "exports" ? "exports" : "structure";
  const view = options.detail ?? "digest";
  const args = ["outline", "--items", items, "--view", view, "--color", "never"];
  if (mode === "symbol" && options.symbol) args.push("--match", options.symbol);
  args.push(path);
  return args;
}

// `--match` only looks at top-level items, so a member name finds nothing. Retry without it and
// keep the member lines that match, which is what the caller was after.
export function memberMatches(text: string, pattern: string) {
  let matcher: RegExp;
  try { matcher = new RegExp(pattern); } catch { return []; }
  const lines = text.split("\n");
  const members = lines.filter((line) => /^\s{2,}\S/.test(line) && matcher.test(line));
  if (!members.length) return [];
  return [lines[0], ...members];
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
  let reason = "";
  let selectedTools: string[] = [];
  return {
    settings,
    get available() { return available; },
    get reason() { return reason; },
    async start(run = options.run) {
      const detected = await detect(run, settings.binary);
      available = detected.available;
      reason = detected.available ? "" : detected.reason;
      return detected;
    },
    setSelectedTools(tools: string[]) { selectedTools = tools; },
    guard(input: { path: string; offset?: number; limit?: number }, cwd: string) {
      // An explicit allowlist that omits code_nav means the model cannot navigate, so never block.
      const allowed = selectedTools.length === 0 || selectedTools.includes("code_nav");
      return guardDecision(input, { available, allowed, cwd, settings });
    },
    async outline(input: { mode: Mode; path: string; symbol?: string; detail?: Detail }, cwd: string) {
      if (!available) return { ok: false as const, text: `${installHint}\nDetected: ${reason}` };
      if (input.mode === "symbol") {
        if (!input.symbol?.trim()) return { ok: false as const, text: "mode symbol needs a symbol name or pattern." };
        try { new RegExp(input.symbol); } catch (error) {
          return { ok: false as const, text: `Invalid symbol pattern: ${error instanceof Error ? error.message : String(error)}. Pass a valid regular expression.` };
        }
      }
      const path = isAbsolute(input.path) ? input.path : resolve(cwd, input.path);
      const result = await options.run(settings.binary, outlineArgs(input.mode, path, input), TIMEOUT_MS)
        .catch((error) => ({ code: 1, stdout: "", stderr: String(error) }));
      if (result.code !== 0) {
        if (/nothing found/i.test(`${result.stdout}${result.stderr}`)) return { ok: true as const, text: `${path}: nothing found` };
        return { ok: false as const, text: `code_nav failed for ${path}: ${result.stderr.trim() || result.stdout.trim() || `exit ${result.code}`}` };
      }
      if (input.mode === "symbol" && input.symbol && /nothing found/i.test(result.stdout)) {
        const fallback = await options.run(settings.binary, ["outline", "--items", "structure", "--view", "expanded", "--color", "never", path], TIMEOUT_MS)
          .catch(() => ({ code: 1, stdout: "", stderr: "" }));
        const members = fallback.code === 0 ? memberMatches(fallback.stdout, input.symbol) : [];
        return members.length
          ? { ok: true as const, text: cap(`${members.join("\n")}\n(members matching ${input.symbol}; --match only covers top-level items)`).text }
          : { ok: true as const, text: `${path}: nothing found for ${input.symbol}` };
      }
      return { ok: true as const, text: cap(result.stdout.trimEnd()).text };
    },
  };
}

export default function (pi: ExtensionAPI) {
  const nav = createCodeNav({ run: defaultRun });

  pi.on("session_start", async (_event, ctx) => {
    const detected = await nav.start();
    if (!detected.available) {
      const message = `code_nav: ${detected.reason}. ${installHint}`;
      if (ctx.hasUI) ctx.ui.notify(message, "warning"); else console.error(`[pi-rc] ${message}`);
    }
  });

  pi.on("before_agent_start", (event) => {
    nav.setSelectedTools(event.systemPromptOptions.selectedTools ?? []);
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
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const result = await nav.outline(params, ctx.cwd);
      return { content: [{ type: "text" as const, text: result.text }], details: { mode: params.mode, ok: result.ok } };
    },
  });

  pi.on("tool_call", (event, ctx) => {
    if (event.toolName !== "read") return undefined;
    const reason = nav.guard(event.input as { path: string; offset?: number; limit?: number }, ctx.cwd);
    return reason ? { block: true, reason } : undefined;
  });
}
