import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { mock, test } from "node:test";
import { DefaultPackageManager, loadSkillsFromDir } from "@earendil-works/pi-coding-agent";
import extension, { hasSource, registerPackage, skillPackages } from "../extensions/skills.ts";

const root = new URL("../", import.meta.url);
const text = (path: string) => readFileSync(new URL(path, root), "utf8");
const manifest = JSON.parse(text("package.json"));

test("pi-rc bundles only our AMA and local rules, not upstream skill copies or a CLI dependency", () => {
  assert.deepEqual(manifest.pi.skills, ["./skills/ama"]);
  for (const path of manifest.pi.extensions) assert.ok(existsSync(new URL(path, root)), `${path} must exist`);
  assert.ok(manifest.pi.extensions.includes("./extensions/skills.ts"));
  assert.ok(manifest.pi.extensions.includes("./extensions/build_output.ts"));
  assert.ok(manifest.pi.extensions.includes("./extensions/code_nav.ts"));
  assert.ok(manifest.files.includes("rules/"));
  assert.ok(!manifest.files.includes("upstream/"));
  assert.ok(!existsSync(new URL("upstream/", root)));
  assert.ok(!manifest.dependencies["@playwright/cli"]);
  const loaded = loadSkillsFromDir({ dir: fileURLToPath(new URL("skills/", root)), source: "pi-rc" });
  assert.deepEqual(loaded.diagnostics, []);
  assert.deepEqual(loaded.skills.map((skill) => skill.name), ["ama"]);
  for (const name of ["ponytail", "ponytail-review", "playwright-cli"]) assert.ok(text(`rules/${name}.md`).length > 0);
});

