import { join } from "node:path";
import { updateSettings } from "./settings.ts";
import { getAgentDir, SettingsManager, type ExtensionAPI, type SessionEntry } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

export const profiles = { precise: 64_000, medium: 128_000, large: 256_000, xlarge: Infinity };
type Profile = keyof typeof profiles;
type Settings = ReturnType<ExtensionAPI["getSettings"]>;
const formatTokens = (tokens: number) => tokens >= 1000 ? `${Number((tokens / 1000).toFixed(1))}k` : `${tokens}`;

export function profileSettings(profile: Profile, maximum: number) {
  const budget = Math.min(profiles[profile], maximum);
  return {
    budget,
    reserveTokens: maximum - Math.floor(budget * 0.9),
    keepRecentTokens: Math.min(20_000, Math.floor(budget * 0.25)),
  };
}

// Only treat an explicit native per-model threshold as a pi-rc profile.
export function contextBudget(settings: Settings, provider: string, model: string, maximum: number) {
  const reserve = settings.compaction?.modelOverrides?.[`${provider}/${model}`]?.reserveTokens;
  for (const profile of Object.keys(profiles) as Profile[]) {
    const values = profileSettings(profile, maximum);
    if (reserve === values.reserveTokens) return values.budget;
  }
  return maximum;
}

export function contextMeter(tokens: number | null | undefined, budget: number, cells = 20) {
  const percent = tokens == null || budget <= 0 ? undefined : Math.max(0, tokens / budget * 100);
  const filled = percent === undefined ? 0 : Math.min(cells, Math.round(percent / 100 * cells));
  const bar = percent === undefined ? "░".repeat(cells) : "█".repeat(filled) + "░".repeat(cells - filled);
  const capacity = formatTokens(budget);
  return `${bar} ${percent === undefined ? "?" : Number(percent.toFixed(1))}% (${capacity})`;
}

export function layout(left: string, right: string, width: number) {
  if (width <= 0) return "";
  if (visibleWidth(right) >= width) return truncateToWidth(right, width);
  const available = width - visibleWidth(right) - 2;
  const clipped = available > 0 ? truncateToWidth(left, available) : "";
  return clipped + " ".repeat(width - visibleWidth(clipped) - visibleWidth(right)) + right;
}

// Same accounting scope as Pi's built-in footer: all session entries,
// including tool/subagent usage and compaction/branch-summary costs.
export function sessionCost(entries: readonly SessionEntry[]) {
  let total = 0;
  for (const entry of entries) {
    if (entry.type === "message") {
      if (entry.message.role === "assistant" || entry.message.role === "toolResult") {
        total += entry.message.usage?.cost.total ?? 0;
      }
    } else if (entry.type === "usage" || entry.type === "compaction" || entry.type === "branch_summary") {
      total += entry.usage?.cost.total ?? 0;
    }
  }
  return total;
}

const singleLine = (text: string) => text.replace(/[\x00-\x1f\x7f-\x9f]/g, " ");

