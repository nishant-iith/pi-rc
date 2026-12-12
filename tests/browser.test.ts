import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { test } from "node:test";

const exec = promisify(execFile);
const cli = process.env.PI_RC_BROWSER_CLI ?? "";
const env = { ...process.env, NO_UPDATE_NOTIFIER: "1" };

test("independently installed browser CLI runs without a global binary", {
  skip: !cli ? "Set PI_RC_BROWSER_CLI to the installed playwright-cli.js path" : false,
}, async () => {
  const { stdout } = await exec(process.execPath, [cli, "--version"], { env, timeout: 30_000 });
  const manifest = JSON.parse(await readFile(join(dirname(cli), "package.json"), "utf8"));
  assert.equal(stdout.trim(), manifest.version);
});

test("browser opens a local fixture, clicks, screenshots, and closes its own session", {
  skip: process.env.PI_RC_BROWSER_SMOKE !== "1" || !cli ? "Set PI_RC_BROWSER_CLI and PI_RC_BROWSER_SMOKE=1 with Chrome installed" : false,
  timeout: 120_000,
}, async () => {
  const directory = await mkdtemp(join(tmpdir(), "pi-rc-browser-"));
  const session = `pi-rc-test-${process.pid}-${Date.now()}`;
  const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end('<!doctype html><title>Pi browser check</title><button onclick="document.querySelector(\'p\').textContent=\'Browser verified\'">Verify</button><p>Ready</p>');
  });
  const run = (...args: string[]) => exec(process.execPath, [cli, `-s=${session}`, ...args], {
    cwd: directory, env, timeout: 30_000,
  });
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await run("open", `http://127.0.0.1:${address.port}`, "--browser=chrome");
    await run("click", "getByRole('button', { name: 'Verify' })");
    const { stdout } = await run("eval", "document.querySelector('p').textContent", "--format=string");
    assert.match(stdout, /Browser verified/);
    const screenshot = join(directory, "verified.png");
    await run("screenshot", `--filename=${screenshot}`);
    assert.ok((await stat(screenshot)).size > 0);
  } finally {
    try { await run("close"); }
    finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(directory, { recursive: true, force: true });
    }
  }
});
