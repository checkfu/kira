import { Api } from "@kira/board/Api"
import { Issue } from "@kira/board/Issues"
import { Label, LabelColor, LabelField, LabelName, labelIdsText } from "@kira/board/Labels"
import { Id } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { IssueCounts, IssueGet, IssuePlace, Issues } from "./Issues.ts"
import { KiraClient, withClient, Failure, together, held, refreshed } from "./Client.ts"

// Labels: the workspace's list, and the labels an issue carries. An issue's labels change as one
// field, its whole list at a time, so an undo puts back the list it had.

/**
 * What every page asks `LabelsOf` for: the workspace's labels, archived ones too, so an issue still
 * shows one archived since it was put on. A picker leaves the archived ones out itself.
 */
export const ALL_LABELS = { archived: true } as const

/** The workspace's labels by name; with `ALL_LABELS`, archived ones too. */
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
export class SetIssueLabels extends AppCommand.Service<SetIssueLabels>()("kira/SetIssueLabels", {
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
		IssuePlace,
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

/** Makes a label in Settings, before any issue carries it. */
export class CreateLabel extends AppCommand.Service<CreateLabel>()("kira/CreateLabel", {
	args: { name: LabelName, color: LabelColor },
	success: Label,
	error: Failure,
	invalidates: () => [LabelsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ name, color }) =>
					Effect.gen(function* () {
						const id = yield* newId("label")
						return yield* UiRpc.wrap(
							keyed((key) => client.LabelCreate({ label: { id, name, color }, key })),
						)
					}),
		),
	)
}

/**
 * Renames, recolours, archives or restores a label, against what the page shows it as: everywhere
 * it is on an issue, the issue shows it as it is now.
 */
export class EditLabel extends AppCommand.Service<EditLabel>()("kira/EditLabel", {
	args: {
		id: Id,
		field: LabelField,
		was: Schema.Union([Schema.String, Schema.Boolean]),
		to: Schema.Union([Schema.String, Schema.Boolean]),
	},
	success: Label,
	error: Failure,
	optimistic: ({ id, field, to }) => [
		LabelsOf.patch(ALL_LABELS, (labels) =>
			labels.map((label) => (label.id === id ? { ...label, [field]: to } : label)),
		),
	],
	invalidates: () => [LabelsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.LabelEdit({ id, field, was, to, key }))),
		),
	)
}

export type { Label }

/** What each colour of a label, or of a table's choice, is called. */
export const COLOR_NAMES: Readonly<Record<LabelColor, string>> = {
	gray: "Gray",
	red: "Red",
	orange: "Orange",
	yellow: "Yellow",
	green: "Green",
	blue: "Blue",
	indigo: "Indigo",
	purple: "Purple",
}

/**
 * The colour a new label takes: the one the fewest labels have, gray last, so labels made one after
 * another each look their own.
 */
export const nextLabelColor = (labels: ReadonlyArray<Label>): LabelColor => {
	const tones = [...LabelColor.literals.filter((tone) => tone !== "gray"), "gray" as const]
	const uses = (tone: LabelColor) => labels.filter((label) => label.color === tone).length
	return tones.reduce((best, tone) => (uses(tone) < uses(best) ? tone : best))
}

export const LabelsData = together(
	// read again by a refresh
	refreshed(LabelsOf, "Labels"),
	// the rest: commands
	held(SetIssueLabels),
	held(CreateLabel),
	held(EditLabel),
)
