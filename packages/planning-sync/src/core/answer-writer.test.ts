import { afterEach, describe, it, expect } from "vitest";
import {
  QuestionNotFoundError,
  QuestionSettledError,
  refineInputs,
  type AgentOp,
} from "@re-cinq/planning-document";
import { readyFeature } from "@re-cinq/planning-document/testing";
import { docFromBlocks, readBlocks } from "@re-cinq/planning-yjs";
import { applyUpdate, Doc } from "yjs";

import { startTestServer, type TestServer } from "../testing/test-server.js";
import { AnswerNotStoredError } from "./answer-not-stored-error.js";
import { PlanApprovedError } from "./answer-writer.js";
import { CollabDeniedError } from "./collab-server.js";

const NEW_PLAN = {
  repo: "acme/shop",
  title: "Faster checkout",
  type: "feature" as const,
  createdBy: "octocat",
};

const WHICH_FLAG: AgentOp = {
  op: "add-question",
  slot: "scope",
  questionId: "q-flag",
  question: "Which flag?",
  why: "",
  kind: "text",
  options: [],
};

const ANA = { id: "ana", name: "Ana", role: "write" as const };
const BETA = { questionId: "q-flag", text: "beta", person: ANA };

let running: TestServer | undefined;

const LONGER_THAN_ANY_TEST_MS = 60_000;
const AGENT_USER = { name: "Planning agent", color: "hsl(200 65% 45%)" };

const askedPlan = async (debounce = 10) => {
  running = await startTestServer({ debounce });
  const { meta } = await running.service.createPlan(NEW_PLAN);
  await running.service.storeDocument({
    planId: meta.id,
    doc: docFromBlocks(readyFeature()),
    actor: "ana",
    reason: "publish",
  });
  await running.writer.applyOps({
    planId: meta.id,
    actor: "planning-agent",
    ops: [WHICH_FLAG],
  });

  return { test: running, planId: meta.id };
};

const storedScope = async (test: TestServer, planId: string) => {
  const stored = new Doc();
  applyUpdate(
    stored,
    (await test.service.loadState(planId)) ?? new Uint8Array(),
  );

  return refineInputs(readBlocks(stored), "scope");
};

afterEach(async () => {
  await running?.close();
  running = undefined;
});

describe("createAnswerWriter", () => {
  it("stores ana's answer beta, so the next refine finds q-flag settled", async () => {
    const { test, planId } = await askedPlan();
    await test.answers.answerQuestion({ planId, ...BETA });
    expect(await storedScope(test, planId)).toMatchObject({
      answered: [{ questionId: "q-flag", answer: "beta" }],
      openQuestions: [],
    });
  });

  it("makes the answer ana's version, after the agent's own", async () => {
    const { test, planId } = await askedPlan();
    await test.answers.answerQuestion({ planId, ...BETA });
    const versions = await test.service.listVersions(planId);
    expect(versions.slice(-2)).toMatchObject([
      { createdBy: "planning-agent", reason: "agent-write" },
      { createdBy: "ana", reason: "auto" },
    ]);
  });

  it("keeps the first of two answers sent at once and refuses the other", async () => {
    const { test, planId } = await askedPlan();
    const outcomes = await Promise.allSettled([
      test.answers.answerQuestion({ planId, ...BETA }),
      test.answers.answerQuestion({ planId, ...BETA, text: "canary" }),
    ]);
    const refused = outcomes.filter(({ status }) => status === "rejected");
    const { answered } = await storedScope(test, planId);
    expect({ refused, answers: answered.length }).toEqual({
      refused: [
        { status: "rejected", reason: expect.any(QuestionSettledError) },
      ],
      answers: 1,
    });
  });

  it("refuses an answer to an approved plan with PlanApprovedError", async () => {
    const { test, planId } = await askedPlan();
    await test.store.updateMeta(planId, { status: "approved" });
    await expect(
      test.answers.answerQuestion({ planId, ...BETA }),
    ).rejects.toThrow(PlanApprovedError);
  });

  it("answers the stored plan, at the version that holds the answer", async () => {
    const { test, planId } = await askedPlan();
    const answered = await test.answers.answerQuestion({ planId, ...BETA });
    expect(answered).toEqual((await test.service.readPlan(planId)).json);
  });

  it("stores the agent's pending question as the agent's version, though ana's answer to another is refused", async () => {
    const { test, planId } = await askedPlan(LONGER_THAN_ANY_TEST_MS);
    await test.writer.openPresence({ planId, user: AGENT_USER });
    await test.writer.applyOps({
      planId,
      actor: "planning-agent",
      ops: [{ ...WHICH_FLAG, questionId: "q-market" }],
    });
    const [refusal] = await Promise.allSettled([
      test.answers.answerQuestion({ planId, ...BETA, questionId: "q-gone" }),
    ]);
    const versions = await test.service.listVersions(planId);
    await test.writer.closePresence({ planId });
    expect({
      refusal,
      authors: versions.slice(2).map(({ createdBy }) => createdBy),
    }).toMatchObject({
      refusal: { reason: expect.any(QuestionNotFoundError) },
      authors: ["planning-agent", "planning-agent"],
    });
  });

  it("refuses an answer from ben, who may only read the plan", async () => {
    const { test, planId } = await askedPlan();
    const ben = { id: "ben", name: "Ben", role: "read" as const };
    await expect(
      test.answers.answerQuestion({ planId, ...BETA, person: ben }),
    ).rejects.toThrow(CollabDeniedError);
  });

  it("throws AnswerNotStoredError when the host's store fails", async () => {
    const { test, planId } = await askedPlan();
    test.store.storeState = () => Promise.reject(new Error("store is down"));
    await expect(
      test.answers.answerQuestion({ planId, ...BETA }),
    ).rejects.toThrow(AnswerNotStoredError);
  });
});
