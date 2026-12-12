import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "pi_rc_question",
    label: "Question",
    description: "Ask one user decision using Pi's native dialogs. Supply 2–4 meaningful choices, recommended first with a short reason. Type your own is added automatically. Cancellation is not consent. Answers are stored in session history; never request secrets.",
    promptSnippet: "Ask a clarifying question with choices, a recommendation, and a custom answer",
    parameters: Type.Object({
      question: Type.String({ minLength: 1, pattern: "\\S", description: "One concise question" }),
      options: Type.Array(Type.Object({
        label: Type.String({ minLength: 1, pattern: "\\S" }),
        description: Type.String({ minLength: 1, pattern: "\\S", description: "Short trade-off; explain why the first option is recommended" }),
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
      const choices = options.map((option, index) => `${index + 1}. ${option.label}${index === 0 ? " (Recommended)" : ""} — ${option.description}`);
      choices.push(`${choices.length + 1}. Type your own…`);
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
