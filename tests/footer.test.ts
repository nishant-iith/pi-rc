import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { setTimeout } from "node:timers/promises";
import lockfile from "proper-lockfile";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { visibleWidth } from "@earendil-works/pi-tui";
import footer, { contextBudget, contextMeter, layout, profileSettings, sessionCost } from "../extensions/footer.ts";

function harness() {
  const events = new Map<string, Function>();
  const commands = new Map<string, any>();
  const pi = {
    on: (name: string, handler: Function) => events.set(name, handler),
    registerCommand: (name: string, command: any) => commands.set(name, command),
    getSettings: () => ({}),
    getThinkingLevel: () => "medium",
  };
  footer(pi as any);
  return { events, commands, pi };
}

test("profile budgets use decimal k and native >90% thresholds", () => {
  for (const [profile, budget] of [["precise", 64_000], ["medium", 128_000], ["large", 256_000], ["xlarge", 500_000]] as const) {
    const settings = profileSettings(profile, 500_000);
    assert.equal(settings.budget, budget);
    assert.equal(500_000 - settings.reserveTokens, Math.floor(budget * 0.9));
  }
  assert.equal(profileSettings("large", 32_000).budget, 32_000);
  assert.equal(profileSettings("precise", 32_000).keepRecentTokens, 8_000);
});

test("only explicit matching per-model thresholds change displayed capacity", () => {
  assert.equal(contextBudget({}, "p", "m", 500_000), 500_000);
  assert.equal(contextBudget({ compaction: { modelOverrides: { "p/m": { reserveTokens: 442_400 } } } }, "p", "m", 500_000), 64_000);
  assert.equal(contextBudget({ compaction: { modelOverrides: { "other/m": { reserveTokens: 442_400 } } } }, "p", "m", 500_000), 500_000);
});

test("meter handles unknown usage, accurate capacity, and overflow", () => {
  assert.equal(contextMeter(6_400, 64_000), "██░░░░░░░░░░░░░░░░░░ 10% (64k)");
  assert.match(contextMeter(null, 64_000), /\?% \(64k\)/);
  assert.equal(contextMeter(128_000, 64_000), `${"█".repeat(20)} 200% (64k)`);
  assert.match(contextMeter(0, 32_768), /0% \(32.8k\)/);
});

test("layout stays one line, fits terminal columns, and pins right side", () => {
  const left = "E:\\ • 会話名 • ██░░░░░░░░░░░░░░░░░░ 10% (64k)";
  const right = "gpt-6.1-sol • medium • ($0.119)";
  for (let width = 0; width <= 180; width++) {
    const line = layout(left, right, width);
    assert.ok(visibleWidth(line) <= width);
    assert.ok(!line.includes("\n"));
    if (width >= visibleWidth(right)) {
      assert.equal(visibleWidth(line), width);
      assert.ok(line.endsWith(right));
    }
  }
  assert.equal(visibleWidth(layout("\x1b[31m紅色\x1b[0m", right, 100)), 100);
});

test("cost includes assistant, tool, standalone usage, and summaries only once", () => {
  const usage = { cost: { total: 0.1 } };
  assert.equal(sessionCost([
    { type: "message", message: { role: "assistant", usage } },
    { type: "message", message: { role: "toolResult", usage } },
    { type: "usage", usage },
    { type: "compaction", usage },
    { type: "branch_summary", usage },
    { type: "message", message: { role: "user" } },
  ] as any), 0.5);
});

test("footer leaves a blank row above its single status line and omits unset name/non-reasoning level", () => {
  const { events } = harness();
  let factory: any;
  let name: string | undefined = "Footer work";
  const model = { id: "gpt-6.1-sol", provider: "openai-codex", contextWindow: 500_000, reasoning: true };
  const ctx = {
    mode: "tui", model,
    sessionManager: { getEntries: () => [], getCwd: () => "E:\\", getSessionName: () => name },
    getContextUsage: () => ({ tokens: 50_000, contextWindow: 500_000 }),
    ui: { setFooter: (value: any) => { factory = value; } },
  };
  events.get("session_start")!({}, ctx);
  const component = factory({}, { fg: (_color: string, value: string) => value });
  const lines = component.render(140);
  assert.equal(lines.length, 2);
  assert.equal(lines[0], "", "Separate editor suggestions from the footer with one blank row");
  const line = lines[1];
  assert.ok(line.startsWith("E:\\ • Footer work • ██"));
  assert.ok(line.endsWith("gpt-6.1-sol • medium • ($0.000)"));
  assert.equal(visibleWidth(line), 140);
  for (const width of [0, 20, 80, 140]) {
    const rendered = component.render(width);
    assert.equal(rendered.length, 2);
    assert.equal(rendered[0], "");
    assert.ok(visibleWidth(rendered[1]) <= width);
  }
  name = undefined;
  model.reasoning = false;
  assert.ok(!component.render(140)[1].includes("medium"));
  assert.ok(component.render(140)[1].startsWith("E:\\ • ██"));
  factory = undefined;
  events.get("session_start")!({}, { ...ctx, mode: "print" });
  assert.equal(factory, undefined);
});

