import * as stylex from "@stylexjs/stylex"
import type { CodeSessionListed } from "@kira/board/CodeSessions"
import { repoFrom, repoName } from "@kira/board/Projects"
import { reposOf } from "@kira/board/ProjectRepos"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { AppRoute, codeHref } from "./routes.ts"
import { Html } from "effect/ui/html"
import {
	CodeListed,
	CodePurge,
	EditCode,
	EditProject,
	failureText,
	GetMe,
	Machines,
	nameOf,
	People,
	peopleOf,
	ProjectGet,
	SessionPulls,
} from "./Kira.ts"
import { CodeModels } from "./CodeRun.ts"
import { NOT_A_REPO } from "./RepoCheck.ts"
import { oneLine } from "./SaveAfterPause.ts"
import { ProjectCoding } from "./ProjectCoding.ts"
import { CodeProjectFolders } from "./CodeProjectFolders.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { StartSession } from "./CodeStart.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { PersonaAvatar } from "./ui/uicontext/components/Persona.ts"
import { personaFor } from "./ui/uicontext/components/domain/Persona.ts"
import { ageOf } from "./Code.ts"
import { DISPLAY, openedBy, pullsBySession, rowOf, standingOf, wordsOf } from "./CodeRows.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import { nowOf, nowSource } from "./Now.ts"
import { WorkspaceList } from "./ui/uicontext/components/WorkspaceList.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { refusedAs, stillOpen } from "./StillOpen.ts"

// The project page: one Code project, with the field that starts a session in it, then its sessions
// (the reader's own first), then a folded list of the archived ones.

const Field = Schema.Literals(["title", "repo"])
const Draft = Schema.Struct({ text: Schema.String, was: Schema.NullOr(Schema.String) })
const Drafts = Schema.Struct({ title: Schema.NullOr(Draft), repo: Schema.NullOr(Draft) })

const Message = UiSchema.TaggedEnum({
	ToggledArchived: { open: Schema.Boolean },
	Opened: { id: Schema.String },
	ClickedDelete: { id: Schema.String },
	CanceledDelete: {},
	ConfirmedDelete: { id: Schema.String },
	ClickedRestore: { id: Schema.String },
	Restored: { said: Schema.NullOr(Schema.String) },
	Deleted: { said: Schema.NullOr(Schema.String) },
	AskedSettings: { open: Schema.Boolean },
	Typed: { field: Field, text: Schema.String, held: Schema.NullOr(Schema.String) },
	ChangedTitle: { was: Schema.String, text: Schema.String },
	ChangedRepo: { was: Schema.NullOr(Schema.String), text: Schema.String },
	/** the board has it: the field shows what the board holds again, unless more was typed since */
	Kept: {
		field: Field,
		text: Schema.String,
		was: Schema.NullOr(Schema.String),
		to: Schema.NullOr(Schema.String),
	},
	AskedArchive: {},
	KeptProject: {},
	ConfirmedArchive: {},
	ClickedRestoreProject: {},
	Archived: { said: Schema.NullOr(Schema.String) },
	Said: { said: Schema.NullOr(Schema.String) },
})

/** Deleting an archived session for good: nothing asked, asked to be sure, or on its way. */
const Deleting = Schema.Union([
	Schema.TaggedStruct("Idle", {}),
	Schema.TaggedStruct("Confirming", { id: Schema.String }),
	Schema.TaggedStruct("Purging", { id: Schema.String }),
])
const IDLE = { _tag: "Idle" } as const

/** Archiving the project: nothing asked, or asked to be sure of what it does. */
const Ending = Schema.Union([Schema.TaggedStruct("Idle", {}), Schema.TaggedStruct("Asking", {})])

const styles = stylex.create({
	body: { padding: space.lg },
	rowButton: {
		inlineSize: "100%",
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		color: "inherit",
		fontFamily: "inherit",
		fontSize: font.sm,
		textAlign: "start",
		cursor: "pointer",
	},
	head: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		paddingBlockEnd: space.md,
	},
	title: {
		fontSize: font.xl,
		fontWeight: 600,
		margin: 0,
	},
	repo: {
		color: color.muted,
		fontSize: font.sm,
		textDecorationLine: "underline",
		textUnderlineOffset: 2,
	},
	sessions: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		paddingBlockStart: space.md,
	},
	delete: {
		color: color.danger,
		fontSize: font.sm,
		paddingInline: space.sm,
	},
	row: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		paddingBlock: space.xs,
	},
	phrase: { color: color.muted, fontSize: font.sm },
	age: {
		color: color.muted,
		fontSize: font.sm,
		marginInlineStart: "auto",
	},
	listed: { paddingBlockStart: space.md },
	archived: {
		paddingBlockStart: space.md,
	},
	field: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		paddingBlockEnd: space.sm,
	},
	note: {
		color: color.muted,
		paddingBlock: space.lg,
	},
})

