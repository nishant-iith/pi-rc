import assert from "node:assert/strict";
import { resolve } from "node:path";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import extension, {
  MAX_BYTES, MAX_LINES, cap, config, createCodeNav, defaultTypes, detect, guardDecision,
  installHint, memberMatches, outlineArgs, wholeFileReason, type Run,
} from "../extensions/code_nav.ts";

// Real `ast-grep outline` output, used as a fixture so the tests describe the actual format.
// The configured binary differs on Windows, where a .cmd shim cannot be executed directly.
const binary = config({}).binary;

const digest = [
  "/tmp/sample.ts",
  " 5: export class Widget implements Thing {",
  "      method: bump, label",
  "      constructor: constructor",
  "      field: count",
  "13: export function helper(a: number, b: number): number { return a + b; }",
  "15: export const arrow = async (x: string) => x.length;",
].join("\n");

const runner = (responses: { stdout?: string; stderr?: string; code?: number }[], calls: string[][] = []): Run =>
  async (command, args) => {
    calls.push([command, ...args]);
    const response = responses.shift() ?? { stdout: "", code: 0 };
    return { code: response.code ?? 0, stdout: response.stdout ?? "", stderr: response.stderr ?? "" };
  };

test("configuration defaults, overrides and disabling", () => {
  const base = config({});
  assert.equal(base.guard, false, "intercepting a native read is opt-in");
  assert.equal(config({ PI_RC_CODE_NAV_GUARD: "1" }).guard, true);
  assert.equal(config({ PI_RC_CODE_NAV_GUARD: "1", PI_RC_CODE_NAV: "off" }).guard, false);
  assert.equal(base.maxFileBytes, 24 * 1024);
  assert.deepEqual(base.types, defaultTypes);
  for (const type of [".java", ".tsx", ".go", ".rs", ".py"]) assert.ok(base.types.includes(type));
  assert.ok(!base.types.includes(".vue"), "only types this repository can justify are guarded");
  assert.equal(config({ PI_RC_CODE_NAV: "off" }).guard, false);
  assert.equal(config({ PI_RC_CODE_NAV: "0" }).guard, false);
  assert.equal(config({ PI_RC_CODE_NAV_MAX_BYTES: "4096" }).maxFileBytes, 4096);
  assert.equal(config({ PI_RC_CODE_NAV_MAX_BYTES: "nonsense" }).maxFileBytes, 24 * 1024);
  assert.deepEqual(config({ PI_RC_CODE_NAV_TYPES: "java, .TS ,," }).types, [".java", ".ts"]);
  assert.equal(config({ PI_RC_AST_GREP: "/opt/ast-grep" }).binary, "/opt/ast-grep");
});

test("output caps by lines and bytes with a narrowing hint", () => {
  const short = "a\nb\nc";
  assert.deepEqual(cap(short), { text: short, truncated: false });
  const many = Array.from({ length: MAX_LINES + 20 }, (_, index) => `line ${index}`).join("\n");
  const capped = cap(many);
  assert.equal(capped.truncated, true);
  assert.ok(capped.text.split("\n").length <= MAX_LINES, "the notice is inside the line budget, not on top of it");
  assert.match(capped.text, /truncated at \d+ lines or \d+ KB/);
  assert.match(capped.text, /Narrow the request/);
  const wide = Array.from({ length: 40 }, () => "x".repeat(400)).join("\n");
  const bytes = cap(wide);
  assert.equal(bytes.truncated, true);
  assert.ok(Buffer.byteLength(bytes.text, "utf8") <= MAX_BYTES, "the notice is inside the byte budget too");
  assert.match(bytes.text, /Narrow the request/);
  assert.match(bytes.text, /Narrow the request/);
});