test("footer preserves context figures before long paths and names, shortening the bar when needed", () => {
  const { events, pi } = harness();
  pi.getSettings = () => ({ compaction: { modelOverrides: { "p/gpt-6.1-sol": { reserveTokens: 269_600 } } } });
  let factory: any;
  let tokens: number | null = 46_848;
  const ctx = {
    mode: "tui",
    model: { provider: "p", id: "gpt-6.1-sol", contextWindow: 500_000, reasoning: true },
    sessionManager: {
      getEntries: () => [],
      getCwd: () => "E:\\Projects\\customer-portal\\frontend\\会話",
      getSessionName: () => "Fix account settings and keyboard navigation",
    },
    getContextUsage: () => ({ tokens, contextWindow: 500_000 }),
    ui: { setFooter: (value: any) => { factory = value; } },
  };
  events.get("session_start")!({}, ctx);
  const component = factory({}, { fg: (_color: string, value: string) => value });
  const right = "gpt-6.1-sol • medium • ($0.000)";
  for (const [usage, figures] of [[46_848, "18.3% (256k)"], [null, "?% (256k)"], [512_000, "200% (256k)"]] as const) {
    tokens = usage;
    for (let width = 0; width <= 180; width++) {
      const [gap, line] = component.render(width);
      assert.equal(gap, "");
      assert.ok(visibleWidth(line) <= width);
      if (width >= 60) {
        assert.ok(line.includes(figures), `Context figures missing at ${width} columns: ${line}`);
        assert.ok(line.endsWith(right));
      }
    }
  }
  tokens = 46_848;
  assert.ok(component.render(80)[1].includes("████░░░░░░░░░░░░░░░░ 18.3% (256k)"));
});

test("context command supports BOM settings, direct and picker selection, cancellation, and capped budgets", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pi-rc-test-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = directory;
  try {
    const original = "\uFEFF" + JSON.stringify({ theme: "dark", packages: ["local-package"], compaction: { modelOverrides: { "other/model": { reserveTokens: 123 } } } });
    await writeFile(join(directory, "settings.json"), original);
    const project = join(directory, "project");
    await mkdir(project);
    const { commands, pi } = harness();
    let reloaded = false;
    const ctx = {
      hasUI: true,
      cwd: project,
      isProjectTrusted: () => false,
      model: { provider: "p", id: "m", contextWindow: 500_000 },
      waitForIdle: async () => {},
      reload: async () => { reloaded = true; },
      ui: {
        notify: () => {},
        select: async (_title: string, _options: string[]): Promise<string | undefined> => undefined,
      },
    };
    await commands.get("context").handler("precise", ctx);
    const settings = JSON.parse(await readFile(join(directory, "settings.json"), "utf8"));
    assert.equal(settings.theme, "dark");
    assert.deepEqual(settings.packages, ["local-package"]);
    assert.equal(settings.compaction.modelOverrides["other/model"].reserveTokens, 123);
    assert.equal(settings.compaction.modelOverrides["p/m"].reserveTokens, 442_400);
    assert.equal(settings.compaction.enabled, true);
    assert.equal(await readFile(join(directory, "settings.json.pi-rc.bak"), "utf8"), original);
    assert.ok(reloaded);
    reloaded = false;
    await commands.get("context").handler("invalid", ctx);
    assert.equal(reloaded, false);

    pi.getSettings = () => settings;
    ctx.ui.select = async (title, options) => {
      assert.match(title, /current budget: 64k/);
      assert.deepEqual(options, [
        "precise — 64k • compact >57.6k • active",
        "medium — 128k • compact >115.2k",
        "large — 256k • compact >230.4k",
        "xlarge — 500k (model maximum) • compact >450k",
      ]);
      return options[1];
    };
    await commands.get("context").handler("", ctx);
    assert.ok(reloaded);
    const afterSelection = await readFile(join(directory, "settings.json"), "utf8");
    assert.equal(JSON.parse(afterSelection).compaction.modelOverrides["p/m"].reserveTokens, 384_800);

    reloaded = false;
    const backup = await readFile(join(directory, "settings.json.pi-rc.bak"), "utf8");
    ctx.ui.select = async () => undefined;
    await commands.get("context").handler("", ctx);
    assert.equal(await readFile(join(directory, "settings.json"), "utf8"), afterSelection);
    assert.equal(await readFile(join(directory, "settings.json.pi-rc.bak"), "utf8"), backup);
    assert.equal(reloaded, false);

    ctx.model.contextWindow = 32_000;
    ctx.ui.select = async (_title, options) => {
      assert.equal(options[0], "precise — 32k (capped from 64k) • compact >28.8k");
      assert.equal(options[2], "large — 32k (capped from 256k) • compact >28.8k");
      assert.equal(options[3], "xlarge — 32k (model maximum) • compact >28.8k");
      return undefined;
    };
    await commands.get("context").handler("", ctx);

    ctx.hasUI = false;
    ctx.ui.select = async () => { assert.fail("Non-interactive mode must not open a picker"); };
    await commands.get("context").handler("", ctx);
    assert.equal(await readFile(join(directory, "settings.json"), "utf8"), afterSelection);
  } finally {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});