test("permanent registration preserves existing pins, filters, BOM settings and unrelated values", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pi-rc-register-"));
  const path = join(directory, "settings.json");
  const pinned = { source: "git:https://github.com/DietrichGebert/ponytail.git@v5.3.3", skills: [] };
  const original = { theme: "light", defaultTools: ["read"], packages: [pinned, "npm:unrelated@1.0.0"], compaction: { enabled: false } };
  try {
    assert.ok(hasSource([pinned], skillPackages[0].source, directory, directory));
    assert.ok(!hasSource(["npm:unrelated@1.0.0"], skillPackages[1].source, directory, directory));
    await writeFile(path, "\uFEFF" + JSON.stringify(original));
    await writeFile(path + ".pi-rc.bak", "Original context-profile backup");
    const unchanged = await readFile(path, "utf8");
    await registerPackage(path, skillPackages[0], directory, directory);
    assert.equal(await readFile(path, "utf8"), unchanged, "an existing pin/filter must not be rewritten");
    await registerPackage(path, skillPackages[1], directory, directory);
    await registerPackage(path, skillPackages[1], directory, directory);
    assert.deepEqual(JSON.parse(await readFile(path, "utf8")), { ...original, packages: [...original.packages, skillPackages[1]] });
    assert.equal(await readFile(path + ".pi-rc-skills.bak", "utf8"), unchanged);
    assert.equal(await readFile(path + ".pi-rc.bak", "utf8"), "Original context-profile backup");
  } finally { await rm(directory, { recursive: true, force: true }); }
});

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), "pi-rc-external-"));
  const previousDir = process.env.PI_CODING_AGENT_DIR;
  const previousOffline = process.env.PI_OFFLINE;
  process.env.PI_CODING_AGENT_DIR = directory;
  delete process.env.PI_OFFLINE;
  const warnings: string[] = [];
  const installs: string[] = [];
  const updates: string[] = [];
  const widgets: { key: string; lines: string[] | undefined }[] = [];
  const paths = [join(directory, "git/github.com/DietrichGebert/ponytail"), join(directory, "npm/node_modules/@playwright/cli"), join(directory, "git/github.com/mattpocock/skills")];
  const originals = new Map<string, string>();
  const install = mock.method(DefaultPackageManager.prototype, "install", async function (source: string) {
    installs.push(source);
    assert.equal((this as any).settingsManager.getNpmCommand().at(-1), "--ignore-scripts");
    const index = skillPackages.findIndex((entry) => entry.source === source);
    assert.notEqual(index, -1, "never install an unrelated source");
    assert.ok(widgets.at(-1)?.lines?.[0].includes(source), "Show which source is being installed before waiting");
    (this as any).emitProgress({ type: "start", action: "clone", source });
    assert.match(widgets.at(-1)?.lines?.[0] ?? "", /clone/i, "Use native package-manager progress");
    const packageRoot = paths[index];
    const skills = index === 0 ? ["skills/ponytail/SKILL.md", "skills/ponytail-review/SKILL.md", "skills/unwanted/SKILL.md"]
      : index === 1 ? ["skills/playwright-cli/SKILL.md"] : ["skills/productivity/grilling/SKILL.md", "skills/engineering/unwanted/SKILL.md"];
    await mkdir(packageRoot, { recursive: true });
    await writeFile(join(packageRoot, "package.json"), JSON.stringify({ name: index === 1 ? "@playwright/cli" : "fixture", version: "0.1.26", pi: { extensions: ["./unwanted.ts"], skills: ["./skills"] } }));
    await writeFile(join(packageRoot, "unwanted.ts"), 'throw new Error("Upstream extensions must not load");');
    for (const relative of skills) {
      const name = relative.split("/").at(-2)!;
      const path = join(packageRoot, relative);
      const body = `---\nname: ${name}\ndescription: Original ${name} test fixture\n---\n\nOriginal instructions for ${name}.\n`;
      await mkdir(join(path, ".."), { recursive: true });
      await writeFile(path, body);
      originals.set(path, body);
    }
    if (index === 1) await writeFile(join(packageRoot, "playwright-cli.js"), "// CLI fixture; never executed\n");
    (this as any).emitProgress({ type: "complete", action: "clone", source });
  });
  const update = mock.method(DefaultPackageManager.prototype, "update", async function (source?: string) {
    assert.ok(source && skillPackages.some((entry) => entry.source === source), "never update all or unrelated packages");
    assert.equal((this as any).settingsManager.getNpmCommand().at(-1), "--ignore-scripts");
    assert.ok(widgets.at(-1)?.lines?.[0].includes(source!), "Show which source is being checked before waiting");
    updates.push(source!);
  });
  const ctx = { cwd: directory, hasUI: true, isProjectTrusted: () => false, ui: {
    notify: (message: string) => warnings.push(message),
    setWidget: (key: string, lines: string[] | undefined) => widgets.push({ key, lines }),
  } };
  const start = async (hasUI = true) => {
    ctx.hasUI = hasUI;
    const handlers = new Map<string, Function>();
    extension({ on: (event: string, handler: Function) => handlers.set(event, handler) } as any);
    const result = await handlers.get("resources_discover")!({ reason: "startup" }, ctx);
    const event = { systemPromptOptions: { sections: { existing: "preserve" } as Record<string, string>, selectedTools: ["read"] } };
    handlers.get("before_agent_start")!(event, ctx);
    assert.equal(event.systemPromptOptions.sections.existing, "preserve");
    assert.deepEqual(event.systemPromptOptions.selectedTools, ["read"]);
    return { ...result, index: event.systemPromptOptions.sections.pi_rc_skill_rules };
  };
  const close = async () => {
    install.mock.restore(); update.mock.restore();
    if (previousDir === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previousDir;
    if (previousOffline === undefined) delete process.env.PI_OFFLINE; else process.env.PI_OFFLINE = previousOffline;
    await rm(directory, { recursive: true, force: true });
  };
  return { directory, paths, originals, installs, updates, warnings, widgets, install, update, start, close };
}

test("startup installs three independent permanent sources and discovers exactly the four default skills", async () => {
  const f = await fixture();
  try {
    await writeFile(join(f.directory, "settings.json"), JSON.stringify({ theme: "light", packages: ["npm:unrelated@1.0.0"], defaultTools: ["read"] }));
    const result = await f.start();
    assert.deepEqual(f.installs, skillPackages.map((entry) => entry.source));
    assert.deepEqual(f.updates, []);
    const saved = JSON.parse(await readFile(join(f.directory, "settings.json"), "utf8"));
    assert.equal(saved.theme, "light"); assert.deepEqual(saved.defaultTools, ["read"]);
    assert.deepEqual(saved.packages, ["npm:unrelated@1.0.0", ...skillPackages]);
    const skills = [...result.skillPaths, fileURLToPath(new URL("skills/ama", root))].flatMap((dir) => {
      const loaded = loadSkillsFromDir({ dir: dir.endsWith("SKILL.md") ? join(dir, "..") : dir, source: "test" });
      assert.deepEqual(loaded.diagnostics, []); return loaded.skills;
    });
    assert.deepEqual(skills.map((skill) => skill.name).sort(), ["ama", "playwright-cli", "ponytail", "ponytail-review"]);
    assert.match(result.index, /before following/i);
    assert.match(result.index, /rules[\\/]ponytail\.md/);
    assert.ok(result.index.includes("playwright-cli.js"));
    assert.ok(result.index.includes("grilling"));
    for (const [path, body] of f.originals) assert.equal(await readFile(path, "utf8"), body);
    assert.deepEqual(f.warnings, []);
    assert.equal(f.widgets.at(-1)?.lines, undefined, "Remove progress when checks finish");
    assert.ok(f.widgets.every((widget) => widget.key === "pi-rc-skills"), "Only manage our own widget");
    assert.ok(!existsSync(join(f.directory, "pi-rc-skills.lock")));
  } finally { await f.close(); }
});

