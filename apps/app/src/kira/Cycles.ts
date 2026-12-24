import { Api } from "@kira/board/Api"
import { Cycle, CycleField, CycleMove, CycleName } from "@kira/board/Cycles"
import type { CycleListed } from "@kira/board/Cycles"
import { Day, Id } from "@kira/board/Values"
import { Value } from "@kira/board/Sql"
import { Effect, Schema } from "effect"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { IssueCounts, IssueGet, IssuePlace, Issues } from "./Issues.ts"
import { KiraClient, withClient, Failure, together, held, refreshed } from "./Client.ts"

// Cycles: the periods the workspace plans its issues into, one set for every project. One deleted is
// gone from the list and from the issues that were in it, and undoing the delete brings both back.

/** The workspace's cycles, the earliest first, each with how far along it is. */
export class CyclesOf extends UiRpc.QueryService<CyclesOf>()("kira/CyclesOf", {
	group: Api,
	client: KiraClient,
	tag: "Cycles",
	staleTime: "1 minute",
}) {}

/** The issues put in a cycle after its first day, the newest first. */
export class AddedLater extends UiRpc.QueryService<AddedLater>()("kira/AddedLater", {
	group: Api,
	client: KiraClient,
	tag: "CycleAdded",
	staleTime: "1 minute",
}) {}

/** Makes a cycle. */
export class CreateCycle extends AppCommand.Service<CreateCycle>()("kira/CreateCycle", {
	args: { name: CycleName, start: Day, end: Day },
	success: Cycle,
	error: Failure,
	invalidates: () => [CyclesOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) => (cycle) =>
				Effect.gen(function* () {
					const id = yield* newId("cycle")
					return yield* UiRpc.wrap(
						keyed((key) => client.CycleCreate({ cycle: { id, ...cycle }, key })),
					)
				}),
		),
	)
}

/**
 * Renames a cycle, moves its days, opens it again, or deletes it (archives) or brings it back,
 * against what the page shows it as. Deleting or restoring changes what its issues show.
 */
export class EditCycle extends AppCommand.Service<EditCycle>()("kira/EditCycle", {
	args: { id: Id, field: CycleField, was: Value, to: Value },
	success: Cycle,
	error: Failure,
	invalidates: () => [CyclesOf, AddedLater, Issues, IssueCounts, IssuePlace, IssueGet],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.CycleEdit({ id, field, was, to, key }))),
		),
	)
}

/** Closes a cycle, its unfinished issues going where the person says. */
export class CloseCycle extends AppCommand.Service<CloseCycle>()("kira/CloseCycle", {
	args: { id: Id, move: CycleMove },
	success: Cycle,
	error: Failure,
	invalidates: () => [CyclesOf, AddedLater, Issues, IssueCounts, IssuePlace, IssueGet],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, move }) =>
					UiRpc.wrap(keyed((key) => client.CycleClose({ id, move, key }))),
		),
	)
}

export const CyclesData = together(
	// read again by a refresh
	refreshed(CyclesOf, "Cycles"),
	refreshed(AddedLater, "CycleAdded"),
	// the rest: commands
	held(CreateCycle),
	held(EditCycle),
	held(CloseCycle),
)

export type { CycleListed }