test("active context choices do not rewrite settings or backups, but disabled or differing settings are repaired", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pi-rc-context-noop-"));
  const path = join(directory, "settings.json");
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = directory;
  try {
    const settings = { theme: "light", compaction: { enabled: true, modelOverrides: {
      "p/m": { reserveTokens: 269_600, keepRecentTokens: 20_000 },
    } } };
    const original = "\uFEFF" + JSON.stringify(settings);
    await writeFile(path, original);
    await writeFile(path + ".pi-rc.bak", "Keep the existing backup");
    const { commands, pi } = harness();
    pi.getSettings = () => settings;
    let reloads = 0;
    const notices: string[] = [];
    const ctx = {
      hasUI: true, cwd: directory, isProjectTrusted: () => false,
      model: { provider: "p", id: "m", contextWindow: 500_000 },
      waitForIdle: async () => {}, reload: async () => { reloads++; },
      ui: {
        notify: (message: string) => notices.push(message),
        select: async (_title: string, choices: string[]) => {
          assert.deepEqual(choices, [
            "large — 256k • compact >230.4k • active",
            "precise — 64k • compact >57.6k",
            "medium — 128k • compact >115.2k",
            "xlarge — 500k (model maximum) • compact >450k",
          ]);
          return choices[0]; // Native Enter accepts the first row without navigation.
        },
      },
    };
    await commands.get("context").handler("large", ctx);
    await commands.get("context").handler("", ctx);
    assert.equal(reloads, 0);
    assert.equal(await readFile(path, "utf8"), original);
    assert.equal(await readFile(path + ".pi-rc.bak", "utf8"), "Keep the existing backup");
    assert.equal(notices.length, 2);
    assert.ok(notices.every((message) => message.includes("Already using large: 256k")));
    assert.equal(lockfile.checkSync(path, { realpath: false }), false);

    // The live prompt can be stale; compare the latest locked settings before skipping a write.
    await writeFile(path, JSON.stringify({ ...settings, compaction: { ...settings.compaction, enabled: false } }));
    await commands.get("context").handler("large", ctx);
    assert.equal(reloads, 1);
    assert.equal(JSON.parse(await readFile(path, "utf8")).compaction.enabled, true);
    await writeFile(path, JSON.stringify({ ...settings, compaction: { ...settings.compaction, modelOverrides: {
      "p/m": { reserveTokens: 269_600, keepRecentTokens: 5_000 },
    } } }));
    await commands.get("context").handler("large", ctx);
    assert.equal(reloads, 2);
    assert.equal(JSON.parse(await readFile(path, "utf8")).compaction.modelOverrides["p/m"].keepRecentTokens, 20_000);

    ctx.model.contextWindow = 32_000;
    await commands.get("context").handler("precise", ctx);
    const capped = await readFile(path, "utf8");
    const cappedBackup = await readFile(path + ".pi-rc.bak", "utf8");
    pi.getSettings = () => JSON.parse(capped);
    ctx.ui.select = async (_title, choices) => {
      assert.equal(choices.filter((choice) => choice.endsWith(" • active")).length, 4, "All capped aliases match the active settings");
      return choices[3];
    };
    await commands.get("context").handler("", ctx);
    assert.equal(reloads, 3, "Choosing an equivalent capped profile must not reload");
    assert.equal(await readFile(path, "utf8"), capped);
    assert.equal(await readFile(path + ".pi-rc.bak", "utf8"), cappedBackup);
  } finally {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});