const recency = (one: CodeSessionListed, other: CodeSessionListed): number =>
	other.updatedAt - one.updatedAt

/** The project's own settings: its name and repository, its folders on the reader's machines, and its
 * end. What its sessions start with is ProjectCoding, as on the project's page. */
const settings = (
	h: Html.H<typeof Message.Type>,
	model: {
		readonly settings: boolean
		readonly ending: typeof Ending.Type
		readonly typed: typeof Drafts.Type
		readonly said: string | null
	},
	project: {
		readonly id: string
		readonly title: string
		readonly repo: string | null
		readonly archived: boolean
	},
) =>
	h.div.attrs(sx(styles.sessions)).children(
		model.said !== null && InlineNotice(h, { tone: "danger", text: model.said }),
		h.div.attrs(sx(styles.field)).children(
			h.label.attrs({ for: `name-${project.id}` }).children("Name"),
			Input(h, { size: "sm" })
				.attrs({ id: `name-${project.id}` })
				.value(model.typed.title?.text ?? project.title)
				.on("input", ({ value }) =>
					Message.Typed({ field: "title", text: value, held: project.title }),
				)
				.on("change", ({ value }) => Message.ChangedTitle({ was: project.title, text: value })),
		),
		h.div.attrs(sx(styles.field)).children(
			h.label.attrs({ for: `repo-${project.id}` }).children("Repository"),
			Input(h, { size: "sm" })
				.attrs({
					id: `repo-${project.id}`,
					type: "url",
					inputmode: "url",
					autocomplete: "off",
					spellcheck: "false",
					placeholder: "https://github.com/owner/repo",
				})
				.value(model.typed.repo?.text ?? project.repo ?? "")
				.on("input", ({ value }) =>
					Message.Typed({ field: "repo", text: value, held: project.repo }),
				)
				.on("change", ({ value }) => Message.ChangedRepo({ was: project.repo, text: value })),
		),
		// where a Local session of it runs, on each of their machines
		CodeProjectFolders(h, {
			key: `folders:${project.id}`,
			props: { project: project.id, repos: reposOf(project).map(({ repo }) => repo) },
		}),
		h.div
			.attrs(sx(styles.note))
			.children("On your machines: sessions use the agents and folders each machine already has."),
		// the project's end: reversible, and its sessions stay readable
		project.archived
			? h.div.children(
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", Message.ClickedRestoreProject())
						.children("Restore project"),
				)
			: model.ending._tag === "Asking"
				? h.div
						.attrs({ role: "group", "aria-label": "Archive project" })
						.children(
							h.p.children(
								"It leaves the sidebar and Code's list. Its sessions stay readable, and Restore brings it back.",
							),
							Button(h, { size: "sm", tone: "danger", emphasis: "outline" })
								.attrs({ "aria-label": "Confirm archive project" })
								.on("click", Message.ConfirmedArchive())
								.children("Archive"),
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", Message.KeptProject())
								.children("Keep"),
						)
				: h.div.children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", Message.AskedArchive())
							.children("Archive project"),
					),
	)

