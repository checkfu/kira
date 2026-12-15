import { REVIEW_LOOKS_MOST } from "@kira/board/CodeReviews"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { EditProject, ProjectGet, settledAs } from "./Kira.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Textarea } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"

// What a review of its sessions' changes looks for, on the project's page, in its people's words. A
// field of the project, so a change of it is a line of its history and is undone like any. With
// none it is one small button.

const Writing = Schema.Union([
	Schema.TaggedStruct("Nothing", {}),
	Schema.TaggedStruct("Writing", { text: Schema.String, saving: Schema.Boolean }),
])
const NOTHING: typeof Writing.Type = { _tag: "Nothing" }

const ReviewLooksMessage = UiSchema.TaggedEnum({
	ClickedEdit: {},
	ClickedRemove: {},
	ClickedCancel: {},
	Typed: { text: Schema.String },
	Submitted: {},
	Saved: { reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	box: {
		display: "flex",
		flexDirection: "column",
		gap: 10,
		padding: 16,
		borderRadius: 10,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	head: { display: "flex", alignItems: "center", gap: 8, minHeight: 32 },
	title: { margin: 0, flexGrow: 1, fontSize: font.base, fontWeight: 500, color: color.fg },
	note: { margin: 0, fontSize: font.base, color: color.muted },
	text: {
		margin: 0,
		maxBlockSize: 200,
		overflow: "auto",
		fontSize: font.base,
		color: color.fg,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	form: { display: "flex", flexDirection: "column", gap: 8 },
	ends: { display: "flex", gap: 8 },
})

const TITLE = "What to look for in review"

export const ProjectReviewLooks = Html.component({
	name: "ProjectReviewLooks",
	props: Schema.Struct({ project: Schema.String, archived: Schema.Boolean }),
	model: Schema.Struct({ writing: Writing, error: Schema.NullOr(Schema.String) }),
	message: ReviewLooksMessage,
	queries: { detail: { query: ProjectGet, args: ({ props }) => ({ id: props.project }) } },
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({
		...model,
		writing: model.writing._tag === "Writing" ? { ...model.writing, saving: false } : model.writing,
	}),
}).make({
	init: () => ({ writing: NOTHING, error: null }),
	update: ($, message) => {
		const kept = Option.getOrNull(AsyncResult.value($.queries.detail))?.project.review_looks ?? null
		const { writing } = $.model
		const set = (to: string | null) =>
			EditProject.make({ id: $.props.project, field: "review_looks", was: kept, to }).pipe(
				settledAs((reason) => ReviewLooksMessage.Saved({ reason })),
			)
		return ReviewLooksMessage.match(message, {
			ClickedEdit: () =>
				$.evolve({ writing: { _tag: "Writing", text: kept ?? "", saving: false }, error: null }),
			ClickedRemove: () => $.evolve({ error: null }).run(set(null)),
			ClickedCancel: () => $.evolve({ writing: NOTHING, error: null }),
			Typed: ({ text }) =>
				writing._tag === "Nothing" ? $.model : $.evolve({ writing: { ...writing, text } }),
			Submitted: () => {
				if (writing._tag === "Nothing" || writing.saving) {
					return $.model
				}
				const text = writing.text.trim()
				return $.evolve({ writing: { ...writing, saving: true }, error: null }).run(
					set(text === "" ? null : text),
				)
			},
			// refused, what was written stays to send again
			Saved: ({ reason }) =>
				reason === null || writing._tag === "Nothing"
					? $.evolve({ writing: NOTHING, error: reason })
					: $.evolve({ writing: { ...writing, saving: false }, error: reason }),
		})
	},
	view: (h, model) => {
		const detail = Option.getOrNull(AsyncResult.value(h.queries.detail))
		if (detail === null) {
			return h.div
		}
		const { archived } = h.props
		const { writing } = model
		const kept = detail.project.review_looks ?? null
		const wrong =
			model.error === null ? null : InlineNotice(h, { tone: "danger", text: model.error })
		if (writing._tag === "Nothing" && kept === null) {
			return h.div.children(
				!archived &&
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", ReviewLooksMessage.ClickedEdit())
						.children("Say what to look for in review"),
				wrong,
			)
		}
		return h.section
			.attrs({ "aria-labelledby": "review-looks-heading", ...sx(styles.box) })
			.children(
				h.div
					.attrs(sx(styles.head))
					.children(
						h.h2.attrs({ id: "review-looks-heading", ...sx(styles.title) }).children(TITLE),
						writing._tag === "Nothing" &&
							!archived && [
								Button(h, { size: "sm", emphasis: "ghost" })
									.attr("aria-label", "Edit what to look for in review")
									.on("click", ReviewLooksMessage.ClickedEdit())
									.children("Edit"),
								Button(h, { size: "sm", emphasis: "ghost" })
									.attr("aria-label", "Remove what to look for in review")
									.on("click", ReviewLooksMessage.ClickedRemove())
									.children("Remove"),
							],
					),
				h.p
					.attrs(sx(styles.note))
					.children(
						"Given to the agent that reviews a session's changes, when someone presses Review on them.",
					),
				writing._tag === "Writing"
					? h.form
							.attrs(sx(styles.form))
							.on("submit", ReviewLooksMessage.Submitted(), { preventDefault: true })
							.children(
								Textarea(h)
									.attrs({
										"aria-label": TITLE,
										placeholder: "Every query is limited. No password is logged.",
										rows: "5",
										maxlength: String(REVIEW_LOOKS_MOST),
									})
									.value(writing.text)
									.on("input", ({ value }) => ReviewLooksMessage.Typed({ text: value })),
								h.div
									.attrs(sx(styles.ends))
									.children(
										Button(h, { size: "sm", tone: "accent", type: "submit" })
											.disabled(writing.saving)
											.children("Save"),
										Button(h, { size: "sm", emphasis: "ghost" })
											.on("click", ReviewLooksMessage.ClickedCancel())
											.children("Cancel"),
									),
							)
					: h.p.attrs(sx(styles.text)).children(kept ?? ""),
				wrong,
			)
	},
})
