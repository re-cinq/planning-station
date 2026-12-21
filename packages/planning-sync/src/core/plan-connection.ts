import type { Document, Hocuspocus } from "@hocuspocus/server";
import { docName, type PlanMeta } from "@re-cinq/planning-document";

import type { Principal } from "../ports/authenticator.js";

/** A server-side connection to one plan's live document. */
export type PlanConnection = Awaited<
  ReturnType<Hocuspocus["openDirectConnection"]>
>;

/** Opened for a person, what it writes is stored as their version; without one it is the agent's. */
export async function openPlanConnection(
  collab: Hocuspocus,
  meta: PlanMeta,
  person?: Principal,
): Promise<PlanConnection> {
  return collab.openDirectConnection(
    docName({ repo: meta.repo, planId: meta.id }),
    { user: person },
  );
}

/** Stores what others wrote and the debounce still holds back, under their own names: closing a connection stores the whole document under the name it was opened for. */
export async function storePending(
  collab: Hocuspocus,
  meta: PlanMeta,
): Promise<void> {
  const name = docName({ repo: meta.repo, planId: meta.id });

  await collab.debouncer.executeNow(`onStoreDocument-${name}`);
}

/** Runs the work in one transaction on the live document and answers what it returned. */
export async function transactOn<Result>(
  connection: PlanConnection,
  work: (document: Document) => Result,
): Promise<Result> {
  const results: Result[] = [];

  await connection.transact((document) => results.push(work(document)));

  return results[0] as Result;
}
