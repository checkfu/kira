import { Api } from "@kira/board/Api"
import { inPlace, Milestone, MilestoneField, MilestoneName } from "@kira/board/Milestones"
import type { MilestoneListed } from "@kira/board/Milestones"
import { Day, Id } from "@kira/board/Values"
import { Value } from "@kira/board/Sql"
import { Effect, Schema } from "effect"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { IssueCounts, IssueGet, IssuePlace, Issues } from "./Issues.ts"
import { KiraClient, withClient, Failure, together, held, refreshed } from "./Client.ts"

// Milestones: the steps of a project. A project's own are read with its id, every project's
// without; one deleted is gone from them and from the issues that were in it, and undoing the
// delete brings both back.

/** A project's live milestones, each with how far along it is; every project's with no project. */
export class MilestonesOf extends UiRpc.QueryService<MilestonesOf>()("kira/MilestonesOf", {
	group: Api,
	client: KiraClient,
	tag: "Milestones",
	staleTime: "1 minute",
}) {}

/** Makes a milestone, last among its project's. */
export class CreateMilestone extends AppCommand.Service<CreateMilestone>()("kira/CreateMilestone", {
	args: { project: Id, name: MilestoneName, target: Schema.optional(Schema.NullOr(Day)) },
	success: Milestone,
	error: Failure,
	invalidates: () => [MilestonesOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ project, name, target }) =>
					Effect.gen(function* () {
						const id = yield* newId("milestone")
						return yield* UiRpc.wrap(
							keyed((key) =>
								client.MilestoneCreate({
									milestone: { id, project, name, ...(target === undefined ? {} : { target }) },
									key,
								}),
							),
						)
					}),
		),
	)
}

/**
 * Renames a milestone, moves its day or its place, or deletes it (archives) or brings it back,
 * against what the page shows it as. One moved to another place is drawn there at once. Deleting
 * or restoring changes what its issues show, so lists read again.
 */
export class EditMilestone extends AppCommand.Service<EditMilestone>()("kira/EditMilestone", {
	args: { id: Id, field: MilestoneField, was: Value, to: Value },
	success: Milestone,
	error: Failure,
	optimistic: ({ id, field, to }) =>
		field === "position" && typeof to === "string"
			? [
					MilestonesOf.patchAll((milestones) =>
						milestones
							.map((each) => (each.id === id ? { ...each, position: to } : each))
							.toSorted(inPlace),
					),
				]
			: [],
	invalidates: () => [MilestonesOf, Issues, IssueCounts, IssuePlace, IssueGet],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.MilestoneEdit({ id, field, was, to, key }))),
		),
	)
}

export const MilestonesData = together(
	// read again by a refresh
	refreshed(MilestonesOf, "Milestones"),
	// the rest: commands
	held(CreateMilestone),
	held(EditMilestone),
)

export type { MilestoneListed }
