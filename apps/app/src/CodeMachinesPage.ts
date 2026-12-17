import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { keptDrawn } from "./Drawn.ts"
import { ageOf, harnessLabel, RenameMachine, RevokeMachine } from "./Code.ts"
import { bytesWords } from "./CodeFiles.ts"
import { ArchiveConfirm, closesWhenArchived } from "./MachineTerminals.ts"
import {
	EditCode,
	failureText,
	GetMe,
	liveProjectsOf,
	Machines,
	People,
	Projects,
	TeamCodeSessions,
} from "./Kira.ts"
import type { CodeSessionListed } from "@kira/board/CodeSessions"
import type { Failure } from "./kira/Client.ts"
import { codeSessionHref } from "./routes.ts"
import { ConnectMachine } from "./CodeConnect.ts"
import { MachineSetup } from "./MachineSetup.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { nowOf, nowSource } from "./Now.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import {
	color,
	corner,
	density,
	font,
	space,
	weight,
} from "./ui/uicontext/components/tokens.stylex.ts"
import { ShowSidebarButton } from "./ui/uicontext/components/AppShell.ts"

// The machines people connected to run Code sessions on: a person's computer, or any machine or
// container that runs the connector, all the same thing here. Everyone sees every machine,
// whether it is reachable, and the sessions on it; each has an address to link. Only its owner
// renames or disconnects one.

const styles = stylex.create({
	page: {
		display: "grid",
		gridTemplateRows: "auto minmax(0, 1fr)",
		height: "100%",
		minHeight: 0,
	},
	header: {
		display: "flex",
		alignItems: "center",
		// between the hidden sidebar's button and the title, as on a page's bar
		gap: space.sm,
		height: density.header,
		paddingInline: space.xl,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
	},
	title: { margin: 0, fontSize: font.sm, fontWeight: weight.medium, color: color.fg },
	body: {
		overflow: "auto",
		paddingInline: space.xl,
		paddingBlock: space.xl,
		display: "flex",
		flexDirection: "column",
		gap: space.xl,
		maxInlineSize: 760,
		inlineSize: "100%",
		marginInline: "auto",
		boxSizing: "border-box",
	},
	card: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		padding: space.lg,
		borderRadius: corner.card,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.raised,
		scrollMarginBlockStart: space.xl,
	},
	// where there is no room for all of it, as on a phone, its tools go to a line of their own:
	// a name is never broken in two to make room for them
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm, minWidth: 0 },
	name: {
		margin: 0,
		fontSize: font.base,
		fontWeight: weight.semibold,
		color: color.fg,
		textDecoration: "none",
		whiteSpace: "nowrap",
		overflow: "hidden",
		textOverflow: "ellipsis",
		minWidth: { default: 0, "@media (pointer: coarse)": 44 },
		// a finger gets 44px to tap
		lineHeight: { default: null, "@media (pointer: coarse)": density.control },
	},
	meta: { fontSize: font.meta, color: color.muted, whiteSpace: "nowrap" },
	worktree: { minWidth: 0, overflowWrap: "anywhere", whiteSpace: "normal" },
	naming: { display: "flex", alignItems: "center", gap: space.xs, minWidth: 0 },
	grow: { flexGrow: 1 },
	end: { marginInlineStart: "auto" },
	tools: { display: "inline-flex", alignItems: "center", gap: space.sm, marginInlineStart: "auto" },
	dot: {
		inlineSize: 8,
		blockSize: 8,
		borderRadius: "50%",
		flexShrink: 0,
		backgroundColor: color.muted,
	},
	dotLive: { backgroundColor: color.success },
	sessions: {
		margin: 0,
		padding: 0,
		listStyle: "none",
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
	},
	line: { display: "flex", alignItems: "center", flexWrap: "wrap", columnGap: space.sm },
	session: {
		display: "flex",
		flexWrap: "wrap",
		columnGap: space.sm,
		alignItems: "baseline",
		alignContent: "center",
		minWidth: 0,
		minBlockSize: { default: null, "@media (pointer: coarse)": density.control },
		fontSize: font.sm,
		color: color.fg,
		textDecoration: "none",
	},
	note: { margin: 0, fontSize: font.sm, lineHeight: 1.5, color: color.muted },
	command: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		paddingInline: space.md,
		paddingBlock: space.sm,
		borderRadius: corner.control,
		backgroundColor: color.app,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
		fontSize: font.meta,
		color: color.fg,
		overflowX: "auto",
		whiteSpace: "nowrap",
	},
	error: { margin: 0, fontSize: font.sm, color: color.danger },
})

