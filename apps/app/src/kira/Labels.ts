import { Api } from "@kira/board/Api"
import { Issue } from "@kira/board/Issues"
import { LabelColor, LabelName, labelIdsText } from "@kira/board/Labels"
import type { Label } from "@kira/board/Labels"
import { Id } from "@kira/board/Values"
import { Effect, pipe, Schema } from "effect"
import { Command, UiRpc } from "effect/ui"
import { IssueCounts, IssueGet, Issues } from "./Issues.ts"
import { KiraClient, withClient, Failure, and, held, refreshed } from "./Client.ts"

// Labels: the workspace's list, and the labels an issue carries. An issue's labels change as one
// field, its whole list at a time, so an undo puts back the list it had.

/** The workspace's labels by name, archived ones too: an issue still shows one archived since. */
export class LabelsOf extends UiRpc.QueryService<LabelsOf>()("kira/Labels", {
	group: Api,
	client: KiraClient,
	tag: "Labels",
	staleTime: "1 minute",
}) {}

/**
 * Sets the labels an issue carries: `to` is the whole list. With `make`, a label of that name is
 * made first and put on with them, so a name typed into the picker is one step.
 */
export class SetIssueLabels extends Command.Service<SetIssueLabels>()("kira/SetIssueLabels", {
	args: {
		id: Id,
		number: Schema.Int,
		was: Schema.Array(Id),
		to: Schema.Array(Id),
		make: Schema.optional(Schema.Struct({ name: LabelName, color: LabelColor })),
	},
	success: Issue,
	error: Failure,
	optimistic: ({ id, number, to }) => [
		Issues.patchAll((page) => ({
			...page,
			entries: page.entries.map((entry) => (entry.id === id ? { ...entry, labels: to } : entry)),
		})),
		IssueGet.patch({ number }, (detail) => ({ ...detail, issue: { ...detail.issue, labels: to } })),
	],
	invalidates: ({ number, make }) => [
		Issues,
		IssueCounts,
		IssueGet.entry({ number }),
		...(make === undefined ? [] : [LabelsOf]),
	],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ id, was, to, make }) =>
					Effect.gen(function* () {
						const labels = [...to]
						if (make !== undefined) {
							const label = yield* newId("label")
							yield* UiRpc.wrap(
								keyed((key) =>
									client.LabelCreate({
										label: { id: label, name: make.name, color: make.color },
										key,
									}),
								),
							)
							labels.push(label)
						}
						return yield* UiRpc.wrap(
							keyed((key) =>
								client.IssueEdit({
									id,
									field: "labels",
									was: labelIdsText(was),
									to: labelIdsText(labels),
									key,
								}),
							),
						)
					}),
		),
	)
}

export type { Label }

/**
 * The colour a new label takes: the one the fewest labels have, gray last, so labels made one after
 * another each look their own.
 */
export const nextLabelColor = (labels: ReadonlyArray<Label>): LabelColor => {
	const tones = [...LabelColor.literals.filter((tone) => tone !== "gray"), "gray" as const]
	const uses = (tone: LabelColor) => labels.filter((label) => label.color === tone).length
	return tones.reduce((best, tone) => (uses(tone) < uses(best) ? tone : best))
}

export const LabelsData = pipe(
	// read again by a refresh
	refreshed(LabelsOf),
	// the rest: commands
	and(held(SetIssueLabels)),
)
