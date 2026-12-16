import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";

// Filtering is opt-in, so the suite enables it once; the default-off test passes an explicit empty env.
process.env.PI_RC_BUILD_FILTER = "1";
import extension, {
  createBuildFilter, detectToolchain, filterOutput, logName, writeLog,
} from "../extensions/build_output.ts";

// Real builds are long; the filter only runs above 800 bytes or 15 lines, so fixtures carry the kind of
// repetition that makes filtering worth it.
const pad = (line: string, count: number) => Array.from({ length: count }, () => line);
const download = "[INFO] Downloading from central: https://repo.maven.apache.org/maven2/org/foo/1.0/foo-1.0.jar";

const mavenSuccess = [
  "[INFO] Scanning for projects...",
  ...pad(download, 12),
  "[INFO] --- surefire:3.2.5:test (default-test) @ app ---",
  "[INFO] Tests run: 12, Failures: 0, Errors: 0, Skipped: 1, Time elapsed: 3.4 s -- in com.example.AppTest",
  "[WARNING] The POM for org.bar:baz:jar:2.0 is invalid",
  "[INFO] BUILD SUCCESS",
  "[INFO] Total time:  12.345 s",
].join("\n");

const mavenFailure = [
  ...pad(download, 12),
  "[ERROR] Tests run: 5, Failures: 1, Errors: 0, Skipped: 0, Time elapsed: 0.4 s <<< FAILURE!",
  "org.opentest4j.AssertionFailedError: expected: <1> but was: <2>",
  "\tat org.junit.jupiter.api.AssertionUtils.fail(AssertionUtils.java:39)",
  "\tat org.junit.jupiter.api.Assertions.assertEquals(Assertions.java:100)",
  "\tat com.example.WidgetTest.bump(WidgetTest.java:42)",
  "\tat org.springframework.core.Method.invoke(Method.java:568)",
  "\tat java.base/java.lang.reflect.Method.invoke(Method.java:568)",
  "Caused by: java.lang.IllegalStateException: boom",
  "[ERROR] BUILD FAILURE",
].join("\n");

const vitestFailure = [
  ...pad(" ✓ tests/x.test.ts (1 test) 3ms", 12),
  " ❯ tests/a.test.ts (3 tests | 1 failed) 15ms",
  "   × adds numbers 4ms",
  "     → expected 3 to be 4",
  "AssertionError: expected 3 to be 4",
  " ❯ tests/a.test.ts:12:5",
  "     10|   const value = add(1, 2);",
  "     11|   // a multiline diff the model needs",
  "     12|   expect(value).toBe(4);",
  "       |                  ^",
  "      at node_modules/vitest/dist/chunk.js:1:1",
  "      at node_modules/@vitest/runner/dist/index.js:2:2",
  " Test Files  1 failed (1)",
  "      Tests  1 failed | 2 passed (3)",
].join("\n");

const jestOutput = [
  ...pad("PASS src/ok.test.js", 12),
  "FAIL src/b.test.js",
  "  ● adds numbers",
  "    expect(received).toBe(expected)",
  "    Expected: 4",
  "    Received: 3",
  "      at Object.<anonymous> (src/b.test.js:5:20)",
  "      at node_modules/jest-circus/build/run.js:1:1",
  "Tests:       1 failed, 1 passed, 2 total",
  "Time:        1.5 s",
].join("\n");

test("only real build and test tools are recognised", () => {
  assert.equal(detectToolchain("./mvnw -q test"), "maven");
  assert.equal(detectToolchain("mvn test && cat build.log"), undefined, "a compound command is never filtered");
  assert.equal(detectToolchain("mvn test | tail -20"), undefined);
  assert.equal(detectToolchain("npx --yes vitest run"), "vitest");
  assert.equal(detectToolchain("npx some-tool --include jest"), undefined, "the tool must be the command, not a later word");
  assert.equal(detectToolchain("npx vitest run tests/a.test.ts"), "vitest");
  assert.equal(detectToolchain("pnpm exec jest --watch=false"), "jest");
  assert.equal(detectToolchain("ls -la"), undefined);
  assert.equal(detectToolchain("grep -r mvn ."), undefined);
  // A package manager's own output cannot be classified safely, so it is never filtered.
  assert.equal(detectToolchain("npm test"), undefined);
  assert.equal(detectToolchain("pnpm install"), undefined);
  assert.equal(detectToolchain("yarn build"), undefined);
});

test("maven keeps every diagnostic and removes only downloads, with a warning count added", () => {
  const result = filterOutput({ command: "mvn test", text: mavenSuccess, isError: false });
  assert.equal(result.applied, true);
  assert.match(result.text, /BUILD SUCCESS/);
  assert.match(result.text, /Tests run: 12, Failures: 0, Errors: 0, Skipped: 1/);
  assert.match(result.text, /Total time: {2}12\.345 s/);
  assert.match(result.text, /\[INFO\] --- surefire:3\.2\.5:test/, "plugin context is not classified as noise");
  assert.match(result.text, /1 warning in the original output/);
  assert.doesNotMatch(result.text, /Downloading from/);
});

test("maven failure keeps errors, causal chains and ambiguous frames; only library frames collapse", () => {
  const result = filterOutput({ command: "mvn test", text: mavenFailure, isError: true });
  assert.equal(result.applied, true);
  assert.match(result.text, /BUILD FAILURE/);
  assert.match(result.text, /AssertionFailedError: expected: <1> but was: <2>/);
  assert.match(result.text, /Caused by: java\.lang\.IllegalStateException: boom/);
  assert.match(result.text, /at com\.example\.WidgetTest\.bump\(WidgetTest\.java:42\)/, "application frames survive");
  assert.match(result.text, /at org\.springframework\.core\.Method\.invoke/, "ambiguous frames are preserved");
  assert.match(result.text, /\[2 library frames omitted\]/);
  assert.match(result.text, /\[1 library frame omitted\]/);
});

