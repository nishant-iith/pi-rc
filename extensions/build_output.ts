import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// Condense build and test output that floods context, and keep the untouched original in a log.
// Unrecognised output is returned exactly as it came in.

export const MIN_BYTES = 800;
export const MIN_LINES = 15;
export const FALLBACK_LINES = 40;

export type Toolchain = "maven" | "vitest" | "jest" | "package-manager";

// Third-party roots only. Anything else counts as application code and is preserved.
const libraryRoots = [
  "java.", "javax.", "jdk.", "sun.", "com.sun.", "kotlin.", "scala.", "groovy.",
  "org.junit.", "junit.", "org.mockito.", "org.assertj.", "org.hamcrest.", "org.opentest4j.",
  "org.springframework.", "org.apache.", "org.slf4j.", "ch.qos.logback.", "org.jetbrains.",
  "com.google.", "com.fasterxml.", "com.sun.net.", "io.netty.", "io.micrometer.", "reactor.",
  "jakarta.", "org.gradle.", "org.eclipse.", "org.hibernate.", "com.zaxxer.", "io.lettuce.",
];

export const bypassed = (env: NodeJS.ProcessEnv = process.env) => /^(1|true|yes)$/i.test(env.RAW ?? "") || /^(1|true|yes)$/i.test(env.DEBUG ?? "");

export function detectToolchain(command: string): Toolchain | undefined {
  const segment = command.trim().split(/[\n;]|&&|\|\|/)[0] ?? "";
  const tokens = segment.trim().split(/\s+/).filter(Boolean).filter((token) => !/^\w+=/.test(token));
  const base = (token: string | undefined) => (token ?? "").replace(/^.*[\\/]/, "").toLowerCase();
  const first = base(tokens[0]);
  const later = tokens.slice(1).map(base);
  if (["mvn", "mvnw", "mvnw.cmd"].includes(first)) return "maven";
  if (first === "vitest") return "vitest";
  if (first === "jest") return "jest";
  if (first === "npx" || first === "pnpm" || first === "yarn" || first === "bun") {
    if (later.includes("vitest")) return "vitest";
    if (later.includes("jest")) return "jest";
  }
  if (["npm", "pnpm", "yarn", "bun"].includes(first)) return "package-manager";
  return undefined;
}

const isFrame = (line: string) => /^\s+at\s/.test(line) || /^\s+at /.test(line);
const frameIsLibrary = (line: string) => libraryRoots.some((root) => line.includes(` ${root}`) || line.includes(`(${root}`));
const noise = [
  /^\[INFO\] Download(ing|ed) from\b/, /^Download(ing|ed) from\b/, /^Progress\b/, /^\s*$/, /^\[INFO\] *$/,
  /^\[INFO\] -+$/, /^\[INFO\] Building /, /^\[INFO\] --- .* ---$/, /^\[INFO\] Scanning for projects/,
  /^\[INFO\] *$/, /^\[INFO\] Reactor Summary/, /^\[INFO\] BUILD (?!SUCCESS|FAILURE)/,
  /^> Task :/, /^⸨/, /^\s*[|/\\-]\s*(npm|pnpm|yarn)\b/, /^npm (notice|WARN) .*node_modules/,
];

// Collapse runs of library frames into one line, never touching a frame we cannot identify.
export function collapseFrames(lines: string[]) {
  const output: string[] = [];
  let omitted = 0;
  const flush = () => { if (omitted) { output.push(`    [${omitted} library frame${omitted === 1 ? "" : "s"} omitted]`); omitted = 0; } };
  for (const line of lines) {
    if (isFrame(line) && frameIsLibrary(line)) { omitted++; continue; }
    flush();
    output.push(line);
  }
  flush();
  return output;
}

const keepMaven = (line: string) => /BUILD SUCCESS|BUILD FAILURE|Tests run:|Total time:|\[WARNING\]|\[ERROR\]|Caused by:|^\[INFO\] Failures:|^\[INFO\] Errors:|^\[INFO\] *Tests run:/.test(line);
const keepVitest = (line: string) => /Test Files|^\s*Tests\s|Duration|FAIL |AssertionError|^\s*×|^\s*→|Expected|Received|❯/.test(line);
const keepJest = (line: string) => /^(PASS|FAIL)\b|^Tests:|^Time:|^Snapshots:|●|Expected|Received|AssertionError|^\s+at /.test(line);

