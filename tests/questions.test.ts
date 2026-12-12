import assert from "node:assert/strict";
import { test } from "node:test";
import { Check } from "typebox/value";
import { CURSOR_MARKER, KeybindingsManager, TUI_KEYBINDINGS, visibleWidth } from "@earendil-works/pi-tui";
import { getEventListeners } from "node:events";
import questions from "../extensions/questions.ts";

let tool: any;
questions({ registerTool: (definition: any) => { tool = definition; } } as any);
const params = {
  question: "Which release scope?",
  options: [
    { label: "Core only", description: "Smallest useful release" },
    { label: "Core and browser", description: "More features, more testing" },
    { label: "Wait", description: "No release yet" },
  ],
};
const execute = (ui: any, input = params, signal?: AbortSignal, hasUI = true, mode = "rpc") =>
  tool.execute("question-test", input, signal, undefined, { hasUI, mode, ui });

test("question tool is sequential, model-only, and validates meaningful option counts and text", () => {
  assert.equal(tool.name, "pi_rc_question");
  assert.equal(tool.executionMode, "sequential");
  assert.equal(tool.exposure, "model-only");
  assert.ok(Check(tool.parameters, params));
  for (const count of [0, 1, 5]) {
    assert.equal(Check(tool.parameters, { ...params, options: Array.from({ length: count }, (_, i) => ({ label: `Choice ${i}`, description: "Trade-off" })) }), false);
  }
  for (const question of ["", "   "]) assert.equal(Check(tool.parameters, { ...params, question }), false);
  for (const field of ["label", "description"]) {
    assert.equal(Check(tool.parameters, { ...params, options: [{ ...params.options[0], [field]: " " }, params.options[1]] }), false);
  }
});

test("RPC dialogs show one recommendation, alternatives, and automatic custom choice", async () => {
  for (const count of [2, 3, 4]) {
    const input = { ...params, options: [...params.options, { label: "Prototype", description: "Learn before committing" }].slice(0, count) };
    const controller = new AbortController();
    const result = await execute({
      select: async (title: string, choices: string[], options: any) => {
        assert.equal(title, params.question);
        assert.equal(options.signal, controller.signal);
        assert.equal(choices.length, count + 1);
        assert.equal(choices.filter((choice) => choice.includes("(Recommended)")).length, 1);
        assert.equal(choices[0], "Core only (Recommended) — Smallest useful release");
        assert.equal(choices[1], "Core and browser — More features, more testing");
        assert.equal(choices.at(-1), "Type your own…");
        assert.ok(choices.every((choice) => !/^\d+\. /.test(choice)), "Do not imply number-key shortcuts in RPC dialogs");
        return choices[1];
      },
      input: async () => { assert.fail("Listed answers must not open text input"); },
    }, input, controller.signal);
    assert.equal(result.details.status, "answered");
    assert.equal(result.details.answer, "Core and browser");
    assert.equal(result.details.custom, false);
  }
});

test("TUI uses the official-example layout with numbered labels and separate descriptions", async () => {
  const input = { question: "How much detail do you want?", options: [
    { label: "Brief", description: "Just the answer." },
    { label: "Detailed", description: "Include reasoning and examples." },
  ] };
  const result = await execute({
    select: async () => { assert.fail("TUI must use the approved question screen, not a generic selector"); },
    custom: async (factory: any, settings: any) => {
      assert.deepEqual(settings.blocked, { kind: "question", message: input.question });
      let answer: any;
      const component = factory({ requestRender() {}, terminal: { rows: 30 } }, { fg: (_color: string, text: string) => text },
        new KeybindingsManager(TUI_KEYBINDINGS), (value: any) => { answer = value; });
      assert.deepEqual(component.render(60), [
        "─".repeat(60), " How much detail do you want?", "",
        "> 1. Brief (Recommended)", "     Just the answer.",
        "  2. Detailed", "     Include reasoning and examples.",
        "  3. Type your own…", "",
        " ↑↓ navigate • Enter to select • Esc to cancel", "─".repeat(60),
      ]);
      component.handleInput("\u001b[B");
      assert.ok(component.render(60).includes("> 2. Detailed"));
      component.handleInput("\r");
      return answer;
    },
  }, input, undefined, true, "tui");
  assert.equal(result.details.answer, "Detailed");
  assert.equal(result.details.custom, false);
});

