import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import extension, {
  createBuildFilter, detectToolchain, filterOutput, logName, writeLog,
} from "../extensions/build_output.ts";

// Real builds are long; the filter only runs above 800 bytes or 15 lines, so the fixtures are padded with the
// kind of repetition that makes filtering worth it.
const pad = (line: string, count: number) => Array.from({ length: count }, () => line);

const mavenSuccess = [
  "[INFO] Scanning for projects...",
  ...pad("[INFO] Downloading from central: https://repo.maven.apache.org/maven2/org/foo/1.0/foo-1.0.jar", 12),
  "[INFO] Downloading from central: https://repo.maven.apache.org/maven2/org/foo/1.0/foo-1.0.jar",
  "[INFO] Downloaded from central: https://repo.maven.apache.org/maven2/org/foo/1.0/foo-1.0.jar (12 kB at 30 kB/s)",
  "[INFO] --- surefire:3.2.5:test (default-test) @ app ---",
  "[INFO] Tests run: 12, Failures: 0, Errors: 0, Skipped: 1, Time elapsed: 3.4 s -- in com.example.AppTest",
  "[WARNING] The POM for org.bar:baz:jar:2.0 is invalid",
  "[INFO] BUILD SUCCESS",
  "[INFO] Total time:  12.345 s",
].join("\n");

const mavenFailure = [
  ...pad("[INFO] Downloading from central: https://repo.maven.apache.org/maven2/org/foo/1.0/foo-1.0.jar", 12),
  "[ERROR] Tests run: 5, Failures: 1, Errors: 0, Skipped: 0, Time elapsed: 0.4 s <<< FAILURE!",
  "org.opentest4j.AssertionFailedError: expected: <1> but was: <2>",
  "\tat org.junit.jupiter.api.AssertionUtils.fail(AssertionUtils.java:39)",
  "\tat org.junit.jupiter.api.Assertions.assertEquals(Assertions.java:100)",
  "\tat com.example.WidgetTest.bump(WidgetTest.java:42)",
  "\tat java.base/java.lang.reflect.Method.invoke(Method.java:568)",
  "Caused by: java.lang.IllegalStateException: boom",
  "[ERROR] BUILD FAILURE",
  "[INFO] Total time:  9.876 s",
].join("\n");

const vitestSuccess = [
  ...pad(" ✓ tests/x.test.ts (1 test) 3ms", 12),
  " ✓ tests/a.test.ts (3 tests) 12ms",
  " ✓ tests/b.test.ts (2 tests) 8ms",
  "",
  " Test Files  2 passed (2)",
  "      Tests  5 passed (5)",
  "   Duration  1.23s",
].join("\n");

const vitestFailure = [
  ...pad(" ✓ tests/x.test.ts (1 test) 3ms", 12),
  " ❯ tests/a.test.ts (3 tests | 1 failed) 15ms",
  "   × adds numbers 4ms",
  "     → expected 3 to be 4",
  " Test Files  1 failed (1)",
  "      Tests  1 failed | 2 passed (3)",
].join("\n");

const jestOutput = [
  ...pad("PASS src/ok.test.js", 12),
  "PASS src/a.test.js",
  "FAIL src/b.test.js",
  "  ● adds numbers",
  "    expect(received).toBe(expected)",
  "    Expected: 4",
  "    Received: 3",
  "      at Object.<anonymous> (src/b.test.js:5:20)",
  "Tests:       1 failed, 1 passed, 2 total",
  "Time:        1.5 s",
].join("\n");

const npmNoise = [
  ...pad("⸨#####⸩ ⠋ reify:dep: timing reifyNode", 12),
  "npm WARN deprecated foo@1.0.0: use bar instead",
  "> app@1.0.0 test",
  "> node --test",
  "ok 1 - works",
  "added 12 packages in 3s",
].join("\n");

test("commands map to a toolchain without guessing", () => {
  assert.equal(detectToolchain("./mvnw -q test"), "maven");
  assert.equal(detectToolchain("mvn clean verify"), "maven");
  assert.equal(detectToolchain("npx vitest run tests/a.test.ts"), "vitest");
  assert.equal(detectToolchain("pnpm exec jest --watch=false"), "jest");
  assert.equal(detectToolchain("npm test"), "package-manager");
  assert.equal(detectToolchain("pnpm install"), "package-manager");
  assert.equal(detectToolchain("yarn build"), "package-manager");
  assert.equal(detectToolchain("ls -la"), undefined);
  assert.equal(detectToolchain("grep -r mvn ."), undefined);
});

test("maven success keeps the summary and the warning count, drops download noise", () => {
  const result = filterOutput({ command: "mvn test", text: mavenSuccess, isError: false });
  assert.equal(result.applied, true);
  assert.match(result.text, /BUILD SUCCESS/);
  assert.match(result.text, /Tests run: 12, Failures: 0, Errors: 0, Skipped: 1/);
  assert.match(result.text, /Total time: {2}12\.345 s/);
  assert.match(result.text, /1 warning/);
  assert.doesNotMatch(result.text, /Downloading from/);
  assert.doesNotMatch(result.text, /surefire:3\.2\.5/);
});

