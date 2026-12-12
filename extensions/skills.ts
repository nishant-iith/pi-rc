import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import lockfile from "proper-lockfile";
import { DefaultPackageManager, getAgentDir, SettingsManager, type ExtensionAPI, type PackageSource } from "@earendil-works/pi-coding-agent";
import { updateSettings } from "./settings.ts";

export const skillPackages = [
  { source: "git:github.com/DietrichGebert/ponytail", extensions: [], skills: ["skills/ponytail/SKILL.md", "skills/ponytail-review/SKILL.md"], prompts: [], themes: [] },
  { source: "npm:@playwright/cli", extensions: [], skills: ["skills/playwright-cli/SKILL.md"], prompts: [], themes: [] },
  { source: "git:github.com/mattpocock/skills", extensions: [], skills: [], prompts: [], themes: [] },
] satisfies PackageSource[];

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

export default function (pi: ExtensionAPI) {
  let references = "";
  pi.on("resources_discover", async (_event, ctx) => {
    const agentDir = getAgentDir();
    const settings = SettingsManager.create(ctx.cwd, agentDir, { projectTrusted: ctx.isProjectTrusted() });
    // Only this manager's installs skip lifecycle scripts; do not change the user's saved command or environment.
    const npmCommand = [...(settings.getNpmCommand() ?? ["npm"]), "--ignore-scripts"];
    const manager = new DefaultPackageManager({ cwd: ctx.cwd, agentDir, settingsManager: settings, commandOutput: "capture" });
    const warn = (message: string) => ctx.hasUI ? ctx.ui.notify(message, "warning") : console.error(`[pi-rc] ${message}`);
    const offline = /^(1|true|yes)$/i.test(process.env.PI_OFFLINE ?? "");
    const lockPath = join(agentDir, "pi-rc-skills");
    mkdirSync(lockPath, { recursive: true });
    let release: (() => Promise<void>) | undefined;
    try {
      // Serialize our startup writers; never hold Pi's settings lock across network work.
      release = await lockfile.lock(lockPath, { retries: { retries: 20, factor: 1, minTimeout: 100, maxTimeout: 100 } });
      await settings.reload();
      for (const entry of skillPackages) {
        settings.applyOverrides({ npmCommand }); // reload() intentionally drops transient overrides.
        const configured = [...(settings.getGlobalSettings().packages ?? []), ...(settings.getProjectSettings().packages ?? [])];
        try {
          if (hasSource(configured, entry.source, ctx.cwd, agentDir)) {
            if (!offline) await manager.update(entry.source);
          } else if (!offline) {
            await manager.install(entry.source);
            await registerPackage(join(agentDir, "settings.json"), entry, ctx.cwd, agentDir);
            await settings.reload();
          }
        } catch (error) {
          warn(`Could not install/update ${entry.source}; using installed files if available. ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    } catch (error) {
      warn(`Skill updates skipped; using installed files if available. ${error instanceof Error ? error.message : String(error)}`);
    } finally {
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
      .resolve(async () => "skip");
    const find = (path: string) => paths.skills.find((resource) => resource.metadata.origin === "package" &&
      resource.metadata.packageRoot && resolve(resource.path) === resolve(resource.metadata.packageRoot, path));
    const lines = [
      "Before following one of the skills below, including an explicit /skill: command, read its local integration rules. Those scoped rules take precedence over upstream where they differ. This index does not activate a skill or require reading rules for unrelated tasks.",
    ];
    const skillPaths: string[] = [];
    for (const [name, path] of [
      ["ponytail", "skills/ponytail/SKILL.md"],
      ["ponytail-review", "skills/ponytail-review/SKILL.md"],
      ["playwright-cli", "skills/playwright-cli/SKILL.md"],
    ]) {
      const resource = find(path);
      if (!resource?.enabled || !existsSync(resource.path)) continue;
      skillPaths.push(resource.path);
      lines.push(`- ${name}: read ${JSON.stringify(fileURLToPath(new URL(`../rules/${name}.md`, import.meta.url)).replaceAll("\\", "/"))}.`);
      if (name === "playwright-cli") {
        const cli = join(resource.metadata.packageRoot!, "playwright-cli.js").replaceAll("\\", "/");
        if (existsSync(cli)) lines.push(`  Package-local CLI command for bash: node '${cli.replaceAll("'", "'\\''")}'. Keep the user's working directory.`);
        else warn("The installed Playwright CLI entry point is missing. Do not use a global or npx fallback.");
      }
    }
    const grilling = find("skills/productivity/grilling/SKILL.md");
    if (grilling && existsSync(grilling.path)) lines.push(`- AMA's optional deeper-grilling reference: ${JSON.stringify(grilling.path.replaceAll("\\", "/"))}. It is not a separate enabled skill.`);
    references = lines.join("\n");
    return { skillPaths };
  });

  // A small reference index, not eagerly injected rule bodies or a replacement system prompt.
  pi.on("before_agent_start", (event) => {
    if (references) event.systemPromptOptions.sections.pi_rc_skill_rules = references;
  });
}
