import type { ExtensionAPI, ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { Editor, type Keybinding, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { Type } from "typebox";

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "pi_rc_question",
    label: "Question",
    description: "Ask one user decision using Pi's question-example layout in TUI, or native dialogs in RPC. Supply 2–4 compact choices, recommended first. Recommendation marks and Type your own are automatic. Cancellation is not consent. Answers enter session history; never request secrets.",
    promptSnippet: "Ask a clarifying question with choices, a recommendation, and a custom answer",
    parameters: Type.Object({
      question: Type.String({ minLength: 1, pattern: "\\S", description: "One concise question" }),
      options: Type.Array(Type.Object({
        label: Type.String({ minLength: 1, pattern: "\\S", description: "Short action label, ideally 2–5 words. No numbering or recommendation marker." }),
        description: Type.String({ minLength: 1, pattern: "\\S", description: "One short reason or trade-off, ideally under 10 words. Do not repeat Recommended or put an entire plan here; give essential context before asking." }),
      }), { minItems: 2, maxItems: 4, description: "Usually 3–4 meaningful choices; 2 for genuinely binary decisions. Recommended choice first. Do not include Type your own." }),
    }),
    executionMode: "sequential",
    exposure: "model-only",

    async execute(_id, params, signal, _onUpdate, ctx) {
      const question = params.question.trim();
      const options = params.options.map((option) => ({ label: option.label.trim(), description: option.description.trim() }));
      if (new Set(options.map((option) => option.label.toLowerCase())).size !== options.length) {
        throw new Error("Question choices must have distinct labels.");
      }
      const choices = options.map((option, index) => `${option.label}${index === 0 ? " (Recommended)" : ""} — ${option.description}`);
      choices.push("Type your own…");
      const reply = (status: "answered" | "cancelled" | "unavailable", answer: string | null = null, custom = false) => ({
        content: [{ type: "text" as const, text: status === "answered"
          ? `User ${custom ? "wrote" : "selected"}: ${answer}`
          : status === "cancelled"
            ? "Question cancelled. No answer or approval was given. Do not assume the recommendation; leave this decision unresolved."
            : `Interactive question UI is unavailable. Ask this question in chat and wait for an answer; do not retry the tool or assume a choice.\n${question}\n${choices.join("\n")}` }],
        details: { status, question, options, answer, custom },
      });
      if (signal?.aborted) return reply("cancelled");
      if (!ctx.hasUI) return reply("unavailable");
      if (ctx.mode === "tui") {
        const result = await questionDialog(ctx.ui, question, options, signal);
        return signal?.aborted || !result ? reply("cancelled") : reply("answered", result.answer, result.custom);
      }

      while (!signal?.aborted) {
        const selected = await ctx.ui.select(question, choices, { signal });
        if (signal?.aborted || selected === undefined) return reply("cancelled");
        const index = choices.indexOf(selected);
        if (index === options.length) {
          const answer = await ctx.ui.input(question, "Your answer", { signal });
          if (signal?.aborted) return reply("cancelled");
          if (answer?.trim()) return reply("answered", answer.trim(), true);
          continue; // Escape or empty input returns to choices, never accepts a default.
        }
        return index >= 0 ? reply("answered", options[index].label) : reply("cancelled");
      }
      return reply("cancelled");
    },
  });
}

