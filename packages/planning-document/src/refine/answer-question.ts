import {
  blocksOfType,
  parseBlock,
  type BlockJson,
  type PlanBlockOf,
} from "../blocks/block-json.js";
import { inlineFromText } from "../blocks/inline-text.js";
import { enforceTrue } from "../lib/enforce.js";
import { newId } from "../lib/ids.js";
import { QuestionNotFoundError } from "./question-not-found-error.js";
import { QuestionSettledError } from "./question-settled-error.js";

/** An answer without words decides nothing. */
export class EmptyAnswerError extends Error {}

/** What a person decided about one question the agent asked. */
export interface QuestionAnswer {
  questionId: string;
  text: string;
}

/** Writes a person's answer right under the question it answers, as the editor does. Not an agent op on purpose: an agent must never answer the question it asked its people. */
export function answerQuestion(
  blocks: readonly BlockJson[],
  { questionId, text }: QuestionAnswer,
): BlockJson[] {
  const words = text.trim();
  enforceTrue(words, EmptyAnswerError, `the answer to ${questionId} is empty`);
  const question = openQuestion(blocks, questionId);

  return blocks.flatMap((block) =>
    block === question ? [block, answerBlock(questionId, words)] : [block],
  );
}

function openQuestion(
  blocks: readonly BlockJson[],
  questionId: string,
): PlanBlockOf<"question"> {
  const question = blocksOfType(blocks, "question").find(
    (block) => (block.props.questionId || block.id) === questionId,
  );
  enforceTrue(
    question,
    QuestionNotFoundError,
    `the plan holds no question ${questionId}`,
  );
  enforceTrue(
    !question.props.used && !hasAnswer(blocks, questionId),
    QuestionSettledError,
    `question ${questionId} is already answered`,
  );

  return question;
}

function hasAnswer(blocks: readonly BlockJson[], questionId: string): boolean {
  return blocksOfType(blocks, "answer").some(
    (answer) => answer.props.questionId === questionId,
  );
}

function answerBlock(questionId: string, text: string): BlockJson {
  return parseBlock({
    id: newId("answer"),
    type: "answer",
    props: { questionId },
    content: inlineFromText(text),
  });
}