test("arguments map modes and detail levels onto ast-grep outline flags", () => {
  assert.deepEqual(outlineArgs("outline", "/a.ts"), ["outline", "--items", "structure", "--view", "digest", "--color", "never", "/a.ts"]);
  assert.deepEqual(outlineArgs("outline", "/a.ts", { detail: "names" }), ["outline", "--items", "structure", "--view", "names", "--color", "never", "/a.ts"]);
  assert.deepEqual(outlineArgs("imports", "/a.ts", { detail: "signatures" }), ["outline", "--items", "imports", "--view", "signatures", "--color", "never", "/a.ts"]);
  assert.deepEqual(outlineArgs("exports", "/a.ts", { detail: "expanded" }), ["outline", "--items", "exports", "--view", "expanded", "--color", "never", "/a.ts"]);
  // A symbol pattern stays one argv element: no shell interpolation, no quoting games.
  const symbol = outlineArgs("symbol", "/a.ts", { symbol: "helper|Widget", detail: "digest" });
  assert.deepEqual(symbol, ["outline", "--items", "structure", "--view", "digest", "--color", "never", "--match", "helper|Widget", "/a.ts"]);
});

test("member fallback reads member lines and rejects unusable patterns", () => {
  assert.deepEqual(memberMatches(digest, "bump"), ["/tmp/sample.ts", "      method: bump, label"]);
  assert.deepEqual(memberMatches(digest, "constructor"), ["/tmp/sample.ts", "      constructor: constructor"]);
  assert.deepEqual(memberMatches(digest, "nothing-here"), []);
  assert.deepEqual(memberMatches(digest, "["), [], "matching is literal, so a pattern character is just a character");
  assert.deepEqual(memberMatches(digest, "^("), [], "no regular expression ever runs over file content");
  const long = ["/tmp/long.ts", "      method: " + "x".repeat(5000)].join("\n");
  assert.deepEqual(memberMatches(long, "xxx").length, 2, "literal matching has no pathological case");
});

