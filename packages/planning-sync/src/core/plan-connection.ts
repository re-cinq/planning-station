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

/** Runs the work on a connection opened for it alone, and closes that connection whether or not the work succeeded. */
export async function transactAndClose<Result>(
  connection: PlanConnection,
  work: (document: Document) => Result,
): Promise<Result> {
  try {
    return await transactOn(connection, work);
  } finally {
    await connection.disconnect();
  }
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
