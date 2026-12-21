import type { Hocuspocus } from "@hocuspocus/server";
import {
  answerQuestion,
  enforceTrue,
  type PlanDocument,
  type PlanMeta,
  type QuestionAnswer,
} from "@re-cinq/planning-document";
import { rewriteDoc } from "@re-cinq/planning-yjs";

import type { Principal } from "../ports/authenticator.js";
import { AnswerNotStoredError } from "./answer-not-stored-error.js";
import { CollabDeniedError } from "./collab-server.js";
import {
  openPlanConnection,
  storePending,
  transactOn,
} from "./plan-connection.js";
import type { PlanningService } from "./planning-service.js";

/** The plan is approved, so it is read-only until someone reopens it. */
export class PlanApprovedError extends Error {}

export interface AnswerRequest extends QuestionAnswer {
  planId: string;
  /** Who answers, as the host knows them; the version the answer makes is theirs. */
  person: Principal;
}

/** A person's answers from outside the editor, into the live document. No route offers it: only the host can tell a person from an agent, so the host calls it for people alone. */
export interface AnswerWriter {
  /** Resolves to the plan as it is stored, the answer in it. */
  answerQuestion(request: AnswerRequest): Promise<PlanDocument>;
}

export interface AnswerWriterOptions {
  service: PlanningService;
  collab: Hocuspocus;
}

export function createAnswerWriter(options: AnswerWriterOptions): AnswerWriter {
  return { answerQuestion: (request) => answer(options, request) };
}

async function answer(
  options: AnswerWriterOptions,
  request: AnswerRequest,
): Promise<PlanDocument> {
  const { planId, person, questionId } = request;
  enforceTrue(
    person.role === "write",
    CollabDeniedError,
    `${person.id} may only read plan ${planId}`,
  );
  const { json } = await options.service.readPlan(planId);
  await write(options, json, request);

  return storedAnswer(options.service, { planId, questionId });
}

async function write(
  { service, collab }: AnswerWriterOptions,
  meta: PlanMeta,
  { person, questionId, text }: AnswerRequest,
): Promise<void> {
  const connection = await openPlanConnection(collab, meta, person);

  try {
    await storePending(collab, meta);
    await enforceDraft(service, meta.id);
    await transactOn(connection, (document) =>
      rewriteDoc(document, (blocks) =>
        answerQuestion(blocks, { questionId, text }),
      ),
    );
  } finally {
    await connection.disconnect();
  }
}

/** Read last before the write, since the plan may be approved while its document loads. */
async function enforceDraft(
  service: PlanningService,
  planId: string,
): Promise<void> {
  const { json } = await service.readPlan(planId);
  enforceTrue(
    json.status !== "approved",
    PlanApprovedError,
    `plan ${planId} is approved, so its questions can no longer be answered`,
  );
}

/** The collaboration server logs a failed store and carries on, so the answer is looked up where it should be. */
async function storedAnswer(
  service: PlanningService,
  { planId, questionId }: { planId: string; questionId: string },
): Promise<PlanDocument> {
  const { json } = await service.readPlan(planId);
  const blocks = json.sections.flatMap((section) => section.blocks);
  enforceTrue(
    blocks.some(
      (block) =>
        block.type === "answer" && block.props.questionId === questionId,
    ),
    AnswerNotStoredError,
    `the answer to ${questionId} was not stored in plan ${planId}`,
  );

  return json;
}