test("vitest keeps multiline diffs and code frames, collapsing only node_modules frames", () => {
  const result = filterOutput({ command: "npx vitest run", text: vitestFailure, isError: true });
  assert.equal(result.applied, true);
  assert.match(result.text, /× adds numbers/);
  assert.match(result.text, /AssertionError: expected 3 to be 4/);
  assert.match(result.text, /expect\(value\)\.toBe\(4\)/, "the assertion source survives");
  assert.match(result.text, /Test Files {2}1 failed \(1\)/);
  assert.match(result.text, /\[2 library frames omitted\]/);
  assert.doesNotMatch(result.text, /node_modules\/vitest\/dist/);
});

test("jest keeps its failure block and collapses node_modules frames", () => {
  const result = filterOutput({ command: "npx jest", text: jestOutput, isError: true });
  assert.equal(result.applied, true);
  assert.match(result.text, /FAIL src\/b\.test\.js/);
  assert.match(result.text, /● adds numbers/);
  assert.match(result.text, /Expected: 4/);
  assert.match(result.text, /at Object\.<anonymous> \(src\/b\.test\.js:5:20\)/);
  assert.match(result.text, /\[1 library frame omitted\]/);
});

test("small, unrecognised and bypassed output is returned untouched", () => {
  const small = "BUILD SUCCESS";
  assert.deepEqual(filterOutput({ command: "mvn test", text: small, isError: false }), { text: small, applied: false });
  assert.deepEqual(filterOutput({ command: "ls", text: mavenSuccess, isError: false }), { text: mavenSuccess, applied: false });
  for (const env of [{ PI_RC_BUILD_RAW: "1" }, { RAW: "1" }, { DEBUG: "1" }]) {
    assert.deepEqual(filterOutput({ command: "mvn test", text: mavenSuccess, isError: false }, env), { text: mavenSuccess, applied: false });
  }
});

test("a thin result is returned untouched, so an early diagnostic cannot be dropped", () => {
  // An error first, then a wall of download noise: filtering would leave one line, so the original stands.
  const early = ["[ERROR] Failed to execute goal: compilation failure", ...pad(download, 50)].join("\n");
  const result = filterOutput({ command: "mvn test", text: early, isError: true });
  assert.equal(result.applied, false, "thin output is never replaced");
  assert.equal(result.text, early);
  assert.match(result.text, /compilation failure/, "the only diagnostic survives");
});

test("filtering is off unless PI_RC_BUILD_FILTER asks for it", () => {
  const text = [mavenSuccess, ...pad(download, 20)].join("\n");
  const off = filterOutput({ command: "mvn test", text, isError: false }, {});
  assert.equal(off.applied, false);
  assert.equal(off.text, text);
  const on = filterOutput({ command: "mvn test", text, isError: false }, { PI_RC_BUILD_FILTER: "1" });
  assert.equal(on.applied, true);
});

test("Pi's own full-output path is reused instead of writing a second copy", () => {
  const writes: string[] = [];
  const filter = createBuildFilter({ writeLog: (text, callId) => { writes.push(callId); return "/tmp/should-not-be-used.log"; } });
  const base = { toolName: "bash", toolCallId: "call-1", input: { command: "mvn test" }, content: [{ type: "text", text: mavenSuccess }], isError: false };
  const withPath = filter({ ...base, details: { fullOutputPath: "/tmp/pi-bash-abc.log" } }) as { content: { text: string }[] };
  assert.match(withPath.content[0].text, /Full output: \/tmp\/pi-bash-abc\.log/);
  assert.deepEqual(writes, [], "no second log when Pi saved the original");

  const truncated = filter({ ...base, details: { truncation: { truncated: true }, fullOutputError: "disk full" } });
  assert.equal(truncated, undefined, "with no recoverable original, the Pi result is returned untouched");
  assert.deepEqual(writes, [], "and no log is written when Pi could not save it either");

  const plain = filter(base) as { content: { text: string }[] };
  assert.match(plain.content[0].text, /Full output: \/tmp\/should-not-be-used\.log/);
  assert.deepEqual(writes, ["call-1"]);
});

test("a log that cannot be written means no filtering at all", () => {
  const filter = createBuildFilter({ writeLog: () => { throw new Error("disk full"); } });
  const event = { toolName: "bash", toolCallId: "call-2", input: { command: "mvn test" }, content: [{ type: "text", text: mavenSuccess }], isError: false };
  assert.equal(filter(event), undefined);
  assert.equal(filter({ ...event, toolName: "read" }), undefined);
  assert.equal(filter({ ...event, input: { command: "ls" } }), undefined);
});

test("logs are private, unique and readable only by the owner", () => {
  assert.equal(logName("call/../etc"), "pi-build-calletc.log");
  const first = writeLog("original output", "same-call");
  const second = writeLog("second output", "same-call");
  assert.notEqual(first, second, "a repeated call id never overwrites the previous log");
  assert.ok(first.startsWith(tmpdir()));
  assert.equal(readFileSync(first, "utf8"), "original output");
  if (process.platform !== "win32") assert.equal(statSync(first).mode & 0o777, 0o600);
});

test("the extension registers one tool_result handler and leaves other tools alone", () => {
  const handlers = new Map<string, Function>();
  extension({ on: (event: string, handler: Function) => handlers.set(event, handler) } as never);
  const handler = handlers.get("tool_result");
  assert.ok(handler);
  assert.equal(handler!({ toolName: "read", toolCallId: "x", input: {}, content: [], isError: false }), undefined);
});