// Layout adapted from Pi 1.9.1's examples/extensions/question.ts; see licenses/pi-MIT.txt.
async function questionDialog(ui: ExtensionUIContext, question: string,
  options: { label: string; description: string }[], signal?: AbortSignal) {
  let cancel = () => {};
  try {
    return await ui.custom<{ answer: string; custom: boolean } | undefined>((tui, theme, keys, done) => {
      const choices = [...options, { label: "Type your own…", description: "" }];
      let selected = 0, editing = false, focused = false, closed = false;
      const editor = new Editor(tui, {
        borderColor: (text) => theme.fg("accent", text),
        selectList: {
          selectedPrefix: (text) => theme.fg("accent", text),
          selectedText: (text) => theme.fg("accent", text),
          description: (text) => theme.fg("muted", text),
          scrollInfo: (text) => theme.fg("dim", text),
          noMatch: (text) => theme.fg("warning", text),
        },
      });
      const finish = (answer?: string, custom = false) => {
        if (closed) return;
        closed = true;
        editor.focused = false;
        done(answer === undefined ? undefined : { answer, custom });
      };
      const back = () => {
        editing = false;
        editor.focused = false;
        editor.setText("");
      };
      editor.onSubmit = (value) => {
        const answer = value.trim();
        if (answer) finish(answer, true);
        else back();
      };
      cancel = () => finish();
      signal?.addEventListener("abort", cancel, { once: true });
      if (signal?.aborted) cancel();
      const keyNames: Record<string, string> = { up: "↑", down: "↓", enter: "Enter", escape: "Esc" };
      const key = (action: Keybinding) => {
        const name = keys.getKeys(action)[0] ?? "unbound";
        return keyNames[name] ?? name;
      };
      return {
        get focused() { return focused; },
        set focused(value: boolean) { focused = value; editor.focused = value && editing; },
        handleInput(data: string) {
          if (closed) return;
          if (editing) {
            if (keys.matches(data, "tui.select.cancel")) back();
            else editor.handleInput(data);
          } else if (keys.matches(data, "tui.select.up")) selected = Math.max(0, selected - 1);
          else if (keys.matches(data, "tui.select.down")) selected = Math.min(choices.length - 1, selected + 1);
          else if (keys.matches(data, "tui.select.cancel")) finish();
          else if (keys.matches(data, "tui.select.confirm")) {
            if (selected < options.length) finish(options[selected].label);
            else { editing = true; editor.focused = focused; }
          }
          if (!closed) tui.requestRender();
        },
        render(width: number) {
          const columns = Math.max(1, width);
          const lines = [theme.fg("accent", "─".repeat(columns))];
          const add = (prefix: string, text: string) => {
            const indent = visibleWidth(prefix);
            if (indent >= columns) { lines.push(...wrapTextWithAnsi(prefix + text, columns)); return; }
            for (const [index, line] of wrapTextWithAnsi(text, columns - indent).entries()) {
              lines.push((index === 0 ? prefix : " ".repeat(indent)) + line);
            }
          };
          add(" ", theme.fg("text", question));
          lines.push("");
          for (const [index, choice] of choices.entries()) {
            const label = `${index + 1}. ${choice.label}${index === 0 ? " (Recommended)" : ""}${index === options.length && editing ? " ✎" : ""}`;
            add(index === selected ? theme.fg("accent", "> ") : "  ", theme.fg(index === selected ? "accent" : "text", label));
            if (choice.description) add("     ", theme.fg("muted", choice.description));
          }
          if (editing) {
            lines.push("");
            add(" ", theme.fg("muted", "Your answer:"));
            // Pi 1.9.1's editor needs two text columns plus its cursor column for wide glyphs.
            for (const line of editor.render(Math.max(3, columns - 2))) add(" ", line);
          }
          lines.push("");
          const navigation = `${key("tui.select.up")}/${key("tui.select.down")}`.replace("↑/↓", "↑↓");
          add(" ", theme.fg("dim", editing
            ? `${key("tui.input.submit")} to submit • ${key("tui.select.cancel")} to go back`
            : `${navigation} navigate • ${key("tui.select.confirm")} to select • ${key("tui.select.cancel")} to cancel`));
          lines.push(theme.fg("accent", "─".repeat(columns)));
          // A wide glyph can exceed the remaining column in extremely narrow frames.
          return lines.map((line) => truncateToWidth(line, columns));
        },
        invalidate() { editor.invalidate(); },
        dispose() { signal?.removeEventListener("abort", cancel); },
      };
    }, { blocked: { kind: "question", message: question } });
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}