test("context waits for Pi's settings lock and preserves concurrent updates", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pi-rc-lock-test-"));
  const path = join(directory, "settings.json");
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = directory;
  let release: (() => void) | undefined;
  let pending: Promise<void> | undefined;
  try {
    await writeFile(path, JSON.stringify({ theme: "dark" }));
    release = lockfile.lockSync(path, { realpath: false });
    const { commands } = harness();
    const handler = commands.get("context").handler;
    const ctx = {
      cwd: directory, hasUI: false, isProjectTrusted: () => false,
      model: { provider: "p", id: "m", contextWindow: 500_000 },
      waitForIdle: async () => {}, reload: async () => {}, ui: { notify: () => {} },
    };
    let finished = false;
    pending = handler("precise", ctx).then(() => { finished = true; });
    await setTimeout(30);
    assert.equal(finished, false, "Must not overwrite another session's locked settings");
    const latest = JSON.stringify({ theme: "light", packages: ["new-package"], compaction: { modelOverrides: { "other/model": { reserveTokens: 123 } } } });
    await writeFile(path, latest);
    release();
    release = undefined;
    await pending;
    const settings = JSON.parse(await readFile(path, "utf8"));
    assert.equal(settings.theme, "light");
    assert.deepEqual(settings.packages, ["new-package"]);
    assert.equal(settings.compaction.modelOverrides["other/model"].reserveTokens, 123);
    assert.equal(settings.compaction.modelOverrides["p/m"].reserveTokens, 442_400);
    assert.equal(await readFile(`${path}.pi-rc.bak`, "utf8"), latest);

    await Promise.all([
      handler("medium", { ...ctx, model: { ...ctx.model, id: "second" } }),
      handler("large", { ...ctx, model: { ...ctx.model, id: "third" } }),
    ]);
    const concurrent = JSON.parse(await readFile(path, "utf8"));
    assert.equal(concurrent.compaction.modelOverrides["p/m"].reserveTokens, 442_400);
    assert.equal(concurrent.compaction.modelOverrides["p/second"].reserveTokens, 384_800);
    assert.equal(concurrent.compaction.modelOverrides["p/third"].reserveTokens, 269_600);
    assert.equal(concurrent.theme, "light");
    assert.equal(lockfile.checkSync(path, { realpath: false }), false);
  } finally {
    release?.();
    await pending?.catch(() => {});
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});

test("context preserves settings on failure, cleans up locks and temp files, and creates missing settings", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pi-rc-write-test-"));
  const path = join(directory, "settings.json");
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = directory;
  try {
    const { commands } = harness();
    const handler = commands.get("context").handler;
    const ctx = {
      cwd: directory, hasUI: false, isProjectTrusted: () => false,
      model: { provider: "p", id: "m", contextWindow: 500_000 },
      waitForIdle: async () => {}, reload: async (): Promise<void> => { assert.fail("Failure must not reload"); },
      ui: { notify: () => {} },
    };
    await writeFile(path, "{invalid");
    await assert.rejects(handler("precise", ctx), SyntaxError);
    assert.equal(await readFile(path, "utf8"), "{invalid");
    assert.equal(lockfile.checkSync(path, { realpath: false }), false);

    const original = JSON.stringify({ theme: "dark" });
    await writeFile(path, original);
    await mkdir(`${path}.pi-rc.bak`); // Force backup failure before replacement.
    await assert.rejects(handler("precise", ctx));
    assert.equal(await readFile(path, "utf8"), original);
    assert.equal(lockfile.checkSync(path, { realpath: false }), false);
    assert.ok(!(await readdir(directory)).some((name) => name.endsWith(".tmp")));

    await rm(path);
    await rm(`${path}.pi-rc.bak`, { recursive: true });
    let reloaded = false;
    ctx.reload = async () => { reloaded = true; };
    await handler("precise", ctx);
    assert.equal(JSON.parse(await readFile(path, "utf8")).compaction.modelOverrides["p/m"].reserveTokens, 442_400);
    assert.ok(reloaded);
    assert.equal(lockfile.checkSync(path, { realpath: false }), false);
  } finally {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});
