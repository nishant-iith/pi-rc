import assert from "node:assert/strict";
import { test } from "node:test";
import { Check } from "typebox/value";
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
const execute = (ui: any, input = params, signal?: AbortSignal, hasUI = true, mode = "tui") =>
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

test("native TUI and RPC dialogs show one recommendation, alternatives, and automatic custom choice", async () => {
  for (const mode of ["tui", "rpc"]) {
    for (const count of [2, 3, 4]) {
      const input = { ...params, options: [...params.options, { label: "Prototype", description: "Learn before committing" }].slice(0, count) };
      const controller = new AbortController();
      const result = await execute({
        select: async (title: string, choices: string[], options: any) => {
          assert.equal(title, params.question);
          assert.equal(options.signal, controller.signal);
          assert.equal(choices.length, count + 1);
          assert.equal(choices.filter((choice) => choice.includes("(Recommended)")).length, 1);
          assert.match(choices[0], /Core only \(Recommended\).*Smallest useful release/);
          assert.match(choices.at(-1)!, /Type your own/);
          return choices[1];
        },
        input: async () => { assert.fail("Listed answers must not open text input"); },
      }, input, controller.signal, true, mode);
      assert.equal(result.details.status, "answered");
      assert.equal(result.details.answer, "Core and browser");
      assert.equal(result.details.custom, false);
    }
  }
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
