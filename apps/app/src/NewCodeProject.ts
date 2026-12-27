import { repoFrom, repoName } from "@kira/board/Projects"
import { Effect, Option, Schema } from "effect"
import { Command, Component, Head, Mount, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CreateProject, failureText, CodeProjects } from "./Kira.ts"
import { CheckRepo, RepoSeen } from "./RepoCheck.ts"
import { AppRoute, codeHref } from "./routes.ts"
import { lookingOf, lookingSource, membersOnly } from "./Looking.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import * as stylex from "@stylexjs/stylex"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { stillOpen } from "./StillOpen.ts"

// New project: paste a repository's address, and kira makes a project for it.
// The address must be a GitHub repository; a project that has the address
// already is opened, not made twice.

/** Where the making of a project stands: nothing asked, GitHub being asked, or the repository not seen. */
const Check = Schema.Union([
	Schema.TaggedStruct("Idle", {}),
	Schema.TaggedStruct("Looking", { repo: Schema.String }),
	Schema.TaggedStruct("Unseen", { repo: Schema.String }),
])
const IDLE = { _tag: "Idle" } as const

const Message = UiSchema.TaggedEnum({
	Typed: { text: Schema.String },
	Submitted: {},
	/** what the check of the address saw, and the address it was of */
	Checked: { repo: Schema.String, seen: RepoSeen },
	/** made though the repository was not seen: its person said so */
	ConfirmedUnseen: {},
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
	link: { color: color.fg, textDecoration: "underline" },
	said: {
		color: color.muted,
		fontSize: font.sm,
		paddingBlockStart: space.sm,
	},
})

/**
 * The one field of the page has the caret as the page opens. Not on a touch screen, where the
 * keyboard would come up over the page.
 */
export const TakesCaret = Mount.make("NewCodeProject.TakesCaret", {}, (node: HTMLInputElement) =>
	Effect.sync(() => {
		if (node.ownerDocument.defaultView?.matchMedia("(pointer: coarse)").matches !== true) {
			node.focus({ preventScroll: true })
		}
	}).pipe(Effect.as(Component.noop)),
)

export const NewCodeProject = Html.component({
	name: "NewCodeProject",
	reads: { locale: localeSource, looking: lookingSource },
	props: Schema.Struct({}),
	model: Schema.Struct({
		typed: Schema.String,
		reason: Schema.NullOr(Schema.String),
		/** the address being looked at, or one that was not seen and waits for its person's word */
		check: Check.pipe(Schema.withDecodingDefaultKey(Effect.succeed(IDLE))),
	}),
	message: Message,
	queries: {
		projects: { query: CodeProjects, args: () => ({}) },
	},
}).make({
	init: () => ({ typed: "", reason: null, check: IDLE }),
	update: ($, message) => {
		/** The project for a repository, made now. */
		const create = (repo: string) =>
			$.evolve({ check: IDLE }).run(
				CreateProject.make({
					project: { title: repoName(repo), repo, code: true },
				}).pipe(
					Command.match({
						onSuccess: (project) => Message.Created({ id: project.id }),
						onFailure: (failure) => Message.Settled({ reason: failureText(failure) }),
					}),
				),
			)
		return Message.match(message, {
			Typed: ({ text }) => $.evolve({ typed: text, reason: null, check: IDLE }),
			Submitted: () =>
				(() => {
					const repo = repoFrom($.model.typed.trim())
					const taken =
						repo === undefined
							? undefined
							: Option.getOrUndefined(stillOpen($.queries.projects))?.find(
									(each) => each.repo !== null && each.repo.toLowerCase() === repo.toLowerCase(),
								)
					if (repo === undefined && $.model.typed.trim() === "") {
						// Enter on an empty field: said, not ignored
						return $.evolve({ reason: "Paste the repository's address first." })
					}
					if (repo === undefined || taken !== undefined || $.model.check._tag === "Looking") {
						return $.model
					}
					// GitHub is asked first, so a repository that cannot be seen is said before it is made
					return $.evolve({ check: { _tag: "Looking", repo }, reason: null }).run(
						CheckRepo.make({ repo }).pipe(Command.map((seen) => Message.Checked({ repo, seen }))),
					)
				})(),
			Checked: ({ repo, seen }) =>
				$.model.check._tag === "Looking" && $.model.check.repo === repo
					? seen === "NotSeen"
						? $.evolve({ check: { _tag: "Unseen", repo } })
						: create(repo)
					: $.model,
			ConfirmedUnseen: () =>
				$.model.check._tag === "Unseen" ? create($.model.check.repo) : $.model,
			Opened: ({ id }) =>
				$.run(
					Router.push(AppRoute, AppRoute.CodeProject({ params: { project: id } })).pipe(
						Command.asNoop,
					),
				),
			Created: ({ id }) =>
				$.run(
					Router.push(AppRoute, AppRoute.CodeProject({ params: { project: id } })).pipe(
						Command.asNoop,
					),
				),
			Settled: ({ reason }) => $.evolve({ reason }),
		})
	},
	head: () => [Head.title("New project")],
	view: (h, model) => {
		if (lookingOf(h)) {
			return membersOnly(h, "create a Code project", { href: codeHref(), label: "Back to Code" })
		}
		const address = model.typed.trim()
		const repo = address === "" ? undefined : repoFrom(address)
		const wrong = address !== "" && repo === undefined
		const taken =
			repo === undefined
				? undefined
				: Option.getOrUndefined(stillOpen(h.queries.projects))?.find(
						(each) => each.repo !== null && each.repo.toLowerCase() === repo.toLowerCase(),
					)
		const creating = h.isRunning(CreateProject)
		const busy = creating || model.check._tag === "Looking"
		return Page(
			h,
			{ trail: [{ label: "Code" }, { label: "New project" }] },
			h.div.attrs(sx(styles.column)).children(
				h.h1.attrs(sx(styles.headline)).children("New project"),
				h.form
					.attrs({ "aria-label": "New project" })
					.on("submit", Message.Submitted(), { preventDefault: true })
					.children(
						h.div.attrs(sx(styles.row)).children(
							h.input
								.onMount(TakesCaret())
								.disabled(creating)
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
								Button(h, { size: "sm", emphasis: "outline" })
									.on("click", Message.Opened({ id: taken.id }))
									.children("Open it"),
							),
						model.check._tag === "Unseen" &&
							h.div.attrs({ role: "status", ...sx(styles.said) }).children(
								h.p.children(
									`kira can't see ${model.check.repo}: it may be misspelled, or it may be private. `,
									"A private one works once GitHub is connected in ",
									h.a
										.attrs({
											href: AppRoute.SettingsSection.href({ params: { section: "github" } }),
											...sx(styles.link),
										})
										.children("Settings → GitHub"),
									". Until then a session on it fails when it first clones.",
								),
								h.p.children(
									Button(h, { size: "sm", emphasis: "outline" })
										.on("click", Message.ConfirmedUnseen())
										.children("Make the project anyway"),
									" or change the address above.",
								),
							),
						model.reason !== null && InlineNotice(h, { tone: "danger", text: model.reason }),
					),
			),
		)
	},
})
