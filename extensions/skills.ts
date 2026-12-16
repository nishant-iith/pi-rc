import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import lockfile from "proper-lockfile";
import { DefaultPackageManager, getAgentDir, SettingsManager, type ExtensionAPI, type PackageSource } from "@earendil-works/pi-coding-agent";
import { updateSettings } from "./settings.ts";

// Reviewed pins: upstream release tags resolved to immutable commits, plus an exact npm version.
// A normal startup installs these and never moves them; updating is deliberate (PI_RC_UPDATE=1 or
// /pi-rc update). Change a pin here to upgrade it, after reviewing the upstream diff.
export const skillPackages = [
  { source: "git:github.com/DietrichGebert/ponytail@4b36f09c2754e7663f93afe1ee8b79b684e59356", extensions: [], skills: ["skills/ponytail/SKILL.md", "skills/ponytail-review/SKILL.md"], prompts: [], themes: [] },
  { source: "npm:@playwright/cli@0.1.26", extensions: [], skills: ["skills/playwright-cli/SKILL.md"], prompts: [], themes: [] },
  { source: "git:github.com/mattpocock/skills@d1478fcb140db0b93c0c8df17bcfd311844749d0", extensions: [], skills: [], prompts: [], themes: [] },
] satisfies PackageSource[];

// A source's trailing ref or version, or undefined when it still tracks a moving branch or release.
export function sourcePin(source: string) {
  const at = source.lastIndexOf("@");
  return at > source.lastIndexOf("/") ? source.slice(at + 1) : undefined;
}

export const updatesRequested = () => /^(1|true|yes)$/i.test(process.env.PI_RC_UPDATE ?? "");
const offlineRequested = () => /^(1|true|yes)$/i.test(process.env.PI_OFFLINE ?? "");
const shortPin = (source: string) => sourcePin(source)?.slice(0, 7) ?? "unpinned";
// Pi reports update results by identity, without the ref or version we pinned.
const identity = (source: string) => {
  const pin = sourcePin(source);
  return pin ? source.slice(0, source.lastIndexOf("@")) : source;
};

// Use Pi's identity matching (including alternate Git URLs and pinned refs), not another URL parser.
export function hasSource(packages: PackageSource[], source: string, cwd: string, agentDir: string) {
  const settings = SettingsManager.inMemory({ packages });
  const manager = new DefaultPackageManager({ cwd, agentDir, settingsManager: settings, commandOutput: "capture" });
  manager.addSourceToSettings(source);
  return (settings.getGlobalSettings().packages?.length ?? 0) === packages.length;
}

export async function registerPackage(path: string, entry: typeof skillPackages[number], cwd: string, agentDir: string) {
  await updateSettings(path, (settings) => {
    const packages = settings.packages ?? [];
    if (hasSource(packages, entry.source, cwd, agentDir)) return false;
    settings.packages = [...packages, entry];
  }, ".pi-rc-skills.bak");
}

function packageManager(ctx: { cwd: string; isProjectTrusted: () => boolean }, agentDir: string) {
  const settings = SettingsManager.create(ctx.cwd, agentDir, { projectTrusted: ctx.isProjectTrusted() });
  // Only this manager's installs skip lifecycle scripts; do not change the user's saved command or environment.
  const npmCommand = [...(settings.getNpmCommand() ?? ["npm"]), "--ignore-scripts"];
  const manager = new DefaultPackageManager({ cwd: ctx.cwd, agentDir, settingsManager: settings, commandOutput: "capture" });
  return { settings, manager, npmCommand };
}