test("maven failure keeps diagnostics and application frames, collapses library frames", () => {
  const result = filterOutput({ command: "mvn test", text: mavenFailure, isError: true });
  assert.equal(result.applied, true);
  assert.match(result.text, /BUILD FAILURE/);
  assert.match(result.text, /AssertionFailedError: expected: <1> but was: <2>/);
  assert.match(result.text, /Caused by: java\.lang\.IllegalStateException: boom/);
  assert.match(result.text, /at com\.example\.WidgetTest\.bump\(WidgetTest\.java:42\)/, "application frames are never dropped");
  assert.match(result.text, /\[2 library frames omitted\]/);
  assert.match(result.text, /\[1 library frame omitted\]/);
  assert.doesNotMatch(result.text, /org\.junit\.jupiter\.Assertions\.assertEquals/);
});

test("vitest and jest keep their real summaries and every failure", () => {
  const success = filterOutput({ command: "npx vitest run", text: vitestSuccess, isError: false });
  assert.equal(success.applied, true);
  assert.match(success.text, /Test Files {2}2 passed \(2\)/);
  assert.match(success.text, /Tests {2}5 passed \(5\)/);
  assert.match(success.text, /Duration {2}1\.23s/);

  const failed = filterOutput({ command: "npx vitest run", text: vitestFailure, isError: true });
  assert.equal(failed.applied, true);
  assert.match(failed.text, /× adds numbers/);
  assert.match(failed.text, /expected 3 to be 4/);
  assert.match(failed.text, /1 failed/);

  const jest = filterOutput({ command: "npx jest", text: jestOutput, isError: true });
  assert.equal(jest.applied, true);
  assert.match(jest.text, /FAIL src\/b\.test\.js/);
  assert.match(jest.text, /● adds numbers/);
  assert.match(jest.text, /Expected: 4/);
  assert.match(jest.text, /Tests: {7}1 failed, 1 passed, 2 total/);
});

test("a failed run is never reported as a pass", () => {
  const failed = filterOutput({ command: "npx vitest run", text: vitestFailure, isError: true });
  assert.match(failed.text, /failed/);
  const jest = filterOutput({ command: "npx jest", text: jestOutput, isError: true });
  assert.match(jest.text, /FAIL/);
});

test("package-manager noise is dropped while real lines survive", () => {
  const result = filterOutput({ command: "npm install", text: npmNoise, isError: false });
  assert.equal(result.applied, true);
  assert.match(result.text, /added 12 packages in 3s/);
  assert.doesNotMatch(result.text, /⸨/);
});

test("small, unrecognised and bypassed output is returned untouched", () => {
  const small = "BUILD SUCCESS";
  assert.deepEqual(filterOutput({ command: "mvn test", text: small, isError: false }), { text: small, applied: false });
  assert.deepEqual(filterOutput({ command: "ls", text: mavenSuccess, isError: false }), { text: mavenSuccess, applied: false });
  assert.deepEqual(filterOutput({ command: "mvn test", text: mavenSuccess, isError: false }, { RAW: "1" }), { text: mavenSuccess, applied: false });
  assert.deepEqual(filterOutput({ command: "mvn test", text: mavenSuccess, isError: false }, { DEBUG: "1" }), { text: mavenSuccess, applied: false });
});

test("thin results fall back to the last lines instead of a useless summary", () => {
  const text = ["[INFO] Scanning for projects...", ...Array.from({ length: 60 }, (_, index) => `\tat com.example.Line${index}(Line${index}.java:1)`), "[ERROR] BUILD FAILURE"].join("\n");
  const result = filterOutput({ command: "mvn test", text, isError: true });
  assert.equal(result.applied, true);
  assert.match(result.text, /BUILD FAILURE/);
  assert.ok(result.text.split("\n").length >= 3);
});

test("the result is replaced only when a log holds the original", () => {
  const logs: { callId: string; text: string }[] = [];
  const filter = createBuildFilter({ writeLog: (callId, text) => { logs.push({ callId, text }); return `/tmp/${callId}.log`; } });
  const event = { toolName: "bash", toolCallId: "call-1", input: { command: "mvn test" }, content: [{ type: "text", text: mavenSuccess }], isError: false };
  const replaced = filter(event) as { content: { type: string; text: string }[] };
  assert.ok(replaced);
  assert.match(replaced.content[0].text, /BUILD SUCCESS/);
  assert.match(replaced.content[0].text, /Full output: \/tmp\/call-1\.log/);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].text, mavenSuccess, "the log keeps the untouched original");

  const broken = createBuildFilter({ writeLog: () => { throw new Error("disk full"); } });
  assert.equal(broken(event), undefined, "no log means no filtering");

  const other = createBuildFilter({ writeLog: () => "/tmp/x.log" });
  assert.equal(other({ ...event, toolName: "read" }), undefined);
  assert.equal(other({ ...event, input: { command: "ls" } }), undefined);
  assert.equal(other({ ...event, content: [{ type: "text", text: "tiny" }] }), undefined);
});

test("log files are named predictably, written with restrictive permissions and stay out of the way", () => {
  assert.equal(logName("call/../etc"), "pi-build-calletc.log");
  assert.equal(logName(""), "pi-build-call.log");
  const path = writeLog(tmpdir(), "pi-rc-test-call", "original output");
  assert.ok(path.startsWith(tmpdir()));
  assert.equal(readFileSync(path, "utf8"), "original output");
  if (process.platform !== "win32") assert.equal(statSync(path).mode & 0o777, 0o600);
});

test("the extension registers one tool_result handler and leaves other tools alone", () => {
  const handlers = new Map<string, Function>();
  extension({ on: (event: string, handler: Function) => handlers.set(event, handler) } as never);
  const handler = handlers.get("tool_result");
  assert.ok(handler);
  assert.equal(handler!({ toolName: "read", toolCallId: "x", input: {}, content: [], isError: false }), undefined);
});
