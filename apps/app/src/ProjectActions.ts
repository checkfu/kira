import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { inProject } from "./AutomateLink.ts"
import { CopyLink } from "./CopyLink.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import { EditProject, settledAs } from "./Kira.ts"
import { recordActions } from "./RecordPage.ts"
import { recordMore } from "./RecordMore.ts"
import { projectHref } from "./routes.ts"
import { StarButton } from "./Stars.ts"
import { ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { failedToast } from "./Toasts.ts"

// What the bar of a project's page offers, on each of its tabs alike: its star and Copy project
// link, then More with Follow and Archive (or Restore), as every record's bar has it. A
// refusal is said in a toast, as the star's own is.

const ProjectActionsMessage = UiSchema.TaggedEnum({
	ClickedArchive: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
})

export const ProjectActions = Html.component({
	name: "ProjectActions",
	reads: { looking: lookingSource },
	props: Schema.Struct({
		id: Schema.String,
		title: Schema.String,
		archived: Schema.Boolean,
		/** the star and "…" beside the breadcrumb, or the record's link at the end of the bar */
		part: Schema.Literals(["start", "end"]),
	}),
	model: Schema.Struct({}),
	message: ProjectActionsMessage,
}).make({
	init: () => ({}),
	update: ($, message) =>
		ProjectActionsMessage.match(message, {
			ClickedArchive: () =>
				$.run(
					EditProject.make({
						id: $.props.id,
						field: "archived",
						was: $.props.archived,
						to: !$.props.archived,
					}).pipe(settledAs((reason) => ProjectActionsMessage.Settled({ reason }))),
				),
			Settled: ({ reason }) =>
				reason === null
					? $.model
					: $.send(ToastProvider, failedToast(`archive:${$.props.id}`, reason)),
		}),
	view: (h) => {
		const { id, archived, part } = h.props
		const looking = lookingOf(h)
		if (part === "end") {
			return recordActions(h, "Project link", [
				CopyLink(h, {
					key: `link:${id}`,
					props: { href: projectHref(id), label: "Copy project link", of: h.props.title },
				}),
			])
		}
		return recordActions(h, "Project", [
			StarButton(h, { key: `star:${id}`, props: { type: "project", id } }),
			recordMore(h, {
				key: `more:${id}`,
				follow: { type: "project", id },
				groups: [
					archived || looking
						? []
						: [{ runsOn: { on: "project", record: id } }, { automates: inProject(id) }],
					looking
						? []
						: [
								{
									value: "archive",
									label: archived ? "Restore project" : "Archive project",
									does: ProjectActionsMessage.ClickedArchive(),
								},
							],
				],
			}),
		])
	},
})