export function filterOutput(input: { command: string; text: string; isError: boolean }, env: NodeJS.ProcessEnv = process.env) {
  const unchanged = { text: input.text, applied: false as const };
  if (bypassed(env)) return unchanged;
  const tool = detectToolchain(input.command);
  if (!tool) return unchanged;
  if (Buffer.byteLength(input.text, "utf8") < MIN_BYTES && input.text.split("\n").length < MIN_LINES) return unchanged;

  const lines = input.text.split("\n");
  const isNoise = (line: string) => noise.some((pattern) => pattern.test(line));
  let kept: string[];
  if (tool === "maven") {
    const failed = input.isError || /BUILD FAILURE/.test(input.text);
    if (failed) {
      // Keep the diagnostic text and collapse only frames we can identify as third-party.
      kept = collapseFrames(lines.filter((line) => !isNoise(line)));
    } else {
      const summary = lines.filter(keepMaven);
      const warnings = lines.filter((line) => /\[WARNING\]/.test(line)).length;
      kept = [...summary, ...(warnings ? [`[INFO] ${warnings} warning${warnings === 1 ? "" : "s"}`] : [])];
    }
  } else if (tool === "vitest" || tool === "jest") {
    const keep = tool === "vitest" ? keepVitest : keepJest;
    kept = collapseFrames(lines.filter(keep));
    // A non-zero exit or a failed test is never summarised away.
    if (input.isError && !kept.some((line) => /FAIL|×|●|failed/i.test(line))) kept = collapseFrames(lines.filter((line) => keep(line) || /fail/i.test(line)));
  } else {
    kept = collapseFrames(lines.filter((line) => !isNoise(line) && line.trim()));
  }

  const body = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const text = body.split("\n").filter((line) => line.trim()).length >= 3
    ? body
    : lines.filter((line) => line.trim()).slice(-FALLBACK_LINES).join("\n");
  if (!text.trim() || text === input.text.trim()) return unchanged;
  return { text, applied: true as const, tool };
}

export function logName(callId: string) {
  return `pi-build-${callId.replace(/[^A-Za-z0-9_-]/g, "") || "call"}.log`;
}

export function writeLog(directory: string, callId: string, text: string) {
  const path = join(directory, logName(callId));
  writeFileSync(path, text, { mode: 0o600 });
  return path;
}

export type BuildEvent = {
  toolName: string;
  toolCallId: string;
  input: Record<string, unknown>;
  content: { type: string; text?: string }[];
  isError: boolean;
};

export function createBuildFilter(options: { writeLog?: (callId: string, text: string) => string; env?: NodeJS.ProcessEnv } = {}) {
  const log = options.writeLog ?? ((callId: string, text: string) => writeLog(tmpdir(), callId, text));
  return (event: BuildEvent) => {
    if (event.toolName !== "bash") return undefined;
    const text = event.content.filter((part) => part.type === "text").map((part) => part.text ?? "").join("\n");
    const command = typeof event.input.command === "string" ? event.input.command : "";
    try {
      const filtered = filterOutput({ command, text, isError: event.isError }, options.env ?? process.env);
      if (!filtered.applied) return undefined;
      let suffix: string;
      try {
        suffix = `\n\nFull output: ${log(event.toolCallId, text)}`;
      } catch {
        return undefined; // a log that cannot be written means no filtering at all
      }
      return { content: [{ type: "text" as const, text: `${filtered.text}${suffix}` }, ...event.content.filter((part) => part.type !== "text")] };
    } catch {
      return undefined; // any filtering failure returns the original result untouched
    }
  };
}

export default function (pi: ExtensionAPI) {
  const handler = createBuildFilter();
  pi.on("tool_result", (event) => handler(event as unknown as BuildEvent) as never);
}