test("later startups update only selected packages and preserve pins, filters, local rules and tools", async () => {
  const f = await fixture();
  try {
    await f.start();
    const path = join(f.directory, "settings.json");
    const saved = JSON.parse(await readFile(path, "utf8"));
    saved.packages[0] = { ...saved.packages[0], source: saved.packages[0].source + "@v5.3.3", skills: [] };
    saved.packages[1].source += "@0.1.26";
    await writeFile(path, JSON.stringify(saved));
    const before = await readFile(path, "utf8");
    const rules = text("rules/ponytail.md");
    const result = await f.start();
    assert.deepEqual(f.updates, skillPackages.map((entry) => entry.source));
    assert.equal(f.installs.length, 3);
    assert.equal(await readFile(path, "utf8"), before);
    assert.equal(result.skillPaths.length, 1, "respect the existing disabled Ponytail skills");
    assert.equal(text("rules/ponytail.md"), rules);
    assert.deepEqual(f.warnings, []);
  } finally { await f.close(); }
});

test("offline startups do not install or update, and existing independent skills remain usable", async () => {
  const f = await fixture();
  try {
    process.env.PI_OFFLINE = "1";
    assert.deepEqual((await f.start()).skillPaths, []);
    assert.deepEqual(f.installs, []); assert.deepEqual(f.updates, []);
    assert.equal(f.warnings.length, 1);
    for (const name of ["ponytail", "ponytail-review", "playwright-cli", "grilling"]) assert.ok(f.warnings[0].includes(name));
    assert.match(f.warnings[0], /offline/i);
    assert.match(f.warnings[0], /\/reload/);
    assert.match(f.warnings[0], /AMA clarification remains available/);
    assert.equal(f.widgets.at(-1)?.lines, undefined);
    f.warnings.length = 0;
    delete process.env.PI_OFFLINE;
    await f.start();
    process.env.PI_OFFLINE = "yes";
    assert.equal((await f.start()).skillPaths.length, 3);
    assert.equal(f.installs.length, 3); assert.deepEqual(f.updates, []);
    assert.deepEqual(f.warnings, [], "Installed offline copies do not need a warning");
  } finally { await f.close(); }
});

test("failed updates warn, retain installed source files, and release the startup lock", async () => {
  const f = await fixture();
  try {
    await f.start();
    f.update.mock.mockImplementation(async () => { throw new Error("Network unavailable"); });
    assert.equal((await f.start()).skillPaths.length, 3);
    assert.equal(f.warnings.length, 1);
    for (const entry of skillPackages) assert.ok(f.warnings[0].includes(entry.source));
    assert.match(f.warnings[0], /Network unavailable/);
    assert.match(f.warnings[0], /Using installed copies/);
    assert.equal(f.warnings[0].match(/\/reload/g)?.length, 1, "Give one recovery action");
    assert.equal(f.widgets.at(-1)?.lines, undefined, "Clear progress even when updates fail");
    for (const [path, body] of f.originals) assert.equal(await readFile(path, "utf8"), body);
    assert.ok(!existsSync(join(f.directory, "pi-rc-skills.lock")));
  } finally { await f.close(); }
});