/**
 * The project a person last started a session in, by its name, while it is still here: what the
 * folder command shows. Null when they have none, and the command shows a placeholder.
 */
const lastUsed = (
	sessions: ReadonlyArray<Pick<CodeSessionListed, "owner" | "project" | "createdAt">>,
	me: string | undefined,
	projects: ReadonlyArray<{ readonly id: string; readonly title: string }>,
): string | null =>
	sessions
		.filter((each) => each.owner === me && each.project !== null)
		.toSorted((a, b) => b.createdAt - a.createdAt)
		.map((each) => projects.find((project) => project.id === each.project)?.title)
		.find((title) => title !== undefined) ?? null

/** The field a machine is renamed in: one at a time, since one machine is renamed at a time. */
const NameField = Html.ref("CodeMachines.name", "input")

const MachinesMessage = UiSchema.TaggedEnum({
	ClickedDisconnect: { id: Schema.String },
	CanceledDisconnect: {},
	ConfirmedDisconnect: { id: Schema.String },
	Disconnected: { error: Schema.NullOr(Schema.String) },
	ClickedRename: { id: Schema.String, name: Schema.String },
	TypedName: { name: Schema.String },
	CanceledRename: {},
	SubmittedName: {},
	Renamed: { error: Schema.NullOr(Schema.String) },
	ClickedArchive: { id: Schema.String },
	CanceledArchive: {},
	ConfirmedArchive: {},
	Archived: { error: Schema.NullOr(Schema.String) },
})