test("the read guard blocks only large supported whole-file reads", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pi-rc-nav-"));
  try {
    const big = join(directory, "Big.java");
    const small = join(directory, "Small.java");
    const other = join(directory, "notes.txt");
    await writeFile(big, "x".repeat(30 * 1024));
    await writeFile(small, "class Small {}");
    await writeFile(other, "x".repeat(30 * 1024));
    const settings = config({ PI_RC_CODE_NAV_GUARD: "1" });
    const allowed = { available: true, allowed: true, cwd: directory, settings };

    const reason = guardDecision({ path: "Big.java" }, allowed);
    assert.ok(reason);
    assert.match(reason!, /Big\.java is 30 KB of source/);
    assert.match(reason!, /Call code_nav first/);
    assert.match(reason!, /offset and limit/);
    assert.equal(reason, wholeFileReason(big, 30 * 1024));

    assert.equal(guardDecision({ path: "Big.java", offset: 1 }, allowed), undefined, "an explicit offset is the override");
    assert.equal(guardDecision({ path: "Big.java", limit: 40 }, allowed), undefined);
    assert.equal(guardDecision({ path: "Small.java" }, allowed), undefined, "small files are untouched");
    assert.equal(guardDecision({ path: "notes.txt" }, allowed), undefined, "unsupported types are untouched");
    assert.equal(guardDecision({ path: "Missing.java" }, allowed), undefined, "a missing file is Pi's error to report");
    assert.equal(guardDecision({ path: big }, { ...allowed, available: false }), undefined, "no navigation, no blocking");
    assert.equal(guardDecision({ path: big }, { ...allowed, allowed: false }), undefined, "an allowlist without code_nav means no blocking");
    assert.equal(guardDecision({ path: big }, { ...allowed, settings: config({}) }), undefined, "the guard is off unless asked for");
    assert.equal(guardDecision({ path: big }, { ...allowed, settings: config({ PI_RC_CODE_NAV: "off" }) }), undefined);
    assert.equal(guardDecision({ path: big }, { ...allowed, settings: config({ PI_RC_CODE_NAV_MAX_BYTES: String(40 * 1024) }) }), undefined);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("detection requires the binary and its outline subcommand", async () => {
  assert.deepEqual(await detect(runner([{ code: 127, stderr: "not found" }]), "ast-grep"), { available: false, reason: "`ast-grep` was not found or did not run" });
  const shim = await detect(runner([]), "ast-grep.cmd");
  assert.equal(shim.available, false);
  assert.match(shim.reason!, /Windows shell shim/);
  assert.match(shim.reason!, /ast-grep\.exe/);
  assert.deepEqual(await detect(runner([{ stdout: "ast-grep 0.45.3\n" }, { code: 2 }]), "ast-grep"), { available: false, reason: "`ast-grep` is too old: it has no outline subcommand" });
  assert.deepEqual(await detect(runner([{ stdout: "ast-grep 0.45.3\n" }, { stdout: "Usage: ast-grep outline" }]), "ast-grep"), { available: true, version: "ast-grep 0.45.3" });
});

test("the tool explains a missing binary, validates patterns and outlines real output", async () => {
  const absent = createCodeNav({ run: runner([{ code: 127 }]), env: {} });
  await absent.start();
  const unavailable = await absent.outline({ mode: "outline", path: "a.ts" }, "/tmp");
  assert.equal(unavailable.ok, false);
  assert.ok(unavailable.text.includes(installHint));
  assert.match(unavailable.text, /was not found/);

  const calls: string[][] = [];
  const nav = createCodeNav({ run: runner([{ stdout: "ast-grep 0.45.3" }, { stdout: "Usage" }, { stdout: digest }], calls), env: {} });
  await nav.start();
  const outlined = await nav.outline({ mode: "outline", path: "sample.ts", detail: "digest" }, "/tmp");
  assert.equal(outlined.ok, true);
  assert.equal(outlined.text, digest);
  assert.deepEqual(calls.at(-1), [binary, "outline", "--items", "structure", "--view", "digest", "--color", "never", resolve("/tmp", "sample.ts")]);

  const invalid = await nav.outline({ mode: "symbol", path: "sample.ts", symbol: "[" }, "/tmp");
  assert.equal(invalid.ok, false);
  assert.match(invalid.text, /Invalid symbol pattern/);
  assert.equal(calls.length, 3, "an invalid pattern never reaches the binary");

  const missingSymbol = await nav.outline({ mode: "symbol", path: "sample.ts" }, "/tmp");
  assert.equal(missingSymbol.ok, false);
  assert.match(missingSymbol.text, /needs a symbol name/);
});

test("source, paths and warnings containing nothing found preserve real outlines", async () => {
  const outputs = [
    { path: "sample.ts", stdout: '/tmp/sample.ts\n1: export function message() { return "nothing found"; }' },
    { path: "nothing found.ts", stdout: '/tmp/nothing found.ts\n1: export function message() {}' },
    { path: "sample.ts", stdout: digest, stderr: "warning: custom rules path /tmp/nothing found.yml" },
  ];
  for (const { path, stdout, stderr } of outputs) {
    for (const mode of ["outline", "symbol", "imports", "exports"] as const) {
      const calls: string[][] = [];
      const nav = createCodeNav({
        run: runner([
          { stdout: "ast-grep 0.45.3" }, { stdout: "Usage" },
          { stdout, stderr },
        ], calls),
        env: {},
      });
      const result = await nav.outline({ mode, path, symbol: "message" }, "/tmp");
      assert.equal(result.ok, true);
      assert.equal(result.text, stdout, `${mode} must preserve the outline`);
      assert.equal(calls.length, 3, "real symbol results never trigger a member fallback");
    }
  }
});

test("complete no-match diagnostics still return empty outlines and trigger member fallback", async () => {
  // ast-grep's text emitter prints this diagnostic alone or after a file path, with exit code zero.
  for (const stdout of ["nothing found\n", "/tmp/sample.ts\r\nnothing found\r\n"]) {
    const nav = createCodeNav({
      run: runner([{ stdout: "ast-grep 0.45.3" }, { stdout: "Usage" }, { stdout }, { stdout }, { stdout: digest }]),
      env: {},
    });
    const outlined = await nav.outline({ mode: "outline", path: "sample.ts" }, "/tmp");
    assert.deepEqual(outlined, { ok: true, text: `${resolve("/tmp", "sample.ts")}: nothing found` });
    const member = await nav.outline({ mode: "symbol", path: "sample.ts", symbol: "bump" }, "/tmp");
    assert.equal(member.ok, true);
    assert.match(member.text, /method: bump, label/);
  }
});

test("nonzero exits mentioning nothing found stay errors and release the read guard", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pi-rc-nav-no-match-"));
  try {
    const path = join(directory, "nothing found.ts");
    await writeFile(path, "x".repeat(30 * 1024));
    for (const mode of ["outline", "symbol"] as const) {
      for (const stdout of ["", "nothing found\n"]) {
        const stderr = `error: cannot read ${path}: permission denied`;
        const calls: string[][] = [];
        const nav = createCodeNav({
          run: runner([{ stdout: "ast-grep 0.45.3" }, { stdout: "Usage" }, { code: 1, stdout, stderr }], calls),
          env: { PI_RC_CODE_NAV_GUARD: "1" },
        });
        await nav.start();
        nav.setActiveTools(["read", "code_nav"]);
        assert.match(String(nav.guard({ path }, directory)), /Blocked:/);
        const result = await nav.outline({ mode, path, symbol: "message" }, directory);
        assert.equal(result.ok, false);
        assert.ok(result.text.includes(stderr), "the original failure is preserved");
        assert.equal(calls.length, 3, "a failed run never starts a member fallback");
        assert.equal(nav.guard({ path }, directory), undefined);
      }
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("a member name falls back to scanning members and a failed run reports its cause", async () => {
  const calls: string[][] = [];
  const nav = createCodeNav({
    run: runner([{ stdout: "ast-grep 0.45.3" }, { stdout: "Usage" }, { stdout: "/tmp/sample.ts\nnothing found" }, { stdout: digest }], calls),
    env: {},
  });
  await nav.start();
  const found = await nav.outline({ mode: "symbol", path: "sample.ts", symbol: "bump" }, "/tmp");
  assert.equal(found.ok, true);
  assert.match(found.text, /method: bump, label/);
  assert.match(found.text, /--match only covers top-level items/);
  assert.deepEqual(calls.at(-1), [binary, "outline", "--items", "structure", "--view", "expanded", "--color", "never", resolve("/tmp", "sample.ts")]);

  const nothing = createCodeNav({
    run: runner([{ stdout: "ast-grep 0.45.3" }, { stdout: "Usage" }, { stdout: "/tmp/sample.ts\nnothing found" }, { stdout: digest }]),
    env: {},
  });
  await nothing.start();
  assert.equal((await nothing.outline({ mode: "symbol", path: "sample.ts", symbol: "absent" }, "/tmp")).text, `${resolve("/tmp", "sample.ts")}: nothing found for absent`);

  const failing = createCodeNav({
    run: runner([{ stdout: "ast-grep 0.45.3" }, { stdout: "Usage" }, { code: 1, stderr: "Error: Cannot parse outline item matcher" }]),
    env: {},
  });
  await failing.start();
  const error = await failing.outline({ mode: "outline", path: "sample.ts" }, "/tmp");
  assert.equal(error.ok, false);
  assert.match(error.text, /Cannot parse outline item matcher/);
});

test("the extension registers one tool and blocks reads only through the guard", async () => {
  const handlers = new Map<string, Function>();
  const tools: { name: string; description: string }[] = [];
  const warnings: string[] = [];
  const pi = {
    on: (event: string, handler: Function) => handlers.set(event, handler),
    registerTool: (tool: { name: string; description: string }) => tools.push(tool),
    getActiveTools: () => ["read", "bash"],
  };
  extension(pi as never);
  assert.deepEqual(tools.map((tool) => tool.name), ["code_nav"]);
  assert.match(tools[0].description, /before reading a large file/);

  const ctx = { cwd: "/tmp", hasUI: true, ui: { notify: (message: string) => warnings.push(message) } };
  const event = { systemPromptOptions: { selectedTools: ["read", "code_nav"] as string[] } };
  handlers.get("before_agent_start")!(event, ctx);
  assert.deepEqual(event.systemPromptOptions.selectedTools, ["read", "code_nav"], "the prompt options are left alone");

  // Detection is lazy: nothing runs at registration, so there is no session_start handler and no startup warning.
  assert.equal(handlers.has("session_start"), false);
  assert.deepEqual(warnings, []);
  assert.equal(handlers.get("tool_call")!({ toolName: "read", input: { path: "/tmp/anything.java" } }, ctx), undefined);
  assert.equal(handlers.get("tool_call")!({ toolName: "bash", input: { command: "ls" } }, ctx), undefined);
});

test("a failed navigation fails open for that file and reports the failure", async () => {
  const nav = createCodeNav({ run: runner([{ stdout: "ast-grep 0.45.3" }, { stdout: "Usage" }, { code: 1, stderr: "error: cannot parse file" }]), env: { PI_RC_CODE_NAV_GUARD: "1" } });
  nav.setActiveTools(["read", "code_nav"]);
  const broken = resolve("/tmp", "broken.ts");
  const failed = await nav.outline({ mode: "symbol", path: "broken.ts", symbol: "run" }, "/tmp");
  assert.equal(failed.ok, false);
  assert.ok(failed.text.includes(`code_nav failed for ${broken}`), `expected the failure to name ${broken}: ${failed.text}`);
  assert.equal(nav.guard({ path: broken }, "/tmp"), undefined, "the guard stops blocking a file navigation could not handle");
});

test("a failed member fallback is a failure, not a false no-match", async () => {
  for (const failure of [
    { code: 1, stderr: "error: regex parse error" },
    { code: 1, stderr: "error: cannot read /tmp/nothing found.ts" },
    { code: 1, stdout: "nothing found\n", stderr: "error: cannot read file" },
  ]) {
    const nav = createCodeNav({
      run: runner([
        { stdout: "ast-grep 0.45.3" }, { stdout: "Usage" },
        { code: 0, stdout: "/tmp/sample.ts\nnothing found\n" },
        failure,
      ]),
      env: {},
    });
    const result = await nav.outline({ mode: "symbol", path: "sample.ts", symbol: "handle" }, "/tmp");
    assert.equal(result.ok, false);
    assert.ok(result.text.includes(failure.stderr), "the original fallback failure is preserved");
    assert.ok(!/nothing found for handle/.test(result.text), "a failed fallback is never reported as no match");
  }
});

test("an empty active tool set never blocks a read", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pi-rc-nav-empty-"));
  try {
    const big = join(directory, "Big.java");
    await writeFile(big, "x".repeat(30 * 1024));
    const nav = createCodeNav({ run: runner([{ stdout: "ast-grep 0.45.3" }, { stdout: "Usage" }]), env: { PI_RC_CODE_NAV_GUARD: "1" } });
    await nav.start();
    nav.setActiveTools([]);
    assert.equal(nav.guard({ path: big }, directory), undefined, "a model that cannot call code_nav must never be blocked");
    nav.setActiveTools(["read", "code_nav"]);
    assert.match(String(nav.guard({ path: big }, directory)), /Blocked:/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("no second process starts once the deadline is spent", async () => {
  const calls: string[][] = [];
  let spent = false;
  const run = async (command: string, args: string[]) => {
    calls.push(args);
    if (args[0] === "--version") return { code: 0, stdout: "ast-grep 0.45.3", stderr: "" };
    if (args[0] === "outline" && args.includes("--help")) return { code: 0, stdout: "Usage", stderr: "" };
    if (!spent) { spent = true; await new Promise((resolve) => setTimeout(resolve, 5100)); return { code: 0, stdout: "nothing found", stderr: "" }; }
    return { code: 0, stdout: digest, stderr: "" };
  };
  const nav = createCodeNav({ run, env: {} });
  const result = await nav.outline({ mode: "symbol", path: "sample.ts", symbol: "handle" }, "/tmp");
  assert.equal(result.ok, false);
  assert.match(result.text, /ran out of time before the member fallback/);
  assert.equal(calls.filter((args) => args[0] === "outline" && !args.includes("--help")).length, 1, "the fallback never starts after the budget is gone");
});

test("cancellation and invalid symbols also fail open for that file", async () => {
  const nav = createCodeNav({ run: runner([{ stdout: "ast-grep 0.45.3" }, { stdout: "Usage" }, { stdout: digest }]), env: { PI_RC_CODE_NAV_GUARD: "1" } });
  nav.setActiveTools(["read", "code_nav"]);
  const controller = new AbortController();
  controller.abort();
  const cancelled = await nav.outline({ mode: "outline", path: "big.ts" }, "/tmp", controller.signal);
  assert.equal(cancelled.ok, false);
  assert.match(cancelled.text, /cancelled/);
  assert.equal(nav.guard({ path: resolve("/tmp", "big.ts") }, "/tmp"), undefined, "a cancelled outline must not leave the file blocked");

  const invalid = await nav.outline({ mode: "symbol", path: "other.ts", symbol: "[" }, "/tmp");
  assert.equal(invalid.ok, false);
  assert.match(invalid.text, /Invalid symbol pattern/);
  assert.equal(nav.guard({ path: resolve("/tmp", "other.ts") }, "/tmp"), undefined, "an invalid pattern must not leave the file blocked");
});

test("a cancelled navigation never starts detection", async () => {
  const calls: string[][] = [];
  const nav = createCodeNav({ run: runner([{ stdout: "ast-grep 0.45.3" }, { stdout: "Usage" }], calls), env: {} });
  const controller = new AbortController();
  controller.abort();
  const result = await nav.outline({ mode: "outline", path: "big.ts" }, "/tmp", controller.signal);
  assert.equal(result.ok, false);
  assert.equal(calls.length, 0, "nothing runs, not even detection, once the caller has cancelled");
});

test("the detection probes share the navigation budget and honour the signal", async () => {
  const calls: { args: string[]; timeout: number; signal?: AbortSignal }[] = [];
  const run = async (command: string, args: string[], timeout: number, signal?: AbortSignal) => {
    calls.push({ args, timeout, signal });
    return args[0] === "--version" ? { code: 0, stdout: "ast-grep 0.45.3", stderr: "" } : { code: 0, stdout: "Usage", stderr: "" };
  };
  const nav = createCodeNav({ run, env: {} });
  const controller = new AbortController();
  await nav.outline({ mode: "outline", path: "a.ts" }, "/tmp", controller.signal);
  assert.equal(calls.length, 3, "two detection probes, then the outline call");
  assert.deepEqual(calls[2].args.slice(0, 2), ["outline", "--items"], "the third call is the navigation itself");
  assert.equal(calls[0].signal, controller.signal, "the signal reaches detection");
  assert.ok(calls[0].timeout <= 5000 && calls[1].timeout <= 5000, "both probes stay inside the 5 second budget");
});

test("a slow first probe leaves no budget for the second", async () => {
  const calls: { args: string[]; timeout: number }[] = [];
  const run = async (command: string, args: string[], timeout: number) => {
    calls.push({ args, timeout });
    if (args[0] === "--version") { await new Promise((r) => setTimeout(r, 300)); return { code: 0, stdout: "ast-grep 0.45.3", stderr: "" }; }
    return { code: 0, stdout: "Usage", stderr: "" };
  };
  const detected = await detect(run, "ast-grep", { timeout: 200 });
  assert.equal(detected.available, false, "the deadline expired between probes");
  assert.equal((detected as { transient?: boolean }).transient, true, "an expired deadline is transient, not a verdict");
  assert.equal(calls.length, 1, "the second probe never starts once the budget is spent");
});

test("a cancelled detection is not cached, so the next navigation retries", async () => {
  let healthy = false;
  const calls: string[] = [];
  const run = async (command: string, args: string[]) => {
    calls.push(args[0]);
    if (args[0] === "--version") return healthy ? { code: 0, stdout: "ast-grep 0.45.3", stderr: "" } : { code: 1, stdout: "", stderr: "interrupted" };
    return { code: 0, stdout: "Usage", stderr: "" };
  };
  const nav = createCodeNav({ run, env: {} });
  const controller = new AbortController();
  controller.abort();
  const first = await nav.outline({ mode: "outline", path: "a.ts" }, "/tmp", controller.signal);
  assert.equal(first.ok, false);
  assert.equal(calls.length, 0, "nothing ran on the cancelled call");
  healthy = true;
  const second = await nav.outline({ mode: "outline", path: "a.ts" }, "/tmp");
  assert.equal(second.ok, true, "a healthy retry after a cancellation still detects the binary");
  assert.deepEqual(calls.slice(0, 2), ["--version", "outline"]);
});

test("a version probe that times out and returns nonzero is transient, not a missing binary", async () => {
  let first = true;
  const run: Run = async (command, args) => {
    if (args[0] === "--version" && first) {
      first = false;
      await new Promise((r) => setTimeout(r, 150));
      return { code: 1, stdout: "", stderr: "Command failed: ast-grep --version" };
    }
    return args[0] === "--version"
      ? { code: 0, stdout: "ast-grep 0.45.3", stderr: "" }
      : { code: 0, stdout: "Usage", stderr: "" };
  };
  const detected = await detect(run, "ast-grep", { timeout: 100 });
  assert.equal(detected.available, false);
  assert.equal((detected as { transient?: boolean }).transient, true, "a timed-out probe says nothing about the binary");
  assert.notEqual(detected.reason, "`ast-grep` was not found or did not run");
  const retry = await detect(run, "ast-grep", { timeout: 5000 });
  assert.equal(retry.available, true, "the healthy retry detects the binary");
});

test("an outline probe that times out and returns nonzero is transient, not an outdated binary", async () => {
  let first = true;
  const run: Run = async (command, args) => {
    if (args[0] === "outline" && first) {
      first = false;
      await new Promise((r) => setTimeout(r, 150));
      return { code: 2, stdout: "", stderr: "Command failed: ast-grep outline --help" };
    }
    return args[0] === "--version"
      ? { code: 0, stdout: "ast-grep 0.45.3", stderr: "" }
      : { code: 0, stdout: "Usage", stderr: "" };
  };
  const detected = await detect(run, "ast-grep", { timeout: 100 });
  assert.equal(detected.available, false);
  assert.equal((detected as { transient?: boolean }).transient, true, "a timed-out probe says nothing about outline support");
  assert.notEqual(detected.reason, "`ast-grep` is too old: it has no outline subcommand");
  const retry = await detect(run, "ast-grep", { timeout: 5000 });
  assert.equal(retry.available, true);
});

test("a runner-reported timeout is transient even when the budget has not run out", async () => {
  const run: Run = async (command, args) => args[0] === "--version"
    ? { code: 1, timedOut: true, stdout: "", stderr: "killed by timeout" }
    : { code: 0, stdout: "Usage", stderr: "" };
  const detected = await detect(run, "ast-grep", { timeout: 5000 });
  assert.equal(detected.available, false);
  assert.equal((detected as { transient?: boolean }).transient, true);
  assert.equal(detected.reason, "the version probe timed out");
});

test("a timed-out detection is not cached, so the next navigation retries", async () => {
  let healthy = false;
  const calls: string[] = [];
  const run: Run = async (command, args) => {
    calls.push(args[0]);
    if (args[0] === "--version") {
      if (!healthy) { await new Promise((r) => setTimeout(r, 150)); return { code: 1, stdout: "", stderr: "timeout" }; }
      return { code: 0, stdout: "ast-grep 0.45.3", stderr: "" };
    }
    return { code: 0, stdout: "Usage", stderr: "" };
  };
  const nav = createCodeNav({ run, env: {} });
  const detected = await nav.start(run, { timeout: 100 });
  assert.equal(detected.available, false);
  assert.equal(nav.available, false, "a timed-out probe is not cached as a verdict");
  healthy = true;
  const again = await nav.start(run, { timeout: 5000 });
  assert.equal(again.available, true, "the retry succeeds once the probe can answer");
});

test("an expired deadline during detection is retried rather than cached", async () => {
  let first = true;
  const calls: string[] = [];
  const run = async (command: string, args: string[]) => {
    calls.push(args[0]);
    if (first) { first = false; await new Promise((r) => setTimeout(r, 150)); }
    return args[0] === "--version" ? { code: 0, stdout: "ast-grep 0.45.3", stderr: "" } : { code: 0, stdout: "Usage", stderr: "" };
  };
  const nav = createCodeNav({ run, env: {} });
  const detected = await nav.start(run, { timeout: 100 });
  assert.equal(detected.available, false);
  assert.equal(nav.available, false, "a transient failure is not cached as a verdict");
  const again = await nav.start(run, { timeout: 5000 });
  assert.equal(again.available, true, "the retry succeeds once there is budget");
});