test("failed first-time installs do not register unusable packages or change existing settings", async () => {
  const f = await fixture();
  try {
    const path = join(f.directory, "settings.json");
    const original = JSON.stringify({ theme: "light", packages: ["npm:unrelated@1.0.0"] });
    await writeFile(path, original);
    f.install.mock.mockImplementation(async () => { throw new Error("Registry unavailable"); });
    assert.deepEqual((await f.start()).skillPaths, []);
    assert.equal(await readFile(path, "utf8"), original);
    assert.equal(f.warnings.length, 1);
    for (const entry of skillPackages) assert.ok(f.warnings[0].includes(entry.source));
    assert.match(f.warnings[0], /Registry unavailable/);
    assert.equal(f.warnings[0].match(/\/reload/g)?.length, 1);
    assert.match(f.warnings.at(-1)!, /Unavailable/);
    assert.match(f.warnings.at(-1)!, /\/reload/);
    assert.equal(f.widgets.at(-1)?.lines, undefined);
    assert.ok(!existsSync(join(f.directory, "pi-rc-skills.lock")));
  } finally { await f.close(); }
});

test("missing upstream skill files are reported by name with a recovery action", async () => {
  const f = await fixture();
  try {
    await f.start();
    process.env.PI_OFFLINE = "1";
    await rm(join(f.paths[1], "skills/playwright-cli/SKILL.md"));
    assert.equal((await f.start()).skillPaths.length, 2);
    assert.equal(f.warnings.length, 1);
    assert.match(f.warnings[0], /Unavailable: playwright-cli/);
    assert.ok(!f.warnings[0].includes("Unavailable: ponytail"));
    assert.equal(f.widgets.at(-1)?.lines, undefined);
  } finally { await f.close(); }
});

test("missing CLI and update errors share one warning without unsafe fallback commands", async () => {
  const f = await fixture();
  try {
    await f.start();
    await rm(join(f.paths[1], "playwright-cli.js"));
    f.update.mock.mockImplementation(async () => { throw new Error("Network unavailable"); });
    assert.equal((await f.start()).skillPaths.length, 3);
    assert.equal(f.warnings.length, 1);
    assert.match(f.warnings[0], /playwright-cli executable/);
    assert.match(f.warnings[0], /Network unavailable/);
    assert.match(f.warnings[0], /no global or npx fallback/);
    assert.equal(f.warnings[0].match(/\/reload/g)?.length, 1);
    assert.equal(f.widgets.at(-1)?.lines, undefined);
  } finally { await f.close(); }
});

test("resource-discovery failures retain their cause in the combined recovery warning", async () => {
  const f = await fixture();
  const resolution = mock.method(DefaultPackageManager.prototype, "resolve", async () => { throw new Error("Resource metadata unavailable"); });
  try {
    assert.deepEqual((await f.start()).skillPaths, []);
    assert.equal(f.warnings.length, 1);
    assert.match(f.warnings[0], /Resource metadata unavailable/);
    assert.match(f.warnings[0], /Unavailable/);
    assert.equal(f.widgets.at(-1)?.lines, undefined);
  } finally { resolution.mock.restore(); await f.close(); }
});

test("non-interactive startup sends one combined warning to stderr and never draws widgets", async () => {
  const f = await fixture();
  const output = mock.method(console, "error", () => {});
  try {
    f.install.mock.mockImplementation(async () => { throw new Error("Network unavailable"); });
    assert.deepEqual((await f.start(false)).skillPaths, []);
    assert.equal(output.mock.callCount(), 1);
    assert.match(output.mock.calls[0].arguments[0], /Network unavailable/);
    assert.match(output.mock.calls[0].arguments[0], /Unavailable/);
    assert.deepEqual(f.widgets, []);
    assert.deepEqual(f.warnings, []);
  } finally { output.mock.restore(); await f.close(); }
});

test("AMA includes requested grilling; our focused safety and testing additions stay in local rule files", () => {
  const ama = text("skills/ama/SKILL.md");
  assert.match(ama, /## Deeper grilling, only when requested/);
  assert.match(ama, /not a separate skill/);
  assert.match(ama, /pi_rc_question/);
  assert.match(ama, /requests stay read-only/);
  assert.match(ama, /Custom text has equal standing/);
  assert.match(ama, /A cancelled question is not agreement/);
  assert.ok(!ama.includes("/skill:grill-me"));
  assert.ok(!existsSync(new URL("skills/grill-me/", root)));
  assert.match(text("rules/ponytail.md"), /observe a regression test fail on that symptom/);
  assert.match(text("rules/ponytail.md"), /do not present a check as passing when it ran before the last edit/);
  assert.match(text("rules/ponytail-review.md"), /missing or partial requirements and unrequested additions/);
  assert.match(text("rules/playwright-cli.md"), /Browser binaries are not downloaded/);
});