export const CodeMachinesPage = Html.component({
	name: "CodeMachinesPage",
	props: Schema.Struct({}),
	model: Schema.Struct({
		error: Schema.NullOr(Schema.String),
		/** the machine being renamed, and the name as typed so far */
		naming: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
		/** the session asked about before it is archived: its terminals are open */
		archiving: Schema.NullOr(Schema.String),
		/** the machine asked about before it is disconnected: its sessions stop being reachable */
		disconnecting: Schema.NullOr(Schema.String).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
	}),
	message: MachinesMessage,
	reads: { now: nowSource },
	queries: {
		me: { query: GetMe, args: () => ({}) },
		machines: { query: Machines, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		sessions: { query: TeamCodeSessions, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
	},
})
	.make({
		init: () => ({ error: null, naming: null, archiving: null, disconnecting: null }),
		update: ($, message) => {
			const archive = (id: string) =>
				$.evolve({ error: null, archiving: null }).run(
					EditCode.make({ id, field: "archived", was: false, to: true }).pipe(
						Command.match({
							onSuccess: () => MachinesMessage.Archived({ error: null }),
							onFailure: (failure: typeof Failure.Type) =>
								MachinesMessage.Archived({ error: failureText(failure) }),
						}),
					),
				)
			return MachinesMessage.match(message, {
				ClickedArchive: ({ id }) => {
					const asked = Option.getOrElse(
						AsyncResult.value($.queries.sessions),
						(): ReadonlyArray<CodeSessionListed> => [],
					).find((each) => each.id === id)
					return asked !== undefined && closesWhenArchived(asked)
						? $.evolve({ error: null, archiving: id })
						: archive(id)
				},
				CanceledArchive: () => $.evolve({ archiving: null }),
				ConfirmedArchive: () => ($.model.archiving === null ? $.model : archive($.model.archiving)),
				Archived: ({ error }) => $.evolve({ error }),
				ClickedDisconnect: ({ id }) => $.evolve({ error: null, disconnecting: id }),
				CanceledDisconnect: () => $.evolve({ disconnecting: null }),
				ConfirmedDisconnect: ({ id }) =>
					$.evolve({ error: null, disconnecting: null }).run(
						RevokeMachine.make({ id }).pipe(
							Command.match({
								onSuccess: () => MachinesMessage.Disconnected({ error: null }),
								onFailure: (failure: typeof Failure.Type) =>
									MachinesMessage.Disconnected({ error: failureText(failure) }),
							}),
						),
					),
				Disconnected: ({ error }) => $.evolve({ error }),
				// the field that opens takes the caret, every time it opens: the `autofocus` attribute
				// is honoured once for a page, so a second rename typed into nothing
				ClickedRename: ({ id, name }) =>
					$.evolve({ error: null, naming: { id, name } }).run(
						HtmlCommand.focus(NameField, () => Component.noop),
					),
				TypedName: ({ name }) =>
					$.evolve({ naming: (naming) => (naming === null ? null : { ...naming, name }) }),
				CanceledRename: () => $.evolve({ naming: null }),
				SubmittedName: () => {
					const naming = $.model.naming
					const name = naming?.name.trim() ?? ""
					// nothing typed is no name: the field stays for another
					if (naming === null || name === "") {
						return $.model
					}
					return $.evolve({ naming: null, error: null }).run(
						RenameMachine.make({ id: naming.id, name }).pipe(
							Command.match({
								onSuccess: () => MachinesMessage.Renamed({ error: null }),
								onFailure: (failure: typeof Failure.Type) =>
									MachinesMessage.Renamed({ error: failureText(failure) }),
							}),
						),
					)
				},
				Renamed: ({ error }) => $.evolve({ error }),
			})
		},
		head: () => [Head.title("Machines")],
		view: keptDrawn((h, model) => {
			const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
			const machines = Option.getOrElse(AsyncResult.value(h.queries.machines), () => [])
			const people = Option.getOrElse(AsyncResult.value(h.queries.people), () => [])
			const sessions = Option.getOrElse(AsyncResult.value(h.queries.sessions), () => [])
			const now = nowOf(h)
			return h.div.attrs(sx(styles.page)).children(
				// the hidden sidebar comes back from the row's start, as a page's bar has it
				h.header
					.attrs(sx(styles.header))
					.children(ShowSidebarButton(h), h.h1.attrs(sx(styles.title)).children("Machines")),
				h.div.attrs(sx(styles.body)).children(
					model.error !== null && h.p.attrs(sx(styles.error)).children(model.error),
					h.p
						.attrs(sx(styles.note))
						.children(
							"Everyone in this workspace can watch the sessions on a connected machine. Only its owner can message them.",
						),
					// said once the list is read, not while it loads
					AsyncResult.isSuccess(h.queries.machines) &&
						machines.length === 0 &&
						h.p
							.attrs(sx(styles.note))
							.children(
								"No machine is connected yet. Connect this computer, or any machine or container that runs the kira connector (the small program that links a machine to kira), to run Code sessions there on the coding tools signed in on it.",
							),
					machines.map((machine) => {
						const up = machine.online
						const owner = people.find((each) => each.email === machine.owner)
						const here = sessions.filter((each) => each.machine === machine.id && !each.archived)
						return h.section
							.key(machine.id)
							.attrs({ id: machine.id, "aria-label": machine.name, ...sx(styles.card) })
							.children(
								h.div.attrs(sx(styles.row)).children(
									h.span.attrs({
										role: "img",
										"aria-label": up ? "Online" : "Offline",
										...sx(styles.dot, up && styles.dotLive),
									}),
									model.naming?.id === machine.id
										? h.form
												.attrs(sx(styles.naming))
												.on("submit", () => MachinesMessage.SubmittedName())
												.children(
													Input(h, { size: "sm" })
														.attrs({
															type: "text",
															name: "machine-name",
															"aria-label": `Name of ${machine.name}`,
															autocomplete: "off",
															maxlength: "80",
														})
														.ref(NameField)
														.value(model.naming.name)
														.on("input", ({ value }) => MachinesMessage.TypedName({ name: value })),
													Button(h, { size: "sm", type: "submit" }).children("Save"),
													Button(h, { size: "sm", emphasis: "ghost" })
														.on("click", MachinesMessage.CanceledRename())
														.children("Cancel"),
												)
										: h.a
												.attrs({ href: `#${machine.id}`, ...sx(styles.name) })
												.children(machine.name),
									h.span
										.attrs(sx(styles.meta))
										.children(
											`${owner?.name ?? machine.owner} · ${up ? "online" : machine.lastSeenAt === null ? "never seen" : now === null ? "offline" : `seen ${ageOf(machine.lastSeenAt, now)} ago`}`,
										),
									// its owner's tools, kept together: they go to the next line as one
									machine.owner === me?.email &&
										h.span.attrs(sx(styles.tools)).children(
											model.naming?.id !== machine.id &&
												Button(h, { size: "sm", emphasis: "ghost" })
													.on(
														"click",
														MachinesMessage.ClickedRename({ id: machine.id, name: machine.name }),
													)
													.children("Rename"),
											model.disconnecting === machine.id
												? h.span.attrs(sx(styles.tools)).children(
														h.span
															.attrs({ role: "status", ...sx(styles.meta) })
															.children(
																"Its sessions stop being reachable, and the machine must be connected again to run more.",
															),
														Button(h, { size: "sm", tone: "danger" })
															.on("click", MachinesMessage.ConfirmedDisconnect({ id: machine.id }))
															.children("Disconnect"),
														Button(h, { size: "sm", emphasis: "ghost" })
															.on("click", MachinesMessage.CanceledDisconnect())
															.children("Keep"),
													)
												: Button(h, { size: "sm" })
														.on("click", MachinesMessage.ClickedDisconnect({ id: machine.id }))
														.children("Disconnect"),
										),
								),
								// its owner's alone, and read from the machine: only while it is there to answer
								machine.owner === me?.email &&
									up &&
									MachineSetup(h, {
										key: `setup:${machine.id}`,
										props: { id: machine.id },
									}),
								here.length === 0
									? h.p.attrs(sx(styles.note)).children("No sessions here.")
									: h.ul.attrs(sx(styles.sessions)).children(
											here.map((session) =>
												h.li
													.key(session.id)
													.attrs(sx(styles.line))
													.children(
														h.a
															.attrs({ href: codeSessionHref(session.id), ...sx(styles.session) })
															.children(
																session.title || "Session",
																h.span
																	.attrs(sx(styles.meta))
																	.children(
																		`${harnessLabel(session.harness)} · ${ageOf(session.updatedAt, now)}`,
																	),
															),
														session.place?._tag === "Worktree" &&
															h.span
																.attrs(sx(styles.meta, styles.worktree))
																.children(
																	`Folder for ${session.place.branch}${session.place.size === undefined ? "" : `, ${bytesWords(session.place.size)}`}`,
																),
														// it saves the work and removes the worktree, so its owner gets the space back
														session.owner === me?.email &&
															Button(h, { size: "sm", emphasis: "ghost", style: styles.end })
																.attrs({ "aria-label": `Archive ${session.title || "session"}` })
																.on("click", MachinesMessage.ClickedArchive({ id: session.id }))
																.children("Archive"),
													),
											),
										),
							)
					}),
					ArchiveConfirm(h, {
						session: sessions.find((each) => each.id === model.archiving),
						machines,
						onCancel: MachinesMessage.CanceledArchive(),
						onConfirm: MachinesMessage.ConfirmedArchive(),
					}),
					ConnectMachine(h, {
						key: "connect",
						// the project the reader last started a session in, when it is still here; else a
						// placeholder. Never just the newest project: that is anyone's, a test one say
						props: { folderFor: lastUsed(sessions, me?.email, liveProjectsOf(h.queries.projects)) },
					}),
				),
			)
		}),
	})
	.pipe(Component.provide(RevokeMachine.layer), Component.provide(RenameMachine.layer))
