import { describe, it, expect } from "vitest";

import { agentOpSchema } from "../ops/agent-ops.js";
import { planWith, textBlock } from "../testing/plans.js";
import { answerQuestion, EmptyAnswerError } from "./answer-question.js";
import { QuestionNotFoundError } from "./question-not-found-error.js";
import { QuestionSettledError } from "./question-settled-error.js";
import { markUsed, refineInputs } from "./refine-inputs.js";

const TARGET = textBlock(
  "question",
  { questionId: "q-target" },
  "Which number do we stop at?",
);
const ROLLOUT = textBlock(
  "question",
  { questionId: "q-rollout" },
  "Who tells support?",
);
const PLAN = planWith("feature", { kpis: [TARGET, ROLLOUT] });
const STOP_AT_300 = { questionId: "q-target", text: "300 ms" };

describe("answerQuestion", () => {
  it("writes 300 ms right under q-target, above q-rollout", () => {
    const blocks = answerQuestion(PLAN, STOP_AT_300);
    const askedAt = blocks.indexOf(TARGET);
    expect(blocks.slice(askedAt, askedAt + 3)).toMatchObject([
      { type: "question", props: { questionId: "q-target" } },
      {
        type: "answer",
        props: { questionId: "q-target" },
        content: [{ text: "300 ms" }],
      },
      { type: "question", props: { questionId: "q-rollout" } },
    ]);
  });

  it("settles q-target for the next refine and leaves q-rollout open", () => {
    const answered = answerQuestion(PLAN, STOP_AT_300);
    expect(refineInputs(answered, "kpis")).toMatchObject({
      answered: [{ questionId: "q-target", answer: "300 ms" }],
      openQuestions: [{ questionId: "q-rollout" }],
    });
  });

  it("finds a question people wrote without a questionId by its block id", () => {
    const own = textBlock("question", {}, "Which markets?");
    const answered = answerQuestion(planWith("feature", { scope: [own] }), {
      questionId: own.id,
      text: "Only the EU",
    });
    expect(refineInputs(answered, "scope")).toMatchObject({
      answered: [{ questionId: own.id, answer: "Only the EU" }],
    });
  });

  it("refuses a second answer to q-target with QuestionSettledError", () => {
    const answered = answerQuestion(PLAN, STOP_AT_300);
    expect(() =>
      answerQuestion(answered, { questionId: "q-target", text: "200 ms" }),
    ).toThrow(QuestionSettledError);
  });

  it("refuses an answer to q-target once a refine used it", () => {
    const used = markUsed(PLAN, { questions: ["q-target"], comments: [] });
    expect(() => answerQuestion(used, STOP_AT_300)).toThrow(
      QuestionSettledError,
    );
  });

  it("refuses an answer to q-gone, which the plan does not hold", () => {
    expect(() =>
      answerQuestion(PLAN, { questionId: "q-gone", text: "Yes" }),
    ).toThrow(QuestionNotFoundError);
  });

  it("refuses an answer of only spaces with EmptyAnswerError", () => {
    expect(() =>
      answerQuestion(PLAN, { questionId: "q-target", text: "  " }),
    ).toThrow(EmptyAnswerError);
  });

  it("is no agent op: the op schema refuses answer-question", () => {
    expect(
      agentOpSchema.safeParse({ op: "answer-question", ...STOP_AT_300 })
        .success,
    ).toBe(false);
  });
});
