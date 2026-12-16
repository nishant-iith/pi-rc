import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// Condense recognised build and test output. The rule is subtractive only: remove what is confidently
// noise, never summarise by allowlist, and keep the original reachable.

export const MIN_BYTES = 800;
export const MIN_LINES = 15;

export type Toolchain = "maven" | "vitest" | "jest";

// Only roots that cannot be the project's own code. Anything ambiguous is preserved.
const libraryRoots = [
  "java.", "javax.", "jdk.", "sun.", "com.sun.", "kotlin.", "scala.", "groovy.",
  "org.junit.", "junit.", "org.mockito.", "org.assertj.", "org.hamcrest.", "org.opentest4j.",
];

// Lines that carry no diagnostic value: dependency downloads, progress meters, blank lines.
// Nothing here may match a sentence a build could print as a diagnostic, so a bare "Progress" prefix is not noise.
const noise = [
  /^\[INFO\] Download(ing|ed) from\b/, /^Download(ing|ed) (from|:)\b/, /^Progress \(\d/,
  /^\s*$/, /^\[INFO\] *$/,
];

// Filtering is opt-in: Pi's own output is the default until there is evidence this improves on it.
export const enabled = (env: NodeJS.ProcessEnv = process.env) => /^(1|true|yes)$/i.test(env.PI_RC_BUILD_FILTER ?? "");

export const bypassed = (env: NodeJS.ProcessEnv = process.env) =>
  ["PI_RC_BUILD_RAW", "RAW", "DEBUG"].some((name) => /^(1|true|yes)$/i.test(env[name] ?? ""));

// A package manager's own output cannot be classified safely, so only real build and test tools are filtered.
export function detectToolchain(command: string): Toolchain | undefined {
  // A compound command mixes output from parts this filter cannot classify, so it is never filtered.
  if (/[\n;|&<>]|\$\(|`/.test(command.trim())) return undefined;
  const tokens = command.trim().split(/\s+/).filter(Boolean).filter((token) => !/^\w+=/.test(token));
  const base = (token: string | undefined) => (token ?? "").replace(/^.*[\\/]/, "").toLowerCase();
  const first = base(tokens[0]);
  if (["mvn", "mvnw", "mvnw.cmd"].includes(first)) return "maven";
  if (first === "vitest") return "vitest";
  if (first === "jest") return "jest";
  if (first === "npx" || first === "pnpm") {
    // The tool has to be the command being run, not a later word in the argument list.
    const invoked = tokens.slice(1).filter((token) => !token.startsWith("-"));
    if (base(invoked[0]) === "exec") invoked.shift();
    const tool = base(invoked[0]);
    if (tool === "vitest") return "vitest";
    if (tool === "jest") return "jest";
  }
  return undefined;
}

const isFrame = (line: string) => /^\s+at\s/.test(line);
const isLibraryFrame = (line: string) =>
  libraryRoots.some((root) => line.includes(` ${root}`) || line.includes(`(${root}`)) || line.includes("node_modules/");

// Collapse runs of library frames into one line. Application and unclassified frames always survive.
export function collapseFrames(lines: string[]) {
  const output: string[] = [];
  let omitted = 0;
  const flush = () => { if (omitted) { output.push(`    [${omitted} library frame${omitted === 1 ? "" : "s"} omitted]`); omitted = 0; } };
  for (const line of lines) {
    if (isFrame(line) && isLibraryFrame(line)) { omitted++; continue; }
    flush();
    output.push(line);
  }
  flush();
  return output;
}

export function filterOutput(input: { command: string; text: string; isError: boolean }, env: NodeJS.ProcessEnv = process.env) {
  const unchanged = { text: input.text, applied: false as const };
  if (!enabled(env) || bypassed(env)) return unchanged;
  const tool = detectToolchain(input.command);
  if (!tool) return unchanged;
  if (Buffer.byteLength(input.text, "utf8") < MIN_BYTES && input.text.split("\n").length < MIN_LINES) return unchanged;

  const lines = input.text.split("\n");
  // Remove only recognised noise, then collapse library frames. Nothing else is dropped.
  const kept = collapseFrames(lines.filter((line) => !noise.some((pattern) => pattern.test(line))));
  let body = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();

  if (tool === "maven" && !input.isError) {
    const warnings = lines.filter((line) => /\[WARNING\]/.test(line)).length;
    if (warnings) body += `\n[INFO] ${warnings} warning${warnings === 1 ? "" : "s"} in the original output`;
  }
  // A thin result is a signal that most of the output was noise, and also that the part that survived may
  // not be the part that matters: an early error followed by download lines leaves nothing here. Returning
  // the original costs a few lines and never hides the only diagnostic.
  if (body.split("\n").filter((line) => line.trim()).length < 3) return unchanged;
  if (!body.trim() || body === input.text.trim()) return unchanged;
  return { text: body, applied: true as const, tool };
}

export function logName(callId: string) {
  return `pi-build-${callId.replace(/[^A-Za-z0-9_-]/g, "") || "call"}.log`;
}

// A private per-process directory with exclusive file creation: no predictable shared path to follow.
let logDirectory: string | undefined;
export function writeLog(text: string, callId: string) {
  logDirectory ??= mkdtempSync(join(tmpdir(), "pi-rc-build-"));
  mkdirSync(logDirectory, { recursive: true, mode: 0o700 });
  const base = logName(callId).replace(/\.log$/, "");
  for (let attempt = 0; attempt < 100; attempt++) {
    const path = join(logDirectory!, `${base}${attempt ? `-${attempt}` : ""}.log`);
    try {
      writeFileSync(path, text, { flag: "wx", mode: 0o600 });
      return path;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw new Error("could not create a unique build log");
}

export type BuildEvent = {
  toolName: string;
  toolCallId: string;
  input: Record<string, unknown>;
  content: { type: string; text?: string }[];
  isError: boolean;
  details?: { fullOutputPath?: string; fullOutputError?: string; truncation?: unknown };
};

export function createBuildFilter(options: { writeLog?: (text: string, callId: string) => string; env?: NodeJS.ProcessEnv } = {}) {
  const log = options.writeLog ?? writeLog;
  return (event: BuildEvent) => {
    if (event.toolName !== "bash") return undefined;
    const text = event.content.filter((part) => part.type === "text").map((part) => part.text ?? "").join("\n");
    const command = typeof event.input.command === "string" ? event.input.command : "";
    try {
      const filtered = filterOutput({ command, text, isError: event.isError }, options.env ?? process.env);
      if (!filtered.applied) return undefined;
      // Pi may already have saved the complete output; prefer that over a second copy of a truncated one.
      let note: string;
      if (event.details?.fullOutputPath) note = `\n\nFull output: ${event.details.fullOutputPath}`;
      // Pi truncated and could not keep the original: this text is the only evidence left, so leave it alone.
      else if (event.details?.truncation) return undefined;
      else {
        try { note = `\n\nFull output: ${log(text, event.toolCallId)}`; }
        catch { return undefined; } // no recoverable original means no filtering
      }
      return { content: [{ type: "text" as const, text: `${filtered.text}${note}` }, ...event.content.filter((part) => part.type !== "text")] };
    } catch {
      return undefined; // any filtering failure returns the original result untouched
    }
  };
}

export default function (pi: ExtensionAPI) {
  const handler = createBuildFilter();
  pi.on("tool_result", (event) => handler(event as unknown as BuildEvent) as never);
}