function nativeQuestion(input = params, signal?: AbortSignal, bindings = {}) {
  let component: any, closed = 0, renders = 0;
  const colors: { color: string; text: string }[] = [];
  const result = execute({
    select: async () => { assert.fail("TUI must not fall back to a generic selector"); },
    input: async () => { assert.fail("Custom answers must stay in the same question screen"); },
    custom: (factory: any) => new Promise((resolve) => {
      component = factory({ requestRender() { renders++; }, terminal: { rows: 30 } },
        { fg: (color: string, text: string) => { colors.push({ color, text }); return text; } },
        new KeybindingsManager(TUI_KEYBINDINGS, bindings), (value: any) => { closed++; resolve(value); component?.dispose(); });
      component.focused = true;
    }),
  }, input, signal, true, "tui");
  void result.catch(() => {}); // UI assertions may fail before the test awaits the result.
  return {
    get component() { return component; },
    get closed() { return closed; },
    get renders() { return renders; },
    colors, result,
    custom() {
      for (let i = 0; i < input.options.length; i++) component.handleInput("\u001b[B");
      component.handleInput("\r");
    },
  };
}

test("TUI custom answers use Pi's inline editor and propagate cursor focus", async () => {
  const f = nativeQuestion();
  f.custom();
  assert.ok(f.component.render(60).some((line: string) => line.includes("Your answer:")));
  assert.ok(f.component.render(60).some((line: string) => line.includes(CURSOR_MARKER)));
  f.component.focused = false;
  assert.ok(f.component.render(60).every((line: string) => !line.includes(CURSOR_MARKER)));
  f.component.focused = true;
  for (const character of "  Core only  ") f.component.handleInput(character);
  f.component.handleInput("\r");
  const result = await f.result;
  assert.equal(result.details.answer, "Core only");
  assert.equal(result.details.custom, true, "A typed label remains a custom answer, not an invented selection");
  assert.equal(f.closed, 1);
  assert.ok(f.renders > 0);
});

test("TUI Escape and blank inline input return to choices without accepting a default", async () => {
  for (const value of [undefined, "", "   "]) {
    const f = nativeQuestion();
    f.custom();
    if (value) for (const character of value) f.component.handleInput(character);
    f.component.handleInput(value === undefined ? "\u001b" : "\r");
    assert.ok(!f.component.render(60).some((line: string) => line.includes("Your answer:")));
    assert.ok(f.component.render(60).includes("> 4. Type your own…"));
    assert.equal(f.closed, 0);
    f.component.handleInput("\u001b");
    const result = await f.result;
    assert.equal(result.details.status, "cancelled");
    assert.equal(result.details.answer, null);
  }
});

test("TUI abort closes either screen once and removes listeners on cancellation or success", async () => {
  for (const stage of ["before", "choices", "editor", "answered"]) {
    const controller = new AbortController();
    if (stage === "before") controller.abort();
    const f = nativeQuestion(params, controller.signal);
    if (stage !== "before") {
      assert.equal(getEventListeners(controller.signal, "abort").length, 1);
      if (stage === "editor") f.custom();
      if (stage === "answered") f.component.handleInput("\r");
      else controller.abort();
    }
    const result = await f.result;
    assert.equal(result.details.status, stage === "answered" ? "answered" : "cancelled");
    assert.equal(getEventListeners(controller.signal, "abort").length, 0);
    f.component?.handleInput("\r");
    assert.equal(f.closed, stage === "before" ? 0 : 1);
  }
});

test("TUI honors configured selection bindings and displays matching hints", async () => {
  const f = nativeQuestion(params, undefined, {
    "tui.select.down": "j", "tui.select.up": "k", "tui.select.confirm": "space", "tui.select.cancel": "q",
  });
  assert.ok(f.component.render(80).includes(" k/j navigate • space to select • q to cancel"));
  f.component.handleInput("j");
  assert.ok(f.component.render(80).includes("> 2. Core and browser"));
  f.component.handleInput(" ");
  assert.equal((await f.result).details.answer, "Core and browser");
});

