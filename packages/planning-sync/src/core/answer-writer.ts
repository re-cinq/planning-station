import type { Hocuspocus } from "@hocuspocus/server";
import {
  answerQuestion,
  enforceTrue,
  toPlanDocument,
  type PlanDocument,
  type QuestionAnswer,
} from "@re-cinq/planning-document";
import { rewriteDoc } from "@re-cinq/planning-yjs";

import type { Principal } from "../ports/authenticator.js";
import { openPlanConnection, transactAndClose } from "./plan-connection.js";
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
  { service, collab }: AnswerWriterOptions,
  { planId, person, ...given }: AnswerRequest,
): Promise<PlanDocument> {
  const { json } = await service.readPlan(planId);
  enforceTrue(
    json.status !== "approved",
    PlanApprovedError,
    `plan ${planId} is approved, so its questions can no longer be answered`,
  );
  const connection = await openPlanConnection(collab, json, person);
  const blocks = await transactAndClose(connection, (document) =>
    rewriteDoc(document, (current) => answerQuestion(current, given)),
  );

  return toPlanDocument(blocks, json);
}