// One update pass over our own sources only, reporting what actually happened to each one.
export async function updatePackages(ctx: { cwd: string; isProjectTrusted: () => boolean }, agentDir: string) {
  const { settings, manager, npmCommand } = packageManager(ctx, agentDir);
  const changed: string[] = [];
  const failures: string[] = [];
  const offline = offlineRequested();
  manager.setProgressCallback((event) => {
    if (event.type === "result" && event.message) changed.push(event.message);
  });
  const lockPath = join(agentDir, "pi-rc-skills");
  mkdirSync(lockPath, { recursive: true });
  let release: (() => Promise<void>) | undefined;
  const failed = new Set<string>();
  // Whether the pass ran at all. If the lock or the settings reload fails, no source was checked, and the
  // report has to say that instead of implying each source was examined and found unchanged.
  let checked = false;
  if (!offline) {
    try {
      release = await lockfile.lock(lockPath, { retries: { retries: 20, factor: 1, minTimeout: 100, maxTimeout: 100 } });
      await settings.reload();
      checked = true;
      for (const entry of skillPackages) {
        settings.applyOverrides({ npmCommand }); // reload() intentionally drops transient overrides.
        try { await manager.update(entry.source); }
        catch (error) { failed.add(entry.source); failures.push(`${entry.source}: ${error instanceof Error ? error.message : String(error)}`); }
      }
    } catch (error) {
      failures.push(`Update skipped: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      manager.setProgressCallback(undefined);
      if (release) await release();
    }
  }
  const configured = manager.listConfiguredPackages();
  // Both scopes can hold an entry for the same source; report every configured target and its scope.
  const configuredFor = (source: string) => configured
    .filter((entry) => hasSource([entry.source], source, ctx.cwd, agentDir))
    .map((entry) => `${entry.source} [${entry.scope}]`);
  const lines = skillPackages.map((entry) => {
    const found = configuredFor(entry.source);
    if (!found.length) return `not configured: ${entry.source} (pi-rc installs it on the next start)`;
    const configuredLine = found.join(", ");
    if (offline) return `offline, not checked: ${configuredLine} (pi-rc requests ${shortPin(entry.source)})`;
    if (!checked) return `not checked, the update pass did not run: ${configuredLine}`;
    if (failed.has(entry.source)) return `update failed for ${configuredLine}: an earlier target may already have moved, so check the installed copy`;
    const reported = changed.filter((line) => line.includes(identity(entry.source)));
    if (reported.length) return reported.join("; ");
    // A configured ref, or the absence of a progress event, is not evidence of what is installed: native
    // Pi update skips exact npm versions and may not report per-target work.
    return `no update reported: ${configuredLine} (pi-rc requests ${shortPin(entry.source)}; the installed copy was not verified)`;
  });
  return { lines, failures };
}

export default function (pi: ExtensionAPI) {
  let references = "";
  pi.on("resources_discover", async (_event, ctx) => {
    const agentDir = getAgentDir();
    const { settings, manager, npmCommand } = packageManager(ctx, agentDir);
    const warn = (message: string) => ctx.hasUI ? ctx.ui.notify(message, "warning") : console.error(`[pi-rc] ${message}`);
    const failures: string[] = [];
    const offline = offlineRequested();
    const update = updatesRequested();
    const progress = (message?: string) => {
      if (ctx.hasUI) ctx.ui.setWidget("pi-rc-skills", message ? [`Skills: ${message}`] : undefined);
    };
    const lockPath = join(agentDir, "pi-rc-skills");
    mkdirSync(lockPath, { recursive: true });
    let release: (() => Promise<void>) | undefined;
    try {
      progress(offline ? "Using installed copies (offline)…" : update ? "Updating pinned sources…" : "Resolving installed copies…");
      // Serialize our startup writers; never hold Pi's settings lock across network work.
      release = await lockfile.lock(lockPath, { retries: { retries: 20, factor: 1, minTimeout: 100, maxTimeout: 100 } });
      await settings.reload();
      // Existing configurations are never rewritten. A source registered by an earlier release keeps
      // whatever it was registered as; moving it to a reviewed pin is a documented, manual step.
      for (const entry of skillPackages) {
        progress(`${offline ? "Using installed" : update ? "Updating" : "Resolving"} ${entry.source}`);
        manager.setProgressCallback(({ action }) => progress(`${action}: ${entry.source}`));
        settings.applyOverrides({ npmCommand }); // reload() intentionally drops transient overrides.
        const configured = [...(settings.getGlobalSettings().packages ?? []), ...(settings.getProjectSettings().packages ?? [])];
        try {
          if (hasSource(configured, entry.source, ctx.cwd, agentDir)) {
            // Installed copies resolve as they are; only an explicit request moves a pinned source.
            if (update && !offline) await manager.update(entry.source);
          } else if (!offline) {
            await manager.install(entry.source);
            await registerPackage(join(agentDir, "settings.json"), entry, ctx.cwd, agentDir);
            await settings.reload();
          }
        } catch (error) {
          failures.push(`${entry.source}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    } catch (error) {
      failures.push(`Skill updates skipped: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      manager.setProgressCallback(undefined);
      progress();
      if (release) await release();
    }

    await settings.reload();
    const selected = (packages: PackageSource[]) => packages.filter((entry) => skillPackages.some((wanted) =>
      hasSource([entry], wanted.source, ctx.cwd, agentDir)));
    const isolated = SettingsManager.inMemory({
      packages: selected(settings.getGlobalSettings().packages ?? []),
      npmCommand,
    }, { projectTrusted: ctx.isProjectTrusted() });
    if (ctx.isProjectTrusted()) isolated.setProjectPackages(selected(settings.getProjectSettings().packages ?? []));
    // Resolve only our selected sources, honoring their existing filters and pins. Never retry other packages.
    const paths = await new DefaultPackageManager({ cwd: ctx.cwd, agentDir, settingsManager: isolated, commandOutput: "capture" })
      .resolve(async () => "skip").catch((error) => {
        failures.push(`Could not discover upstream skills: ${error instanceof Error ? error.message : String(error)}`);
        return { skills: [] };
      });
    const find = (path: string) => paths.skills.find((resource) => resource.metadata.origin === "package" &&
      resource.metadata.packageRoot && resolve(resource.path) === resolve(resource.metadata.packageRoot, path));
    const lines = [
      "Before following one of the skills below, including an explicit /skill: command, read its local integration rules. Those scoped rules take precedence over upstream where they differ. This index does not activate a skill or require reading rules for unrelated tasks.",
    ];
    const skillPaths: string[] = [];
    const missing: string[] = [];
    for (const [name, path] of [
      ["ponytail", "skills/ponytail/SKILL.md"],
      ["ponytail-review", "skills/ponytail-review/SKILL.md"],
      ["playwright-cli", "skills/playwright-cli/SKILL.md"],
    ]) {
      const resource = find(path);
      if (resource?.enabled === false) continue;
      if (!resource || !existsSync(resource.path)) {
        missing.push(name);
        continue;
      }
      skillPaths.push(resource.path);
      lines.push(`- ${name}: read ${JSON.stringify(fileURLToPath(new URL(`../rules/${name}.md`, import.meta.url)).replaceAll("\\", "/"))}.`);
      if (name === "playwright-cli") {
        const cli = join(resource.metadata.packageRoot!, "playwright-cli.js").replaceAll("\\", "/");
        if (existsSync(cli)) lines.push(`  Package-local CLI command for bash: node '${cli.replaceAll("'", "'\\''")}'. Keep the user's working directory.`);
        else missing.push("playwright-cli executable (no global or npx fallback)");
      }
    }
    const grilling = find("skills/productivity/grilling/SKILL.md");
    if (grilling && existsSync(grilling.path)) lines.push(`- AMA's optional deeper-grilling reference: ${JSON.stringify(grilling.path.replaceAll("\\", "/"))}. It is not a separate enabled skill.`);
    else missing.push("AMA grilling reference");
    if (failures.length || missing.length) {
      const availability = missing.length
        ? `Unavailable: ${missing.join(", ")}. AMA clarification remains available.`
        : "Using installed copies; enabled skills and references remain available.";
      const recovery = offline ? "Offline: unset PI_OFFLINE, then /reload when online."
        : "Retry /reload once package access is restored.";
      warn([...failures, availability, recovery].join("\n"));
    }
    references = lines.join("\n");
    return { skillPaths };
  });

  pi.registerCommand("pi-rc", {
    description: "Update the pinned upstream skill packages (or pass update)",
    getArgumentCompletions(prefix: string) {
      const matches = ["update"].filter((name) => name.startsWith(prefix.trim()));
      return matches.length ? matches.map((value) => ({ value, label: value })) : null;
    },
    async handler(args, ctx) {
      if (args.trim().split(/\s+/)[0] !== "update") {
        ctx.ui.notify("Use /pi-rc update to check the pinned upstream skill packages.", "info");
        return;
      }
      if (offlineRequested()) {
        ctx.ui.notify("Offline: unset PI_OFFLINE, then /pi-rc update.", "warning");
        return;
      }
      await ctx.waitForIdle();
      const { lines, failures } = await updatePackages(ctx, getAgentDir());
      ctx.ui.notify([...lines, ...failures].join("\n"), failures.length ? "warning" : "info");
      if (!failures.length) await ctx.reload();
      return;
    },
  });

  // A small reference index, not eagerly injected rule bodies or a replacement system prompt.
  pi.on("before_agent_start", (event) => {
    if (references) event.systemPromptOptions.sections.pi_rc_skill_rules = references;
  });
}
