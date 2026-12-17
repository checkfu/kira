import { repoFrom, repoName } from "@kira/board/Projects"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CreateProject, failureText, Projects } from "./Kira.ts"
import { AppRoute } from "../src/routes.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import * as stylex from "@stylexjs/stylex"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"

// New workspace: paste a repository's address, and kira makes a project for it.
// The address must be a GitHub repository; a project that has the address
// already is opened, not made twice.

const Message = UiSchema.TaggedEnum({
	Typed: { text: Schema.String },
	Submitted: {},
	Opened: { id: Schema.String },
	Created: { id: Schema.String },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	column: {
		paddingInline: space.lg,
		paddingBlockStart: space.xl,
		maxInlineSize: 640,
	},
	headline: {
		fontSize: font.xl,
		fontWeight: 600,
		paddingBlockEnd: space.md,
	},
	row: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
	},
	input: {
		flex: 1,
		paddingInline: space.sm,
		paddingBlock: space.xs,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 6,
		color: color.fg,
	},
	said: {
		color: color.muted,
		fontSize: font.sm,
		paddingBlockStart: space.sm,
	},
})

export const NewWorkspace = Html.component({
	name: "NewWorkspace",
	reads: { locale: localeSource },
	props: Schema.Struct({}),
	model: Schema.Struct({
		typed: Schema.String,
		reason: Schema.NullOr(Schema.String),
	}),
	message: Message,
	queries: {
		projects: { query: Projects, args: () => ({}) },
	},
}).make({
	init: () => ({ typed: "", reason: null }),
	update: ($, message) =>
		Message.match(message, {
			Typed: ({ text }) => $.evolve({ typed: text, reason: null }),
			Submitted: () =>
				(() => {
					const repo = repoFrom($.model.typed.trim())
					const taken =
						repo === undefined
							? undefined
							: Option.getOrUndefined(AsyncResult.value($.queries.projects))?.find(
									(each) => each.repo !== null && each.repo.toLowerCase() === repo.toLowerCase(),
								)
					if (repo === undefined && $.model.typed.trim() === "") {
						// Enter on an empty field: said, not ignored
						return $.evolve({ reason: "Paste the repository's address first." })
					}
					if (repo === undefined || taken !== undefined) {
						return $.model
					}
					return $.run(
						CreateProject.make({
							project: { title: repoName(repo), repo, code: true },
						}).pipe(
							Command.match({
								onSuccess: (project) => Message.Created({ id: project.id }),
								onFailure: (failure) => Message.Settled({ reason: failureText(failure) }),
							}),
						),
					)
				})(),
			Opened: ({ id }) =>
				$.run(
					Router.push(AppRoute, AppRoute.CodeWorkspace({ params: { project: id } })).pipe(
						Command.asNoop,
					),
				),
			Created: ({ id }) =>
				$.run(
					Router.push(AppRoute, AppRoute.CodeWorkspace({ params: { project: id } })).pipe(
						Command.asNoop,
					),
				),
			Settled: ({ reason }) => $.evolve({ reason }),
		}),
	head: () => [Head.title("New workspace")],
	view: (h, model) => {
		const address = model.typed.trim()
		const repo = address === "" ? undefined : repoFrom(address)
		const wrong = address !== "" && repo === undefined
		const taken =
			repo === undefined
				? undefined
				: Option.getOrUndefined(AsyncResult.value(h.queries.projects))?.find(
						(each) => each.repo !== null && each.repo.toLowerCase() === repo.toLowerCase(),
					)
		const busy = h.isRunning(CreateProject)
		return Page(
			h,
			{ trail: [{ label: "Code" }, { label: "New workspace" }] },
			h.div.attrs(sx(styles.column)).children(
				h.h1.attrs(sx(styles.headline)).children("New workspace"),
				h.form
					.attrs({ "aria-label": "New workspace" })
					.on("submit", Message.Submitted(), { preventDefault: true })
					.children(
						h.div.attrs(sx(styles.row)).children(
							h.input
								.attrs({
									type: "text",
									name: "repo",
									placeholder: "https://github.com/owner/repo",
									"aria-label": "Repository address",
									autocomplete: "off",
									...sx(styles.input),
								})
								.value(model.typed)
								.on("input", ({ value }) => Message.Typed({ text: value })),
							Button(h, { size: "sm", tone: "accent", type: "submit" })
								.disabled(wrong || taken !== undefined || busy)
								.children("Create"),
						),
						wrong &&
							h.p
								.attrs({ role: "alert", ...sx(styles.said) })
								.children("Paste a GitHub repository address, like https://github.com/owner/repo."),
						taken !== undefined &&
							h.p.attrs({ role: "status", ...sx(styles.said) }).children(
								`${taken.title} already exists. `,
								h.button
									.attrs({ type: "button" })
									.on("click", Message.Opened({ id: taken.id }))
									.children("Open it"),
							),
						model.reason !== null && InlineNotice(h, { tone: "danger", text: model.reason }),
					),
			),
		)
	},
})