test("TUI wraps Unicode labels, descriptions and inline input within narrow and resized frames", async () => {
  const input = { question: "Which approach fits the Unicode project 界?", options: [
    { label: "Small 界 release", description: "Retain every important trade-off without silently truncating the description." },
    ...params.options,
  ] };
  const f = nativeQuestion(input);
  try {
    for (const editing of [false, true]) {
      if (editing) { f.custom(); for (const character of "A custom 界 answer") f.component.handleInput(character); }
      for (const width of [80, 40, 60, ...Array.from({ length: 120 }, (_, i) => i + 1)]) {
        f.component.invalidate();
        const lines = f.component.render(width);
        assert.ok(lines.every((line: string) => visibleWidth(line) <= width), `Fits ${width} columns, editing=${editing}`);
      }
    }
    assert.ok(f.colors.some(({ color, text }) => color === "muted" && text === input.options[0].description));
    f.component.handleInput("\u001b");
    f.component.handleInput("\u001b");
    assert.equal((await f.result).details.status, "cancelled");
  } finally { if (!f.closed) { f.component.handleInput("\u001b"); f.component.handleInput("\u001b"); } }
});

test("custom choice uses native input and preserves a custom answer", async () => {
  const controller = new AbortController();
  const result = await execute({
    select: async (_title: string, choices: string[]) => choices.at(-1),
    input: async (title: string, placeholder: string, options: any) => {
      assert.equal(title, params.question);
      assert.equal(placeholder, "Your answer");
      assert.equal(options.signal, controller.signal);
      return "  Ship a private beta instead  ";
    },
  }, params, controller.signal);
  assert.equal(result.details.answer, "Ship a private beta instead");
  assert.equal(result.details.custom, true);
  assert.equal(result.details.status, "answered");
});

test("escape or blank custom input returns to choices without accepting a default", async () => {
  for (const value of [undefined, "", "   "]) {
    let selections = 0;
    const result = await execute({
      select: async (_title: string, choices: string[]) => ++selections === 1 ? choices.at(-1) : undefined,
      input: async () => value,
    });
    assert.equal(selections, 2);
    assert.equal(result.details.status, "cancelled");
    assert.equal(result.details.answer, null);
  }
});

test("cancelled or unknown selections never become consent or a recommended answer", async () => {
  for (const selection of [undefined, "Unknown option"]) {
    const result = await execute({
      select: async () => selection,
      input: async () => { assert.fail("Cancellation must not open text input"); },
    });
    assert.equal(result.details.status, "cancelled");
    assert.equal(result.details.answer, null);
    assert.match(result.content[0].text, /No answer or approval was given/);
  }
});

test("abort before or during either native dialog cancels the question", async () => {
  for (const stage of ["before", "select", "input"]) {
    const controller = new AbortController();
    if (stage === "before") controller.abort();
    const result = await execute({
      select: async (_title: string, choices: string[]) => {
        assert.notEqual(stage, "before");
        if (stage === "select") controller.abort();
        return choices.at(-1);
      },
      input: async () => {
        assert.equal(stage, "input");
        controller.abort();
        return "Must not be accepted";
      },
    }, params, controller.signal);
    assert.equal(result.details.status, "cancelled");
    assert.equal(result.details.answer, null);
  }
});

test("non-interactive modes return the question and chat fallback, never an invented answer", async () => {
  for (const mode of ["print", "json"]) {
    const result = await execute({
      select: async () => { assert.fail("No UI available"); },
      input: async () => { assert.fail("No UI available"); },
    }, params, undefined, false, mode);
    assert.equal(result.details.status, "unavailable");
    assert.equal(result.details.answer, null);
    assert.ok(result.content[0].text.includes(params.question));
    assert.match(result.content[0].text, /Type your own/);
    assert.match(result.content[0].text, /do not retry the tool or assume a choice/);
  }
});

test("duplicate labels are rejected before opening a dialog", async () => {
  await assert.rejects(execute({
    select: async () => { assert.fail("Ambiguous choices must not be shown"); },
  }, { ...params, options: [params.options[0], { label: " core ONLY ", description: "Duplicate" }] }), /distinct labels/);
});