export const CodeProjectPage = Html.component({
	name: "CodeProjectPage",
	reads: { locale: localeSource, looking: lookingSource, now: nowSource },
	props: Schema.Struct({ project: Schema.String }),
	model: Schema.Struct({
		archivedOpen: Schema.Boolean,
		settings: Schema.Boolean,
		/** the name and the repository as typed, until each is saved */
		typed: Drafts,
		said: Schema.NullOr(Schema.String),
		/** the delete being asked or run: a session's removal can't be undone */
		deleting: Deleting.pipe(Schema.withDecodingDefaultKey(Effect.succeed(IDLE))),
		/** the project's own archive, asked before it is done */
		ending: Ending.pipe(Schema.withDecodingDefaultKey(Effect.succeed(IDLE))),
	}),
	message: Message,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		project: { query: ProjectGet, args: ({ props }) => ({ id: props.project }) },
		// whether a session's machine is up, for what a delete says it will do there
		machines: { query: Machines, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		pulls: { query: SessionPulls, args: () => ({}) },
		// what the start field waits for, and the sessions under it with it
		models: { query: CodeModels, args: () => ({}) },
		sessions: {
			query: CodeListed,
			args: ({ props }) => ({
				filter: { project: props.project, everyone: true, archived: true },
				take: 200,
			}),
		},
	},
}).make({
	init: () => ({
		archivedOpen: false,
		settings: false,
		typed: { title: null, repo: null },
		said: null,
		deleting: IDLE,
		ending: IDLE,
	}),
	update: ($, message) => {
		const kept = (field: "title" | "repo", text: string) =>
			$.evolve({
				typed: (typed) => (typed[field]?.text === text ? { ...typed, [field]: null } : typed),
				said: null,
			})
		const save = (
			field: typeof Field.Type,
			text: string,
			was: string | null,
			to: string | null,
		) => {
			if (to === was) {
				return kept(field, text)
			}
			const draft = $.model.typed[field]
			if (draft !== null && draft.was !== was) {
				const current =
					was === null ? "There is no repository now." : `The current value is “${was}”.`
				return $.evolve({
					typed: { ...$.model.typed, [field]: { text, was } },
					said: `The ${field === "title" ? "name" : "repository"} changed while you were typing. ${current} Your edit is still in the field. Change it and leave the field to save.`,
				})
			}
			return $.evolve({ said: null }).run(
				EditProject.make({ id: $.props.project, field, was, to }).pipe(
					Command.match({
						onSuccess: () => Message.Kept({ field, text, was, to }),
						onFailure: (failure) => Message.Said({ said: failureText(failure) }),
					}),
				),
			)
		}
		return Message.match(message, {
			ClickedDelete: ({ id }) =>
				$.model.deleting._tag === "Purging"
					? $.model
					: $.evolve({ deleting: { _tag: "Confirming", id } as const, said: null }),
			CanceledDelete: () =>
				$.model.deleting._tag === "Confirming" ? $.evolve({ deleting: IDLE }) : $.model,
			ConfirmedDelete: ({ id }) =>
				$.model.deleting._tag === "Confirming" && $.model.deleting.id === id
					? $.evolve({ deleting: { _tag: "Purging", id } as const, said: null }).run(
							CodePurge.make({ id }).pipe(
								Command.match({
									onSuccess: () => Message.Deleted({ said: null }),
									onFailure: (failure) => Message.Deleted({ said: failureText(failure) }),
								}),
							),
						)
					: $.model,
			Deleted: ({ said }) => $.evolve({ deleting: IDLE, said }),
			ClickedRestore: ({ id }) =>
				$.evolve({ said: null }).run(
					EditCode.make({ id, field: "archived", was: true, to: false }).pipe(
						Command.match({
							onSuccess: () => Message.Restored({ said: null }),
							onFailure: (failure) => Message.Restored({ said: failureText(failure) }),
						}),
					),
				),
			Restored: ({ said }) => $.evolve({ said }),
			AskedSettings: ({ open }) => $.evolve({ settings: open, said: null }),
			Typed: ({ field, text, held }) => {
				const draft = $.model.typed[field]
				return $.evolve({
					typed: { ...$.model.typed, [field]: { text, was: draft === null ? held : draft.was } },
				})
			},
			ChangedTitle: ({ was, text }) => {
				const to = oneLine(text)
				return to === "" ? kept("title", text) : save("title", text, was, to)
			},
			ChangedRepo: ({ was, text }) => {
				const to = text.trim() === "" ? null : repoFrom(text)
				return to === undefined ? $.evolve({ said: NOT_A_REPO }) : save("repo", text, was, to)
			},
			Kept: ({ field, text, was, to }) => {
				const draft = $.model.typed[field]
				return draft !== null && draft.text !== text && draft.was === was
					? $.evolve({ typed: { ...$.model.typed, [field]: { ...draft, was: to } } })
					: kept(field, text)
			},
			AskedArchive: () => $.evolve({ ending: { _tag: "Asking" }, said: null }),
			KeptProject: () => $.evolve({ ending: IDLE }),
			ConfirmedArchive: () =>
				$.evolve({ ending: IDLE, said: null }).run(
					EditProject.make({ id: $.props.project, field: "archived", was: false, to: true }).pipe(
						Command.match({
							onSuccess: () => Message.Archived({ said: null }),
							onFailure: (failure) => Message.Archived({ said: failureText(failure) }),
						}),
					),
				),
			// archived, it is no longer in the sidebar: the person goes to Code's own page
			Archived: ({ said }) =>
				said === null
					? $.run(Router.push(AppRoute, AppRoute.Code()).pipe(Command.asNoop))
					: $.evolve({ said }),
			ClickedRestoreProject: () =>
				$.evolve({ said: null }).run(
					EditProject.make({ id: $.props.project, field: "archived", was: true, to: false }).pipe(
						Command.match({
							onSuccess: () => Message.Said({ said: null }),
							onFailure: (failure) => Message.Said({ said: failureText(failure) }),
						}),
					),
				),
			Said: ({ said }) => $.evolve({ said }),
			ToggledArchived: ({ open }) => $.evolve({ archivedOpen: open }),
			Opened: ({ id }) =>
				$.run(Router.push(AppRoute, AppRoute.CodeSession({ params: { id } })).pipe(Command.asNoop)),
		})
	},
	head: () => [Head.title("Project")],
	view: (h, model) => {
		const me = Option.getOrUndefined(stillOpen(h.queries.me))
		const project = Option.getOrUndefined(stillOpen(h.queries.project))?.project
		if (project === undefined && refusedAs(h.queries.project, "NotFound")) {
			return NoSuchPage(h, { key: "no-such-project", props: { what: "project in Code" } })
		}
		const sessions =
			Option.getOrElse(stillOpen(h.queries.sessions), () => ({
				entries: [] as Array<CodeSessionListed>,
			})).entries ?? []
		// drawn together, once each read has answered: no row moves down as the field comes in, and
		// no project says it has no sessions before they are read
		const settled = !(
			AsyncResult.isInitial(h.queries.machines) ||
			AsyncResult.isInitial(h.queries.me) ||
			AsyncResult.isInitial(h.queries.models) ||
			AsyncResult.isInitial(h.queries.sessions)
		)
		const active = sessions.filter((each) => !each.archived).sort(recency)
		const mine = active.filter((each) => each.owner === me?.email)
		const others = active.filter((each) => each.owner !== me?.email)
		const archived = sessions.filter((each) => each.archived).sort(recency)
		const now = nowOf(h)
		const machines = Option.getOrElse(stillOpen(h.queries.machines), () => [])
		const pulls = pullsBySession(
			Option.getOrElse(
				Option.map(stillOpen(h.queries.pulls), (answer) => answer.pulls),
				() => [],
			),
		)
		const people = peopleOf(h.queries.people)
		const archivedRow = (session: CodeSessionListed) => {
			const standing = standingOf(session, session.owner !== me?.email, undefined, now)
			const theirs = session.owner !== me?.email
			return h.button
				.key(session.id)
				.attrs({
					"aria-label": `${session.title || session.id}, ${wordsOf(standing)}`,
					...sx(styles.row, styles.rowButton),
				})
				.on("click", Message.Opened({ id: session.id }))
				.children(
					h.span.children(session.title || session.id),
					h.span.attrs(sx(styles.phrase)).children(wordsOf(standing)),
					theirs &&
						PersonaAvatar(h, {
							persona: personaFor(session.owner),
							size: "xs",
							label: session.owner,
						}),
					h.span.attrs(sx(styles.age)).children(ageOf(session.updatedAt, now) ?? ""),
				)
		}
		const restoreOf = (session: CodeSessionListed) =>
			Button(h, { size: "sm", emphasis: "ghost" })
				.key(`restore:${session.id}`)
				.attrs({ "aria-label": `Restore ${session.title || session.id}` })
				.on("click", Message.ClickedRestore({ id: session.id }))
				.children("Restore")
		// a viewer reads the sessions: what starts, restores, deletes or sets one is left out
		const looking = lookingOf(h)
		const deleteOf = (session: CodeSessionListed) => {
			const label = session.title || session.id
			const { deleting } = model
			// the one being asked or run says so; every other keeps its Delete
			if (deleting._tag === "Purging" && deleting.id === session.id) {
				return h.span.attrs({ role: "status", ...sx(styles.note) }).children("Deleting…")
			}
			if (deleting._tag === "Confirming" && deleting.id === session.id) {
				return h.span.attrs(sx(styles.row)).children(
					h.span
						.attrs({ role: "status", ...sx(styles.note) })
						.children(
							session.machine === null
								? "Its chat and saved work are removed for good."
								: `Its chat and saved work are removed for good, and its machine deletes the folder and the branch made for it, with any work there that was not pushed${machines.some((each) => each.id === session.machine && !each.online) ? ", once it is back" : ""}.`,
						),
					Button(h, { size: "sm", tone: "danger", emphasis: "ghost" })
						.attrs({
							"aria-label": `Confirm delete ${label}: its chat and saved work are removed for good`,
						})
						.on("click", Message.ConfirmedDelete({ id: session.id }))
						.children("Delete for good"),
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", Message.CanceledDelete())
						.children("Keep"),
				)
			}
			return h.button
				.attrs({
					"aria-label": `Delete ${label}: its chat and saved work are removed. This can't be undone.`,
					...sx(styles.delete),
				})
				.on("click", Message.ClickedDelete({ id: session.id }))
				.children("Delete")
		}
		return Page(
			h,
			{
				trail: [{ label: "Code", href: codeHref() }, { label: project?.title ?? "Project" }],
			},
			PageColumn(
				h,
				{ style: styles.body },
				model.said !== null &&
					!model.settings &&
					InlineNotice(h, { tone: "danger", text: model.said }),
				h.div
					.attrs(sx(styles.head))
					.children(
						h.h1.attrs(sx(styles.title)).children(project?.title ?? "Project"),
						project?.repo !== null &&
							project?.repo !== undefined &&
							h.a
								.attrs({ href: project.repo, ...sx(styles.repo) })
								.children(repoName(project.repo)),
					),
				project?.archived === true &&
					h.p.attrs({ role: "status", ...sx(styles.note) }).children("This project is archived."),
				project !== undefined &&
					!project.archived &&
					!looking &&
					StartSession(h, {
						key: "start",
						props: { project: h.props.project, from: null },
						// its answer takes the person to the session, as Code's own page does
						onEmit: only({ Started: ({ id }) => Message.Opened({ id }) }),
					}),
				settled &&
					(active.length === 0
						? h.p.attrs(sx(styles.note)).children("No sessions yet.")
						: h.div.attrs(sx(styles.listed)).children(
								WorkspaceList(h, {
									key: "sessions",
									props: {
										label: "Sessions",
										groups: [
											{
												id: "sessions",
												name: "Sessions",
												workspaces: [
													...mine.map((session) =>
														rowOf(session, now, undefined, machines, pulls.get(session.id)),
													),
													...others.map((session) => {
														const owner = nameOf(people, session.owner)
														return {
															...rowOf(session, now, owner, machines, pulls.get(session.id)),
															owner,
														}
													}),
												],
												collapsed: false,
												readOnly: true,
											},
										],
										display: { ...DISPLAY, facts: [...DISPLAY.facts, "owner"] },
										agentId: "code-project",
									},
									onEmit: only({
										RequestedOpen: ({ href }) => {
											const id = openedBy(href)
											return id === undefined ? undefined : Message.Opened({ id })
										},
									}),
								}),
							)),
				settled &&
					archived.length > 0 &&
					h.div.attrs(sx(styles.archived)).children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ "aria-expanded": model.archivedOpen ? "true" : "false" })
							.on("click", Message.ToggledArchived({ open: !model.archivedOpen }))
							.children(`Archived (${archived.length})`),
						model.archivedOpen &&
							h.div.attrs(sx(styles.sessions)).children(
								archived.map((session) =>
									h.div
										.key(`archived:${session.id}`)
										.attrs(sx(styles.row))
										.children(
											archivedRow(session),
											!looking && session.owner === me?.email && restoreOf(session),
											!looking && session.owner === me?.email && deleteOf(session),
										),
								),
							),
					),
				settled &&
					project !== undefined &&
					h.div.attrs(sx(styles.archived)).children(
						ProjectCoding(h, {
							key: `coding:${project.id}`,
							props: { project: project.id, archived: project.archived || looking },
						}),
					),
				settled &&
					project !== undefined &&
					!looking &&
					h.div.attrs(sx(styles.archived)).children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ "aria-expanded": model.settings ? "true" : "false" })
							.on("click", Message.AskedSettings({ open: !model.settings }))
							.children("Settings"),
						model.settings && settings(h, model, project),
					),
			),
		)
	},
})
