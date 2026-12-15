import { Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { inProject } from "./AutomateLink.ts"
import { CopyText } from "./Clipboard.ts"
import { EditProject, settledAs } from "./Kira.ts"
import { recordActions, recordButton } from "./RecordPage.ts"
import { recordMore } from "./RecordMore.ts"
import { projectHref } from "./routes.ts"
import { StarButton } from "./Stars.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

// What the bar of a project's page offers, on each of its tabs alike: its star and Copy project
// link, then More with Follow and Archive (or Restore), as every record's bar has it. A copy and a
// refusal are said in a toast, as the star's own are.

export const ProjectActionsMessage = UiSchema.TaggedEnum({
	ClickedCopy: {},
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
	ClickedArchive: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
})

export const ProjectActions = Html.component({
	name: "ProjectActions",
	props: Schema.Struct({
		id: Schema.String,
		title: Schema.String,
		archived: Schema.Boolean,
		/** the star and "…" beside the breadcrumb, or the record's link at the end of the bar */
		part: Schema.Literals(["start", "end"]),
	}),
	model: Schema.Struct({}),
	message: ProjectActionsMessage,
})
	.make({
		init: () => ({}),
		update: ($, message) =>
			ProjectActionsMessage.match(message, {
				ClickedCopy: () =>
					$.run(
						CopyText.make({
							text: projectHref($.props.id),
							here: true,
							title: `Copied the link to ${$.props.title}`,
						}),
					),
				CopySettled: ({ title, copied }) =>
					$.send(
						ToastProvider,
						showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
					),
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
						: $.send(
								ToastProvider,
								showToast({ id: `archive:${$.props.id}`, title: reason, variant: "danger" }),
							),
			}),
		view: (h) => {
			const { id, archived, part } = h.props
			if (part === "end") {
				return recordActions(h, "Project link", [
					recordButton(h, "link", "Copy project link", ProjectActionsMessage.ClickedCopy()),
				])
			}
			return recordActions(h, "Project", [
				StarButton(h, { key: `star:${id}`, props: { type: "project", id } }),
				recordMore(h, {
					key: `more:${id}`,
					follow: { type: "project", id },
					groups: [
						archived
							? []
							: [{ runsOn: { on: "project", record: id } }, { automates: inProject(id) }],
						[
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
	.pipe(Component.provide(CopyText.layer))