export default function (pi: ExtensionAPI) {
  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    let cachedEntries = -1;
    let cost = 0;
    ctx.ui.setFooter((_tui, theme) => ({
      invalidate() { cachedEntries = -1; },
      render(width) {
        const entries = ctx.sessionManager.getEntries();
        if (entries.length !== cachedEntries) {
          cost = sessionCost(entries);
          cachedEntries = entries.length;
        }
        const usage = ctx.getContextUsage();
        const model = ctx.model;
        const maximum = usage?.contextWindow ?? model?.contextWindow ?? 0;
        const budget = model ? contextBudget(pi.getSettings(), model.provider, model.id, maximum) : maximum;
        const tokens = usage?.tokens;
        const percent = tokens == null || !budget ? 0 : tokens / budget * 100;
        const color = percent > 90 ? "error" : percent > 70 ? "warning" : "dim";
        const name = ctx.sessionManager.getSessionName();
        const location = singleLine(ctx.sessionManager.getCwd());
        const prefix = name ? `${location} • ${singleLine(name)}` : location;
        const thinking = model?.reasoning ? ` • ${pi.getThinkingLevel()}` : "";
        const right = theme.fg("dim", `${singleLine(model?.id ?? "no-model")}${thinking} • ($${cost.toFixed(3)})`);
        // Reserve context figures before spending columns on the bar and location/session labels.
        const available = Math.max(0, width - visibleWidth(right) - 2);
        const cells = Math.max(0, Math.min(20, available - visibleWidth(contextMeter(tokens, budget, 0))));
        const meter = theme.fg(color, contextMeter(tokens, budget, cells));
        const prefixWidth = available - visibleWidth(meter) - 3;
        const left = prefixWidth > 0 ? `${theme.fg("dim", truncateToWidth(prefix, prefixWidth))} • ${meter}` : meter;
        return ["", layout(left, right, width)];
      },
    }));
  });

  pi.registerCommand("context", {
    description: "Choose a context profile (or pass precise, medium, large, xlarge)",
    getArgumentCompletions(prefix) {
      const matches = Object.keys(profiles).filter((name) => name.startsWith(prefix));
      return matches.length ? matches.map((name) => ({ value: name, label: name })) : null;
    },
    async handler(args, ctx) {
      let profile = args.trim() as Profile;
      if (profile && !Object.hasOwn(profiles, profile)) {
        ctx.ui.notify("Unknown profile. Use /context or /context precise|medium|large|xlarge.", "warning");
        return;
      }
      if (!profile && !ctx.hasUI) {
        ctx.ui.notify("Use /context precise|medium|large|xlarge in non-interactive mode.", "info");
        return;
      }
      await ctx.waitForIdle();
      const model = ctx.model;
      if (!model?.contextWindow) {
        ctx.ui.notify("Select a model first.", "warning");
        return;
      }
      const key = `${model.provider}/${model.id}`;
      const manager = SettingsManager.create(ctx.cwd, getAgentDir(), { projectTrusted: ctx.isProjectTrusted() });
      const project = manager.getProjectSettings().compaction;
      if (project?.enabled === false || project?.modelOverrides?.[key]?.reserveTokens !== undefined ||
          project?.modelOverrides?.[key]?.keepRecentTokens !== undefined) {
        ctx.ui.notify("Project compaction settings override this model. Update those settings first.", "warning");
        return;
      }
      if (!profile) {
        const settings = pi.getSettings();
        const current = contextBudget(settings, model.provider, model.id, model.contextWindow);
        const override = settings.compaction?.modelOverrides?.[key];
        const choices = (Object.keys(profiles) as Profile[]).map((name) => {
          const { budget, reserveTokens, keepRecentTokens } = profileSettings(name, model.contextWindow);
          const active = settings.compaction?.enabled !== false && override?.reserveTokens === reserveTokens &&
            override?.keepRecentTokens === keepRecentTokens;
          const qualifier = name === "xlarge" ? " (model maximum)"
            : budget < profiles[name] ? ` (capped from ${formatTokens(profiles[name])})` : "";
          return {
            name,
            active,
            label: `${name} — ${formatTokens(budget)}${qualifier} • compact >${formatTokens(Math.floor(budget * 0.9))}${active ? " • active" : ""}`,
          };
        }).sort((a, b) => Number(b.active) - Number(a.active));
        const selected = await ctx.ui.select(
          `Context profile — ${singleLine(model.id)} • current budget: ${formatTokens(current)}`,
          choices.map((choice) => choice.label),
        );
        const choice = choices.find((choice) => choice.label === selected);
        if (!choice) return; // Escape/cancel leaves settings untouched.
        profile = choice.name;
      }
      const { budget, reserveTokens, keepRecentTokens } = profileSettings(profile, model.contextWindow);
      let changed = false;
      await updateSettings(join(getAgentDir(), "settings.json"), (settings) => {
        const override = settings.compaction?.modelOverrides?.[key];
        if (settings.compaction?.enabled !== false && override?.reserveTokens === reserveTokens &&
            override?.keepRecentTokens === keepRecentTokens) return false;
        changed = true;
        settings.compaction = {
          ...settings.compaction,
          enabled: true,
          modelOverrides: {
            ...settings.compaction?.modelOverrides,
            [key]: { ...settings.compaction?.modelOverrides?.[key], reserveTokens, keepRecentTokens },
          },
        };
      });
      if (!changed) {
        ctx.ui.notify(`Already using ${profile}: ${formatTokens(budget)} context.`, "info");
        return;
      }
      ctx.ui.notify(`${profile}: ${formatTokens(budget)} context; native compaction above ${formatTokens(Math.floor(budget * 0.9))}. Reloading.`, "info");
      await ctx.reload();
      return;
    },
  });
}
