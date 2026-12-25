import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { appNameOf, WORKSPACE } from "@kira/board/Connections"
import type { Connection } from "@kira/board/Connections"
import {
	isServerName,
	machineServers,
	notOnMachines,
	ProjectServer,
	ProjectServers,
	ServerTried,
	SERVERS_MOST,
	toolServersIn,
	toolServersText,
} from "@kira/board/ToolServers"
import { hostedUse, digestOfUse } from "@kira/board/ProjectTools"
import { hasRole } from "@kira/board/People"
import { mineOf } from "./CodeStart.ts"
import {
	AllowProjectTools,
	ConnectionsOf,
	EditProject,
	GetMe,
	Machines,
	nameOf,
	People,
	peopleOf,
	ProjectGet,
} from "./Kira.ts"
import { settledAs } from "./kira/Edits.ts"
import { ArrangeMachine } from "./MachineSetup.ts"
import { plural } from "./Plural.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { FormField, Input, Select, Textarea } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { Switch } from "./ui/uicontext/components/Switch.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// The tool servers a project gives its coding sessions, on the project's page: the workspace's own
// connections, and programs that run on a person's machine. What is shown names the variables that
// hold secrets on a machine, never a value: kira has none to show. One is tried on a machine of the
// reader's, by that machine, once its owner allowed it there.

const Draft = Schema.Struct({
	/** the entry being changed, by its place; null for a new one */
	at: Schema.NullOr(Schema.Int),
	kind: Schema.Literals(["Connection", "Program"]),
	connection: Schema.String,
	name: Schema.String,
	command: Schema.String,
	args: Schema.String,
	values: Schema.String,
})
type Draft = typeof Draft.Type
const EMPTY: Draft = {
	at: null,
	kind: "Program",
	connection: "",
	name: "",
	command: "",
	args: "",
	values: "",
}

/** What trying a server on a machine came to: which, where, and what it said. */
const Trial = Schema.Union([
	Schema.TaggedStruct("None", {}),
	Schema.TaggedStruct("Trying", { at: Schema.Int }),
	Schema.TaggedStruct("Tried", { at: Schema.Int, machine: Schema.String, result: ServerTried }),
	Schema.TaggedStruct("NotTried", { at: Schema.Int, why: Schema.String }),
])
const NONE: typeof Trial.Type = { _tag: "None" }

const linesOf = (text: string): ReadonlyArray<string> =>
	text.split("\n").flatMap((line) => (line.trim() === "" ? [] : [line.trim()]))

const isServer = Schema.is(ProjectServer)
const isList = Schema.is(ProjectServers)

/** The entry a draft makes, or what is wrong with it, in words. */
const serverFrom = (draft: Draft, on: boolean): ProjectServer | string => {
	if (draft.kind === "Connection") {
		const values = linesOf(draft.values).map((line) => {
			const at = line.indexOf(":")
			return { header: line.slice(0, Math.max(0, at)).trim(), from: line.slice(at + 1).trim() }
		})
		const server = { _tag: "Connection", connection: draft.connection, values, on } as const
		return draft.connection === ""
			? "Pick a connection."
			: isServer(server)
				? server
				: "Write each header as Name: VARIABLE, with the name of a variable and not the secret itself."
	}
	const values = linesOf(draft.values).map((line) => {
		const [name = "", from = name] = line.split("=")
		return { name: name.trim(), from: from.trim() }
	})
	const server = {
		_tag: "Program",
		name: draft.name.trim(),
		command: draft.command.trim(),
		args: linesOf(draft.args),
		values,
		on,
	} as const
	if (!isServerName(server.name)) {
		return "A name has small letters, digits, - and _, and isn't “kira”."
	}
	if (server.command === "") {
		return "Say which program to run."
	}
	return isServer(server)
		? server
		: "Name one variable on each line, like DATABASE_URL, or DATABASE_URL=SHOP_DB to read it from another. Never the secret itself."
}

const draftOf = (server: ProjectServer, at: number): Draft =>
	server._tag === "Connection"
		? {
				...EMPTY,
				at,
				kind: "Connection",
				connection: server.connection,
				values: server.values.map(({ header, from }) => `${header}: ${from}`).join("\n"),
			}
		: {
				...EMPTY,
				at,
				name: server.name,
				command: server.command,
				args: server.args.join("\n"),
				values: server.values
					.map(({ name, from }) => (name === from ? name : `${name}=${from}`))
					.join("\n"),
			}

const Message = UiSchema.TaggedEnum({
	ClickedAdd: { kind: Schema.Literals(["Connection", "Program"]) },
	ClickedEdit: { at: Schema.Int },
	ClickedRemove: { at: Schema.Int },
	Switched: { at: Schema.Int, on: Schema.Boolean },
	Typed: { draft: Draft },
	Submitted: {},
	Canceled: {},
	/** a yes to a connection in cloud sessions, or that yes taken back */
	ClickedAllow: { connection: Schema.String, digest: Schema.NullOr(Schema.String) },
	Saved: { reason: Schema.NullOr(Schema.String) },
	ClickedTry: { at: Schema.Int, machine: Schema.String, name: Schema.String },
	Tried: { at: Schema.Int, machine: Schema.String, result: ServerTried },
	NotTried: { at: Schema.Int, why: Schema.String },
})

const styles = stylex.create({
	box: {
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		padding: space.lg,
		borderRadius: 10,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		minWidth: 0,
	},
	title: { margin: 0, fontSize: font.base, fontWeight: 500, color: color.fg },
	note: { margin: 0, fontSize: font.sm, color: color.muted, overflowWrap: "anywhere" },
	list: { listStyle: "none", margin: 0, padding: 0, display: "grid", gap: space.lg },
	row: { display: "flex", flexDirection: "column", gap: space.xs, minWidth: 0 },
	line: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: space.sm, minWidth: 0 },
	name: { flexGrow: 1, fontSize: font.base, color: color.fg, overflowWrap: "anywhere" },
	code: {
		fontFamily: family.mono,
		fontSize: font.sm,
		color: color.muted,
		overflowWrap: "anywhere",
	},
	form: { display: "flex", flexDirection: "column", gap: space.md },
})

const hostOf = (address: string): string => URL.parse(address)?.hostname ?? address

const wordsOf = (server: ProjectServer, connections: ReadonlyArray<Connection>) => {
	if (server._tag === "Program") {
		return {
			name: server.name,
			does: [server.command, ...server.args].join(" "),
			values: server.values.map(({ name, from }) =>
				name === from ? name : `${name} from ${from}`,
			),
		}
	}
	const found = connections.find(({ id }) => id === server.connection)
	return {
		name: found === undefined ? "A connection that is gone" : appNameOf(found),
		does: found?.server ?? "",
		values: server.values.map(({ header, from }) => `${header} from ${from}`),
	}
}

/** Who says yes to a connection in cloud sessions, in words. */
const answersFor = (
	{ ownAccount, signedInBy }: Connection,
	everyone: ReturnType<typeof peopleOf>,
): string =>
	ownAccount === null
		? signedInBy === null
			? "an admin"
			: `${nameOf(everyone, signedInBy)} or an admin`
		: nameOf(everyone, ownAccount)

const triedWords = (result: ServerTried, machine: string): string => {
	switch (result._tag) {
		case "Lists":
			return result.tools.length === 0
				? `It answered on ${machine}, and has no tools.`
				: `It answered on ${machine}, with ${plural(result.tools.length, "tool")}: ${result.tools
						.map(({ name }) => name)
						.join(", ")}.`
		case "NotAllowed":
			return `Not allowed on ${machine} yet. Run \`bun connector setup\` there, read what it would do, and type yes.`
		case "Unset":
			return `${result.variables.join(", ")} ${
				result.variables.length === 1 ? "is" : "are"
			} not set on ${machine}, where the connector runs. Set ${
				result.variables.length === 1 ? "it" : "them"
			} there and start the connector again.`
		case "Failed":
			return `It could not be used on ${machine}. ${result.detail}`
	}
}

export const ProjectTools = Html.component({
	name: "ProjectTools",
	props: Schema.Struct({ project: Schema.String, archived: Schema.Boolean }),
	model: Schema.Struct({
		draft: Schema.NullOr(Draft),
		saving: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
		trial: Trial,
	}),
	message: Message,
	restore: (model) => ({
		...model,
		saving: false,
		trial: model.trial._tag === "Trying" ? NONE : model.trial,
	}),
	queries: {
		detail: { query: ProjectGet, args: ({ props }) => ({ id: props.project }) },
		connections: { query: ConnectionsOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		machines: { query: Machines, args: () => ({}) },
		directory: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({ draft: null, saving: false, error: null, trial: NONE }),
	update: ($, message) => {
		const stored =
			Option.getOrNull(AsyncResult.value($.queries.detail))?.project.tool_servers ?? null
		const servers = toolServersIn(stored)
		const save = (next: ReadonlyArray<ProjectServer>) =>
			isList(next)
				? $.evolve({ saving: true, error: null, trial: NONE }).run(
						EditProject.make({
							id: $.props.project,
							field: "tool_servers",
							was: stored,
							to: toolServersText(next),
						}).pipe(settledAs((reason) => Message.Saved({ reason }))),
					)
				: $.evolve({ error: "That tool server is in the list already." })
		return Message.match(message, {
			ClickedAdd: ({ kind }) => $.evolve({ draft: { ...EMPTY, kind }, error: null }),
			ClickedEdit: ({ at }) => {
				const server = servers[at]
				return server === undefined
					? $.model
					: $.evolve({ draft: draftOf(server, at), error: null })
			},
			ClickedRemove: ({ at }) => save(servers.filter((_, place) => place !== at)),
			Switched: ({ at, on }) =>
				save(servers.map((server, place) => (place === at ? { ...server, on } : server))),
			Typed: ({ draft }) => $.evolve({ draft }),
			Submitted: () => {
				const { draft, saving } = $.model
				if (draft === null || saving) {
					return $.model
				}
				const server = serverFrom(draft, draft.at === null || servers[draft.at]?.on !== false)
				return typeof server === "string"
					? $.evolve({ error: server })
					: save(
							draft.at === null
								? [...servers, server]
								: servers.map((each, place) => (place === draft.at ? server : each)),
						)
			},
			ClickedAllow: ({ connection, digest }) =>
				$.evolve({ saving: true, error: null }).run(
					AllowProjectTools.make({ id: $.props.project, connection, digest }).pipe(
						settledAs((reason) => Message.Saved({ reason })),
					),
				),
			Canceled: () => $.evolve({ draft: null, error: null }),
			// refused, what was written stays to send again
			Saved: ({ reason }) =>
				reason === null
					? $.evolve({ saving: false, draft: null })
					: $.evolve({ saving: false, error: reason }),
			ClickedTry: ({ at, machine, name }) => {
				const connections = Option.getOrElse(
					AsyncResult.value($.queries.connections),
					(): ReadonlyArray<Connection> => [],
				)
				// each as the whole list names it, which is what its owner allowed
				const place = servers
					.slice(0, at)
					.filter((server) => server.on && notOnMachines(server, connections) === null).length
				const server = machineServers(servers, connections)[place]
				return server === undefined || $.model.trial._tag === "Trying"
					? $.model
					: $.evolve({ trial: { _tag: "Trying", at } }).run(
							ArrangeMachine.make({
								id: machine,
								change: { _tag: "TestServer", project: $.props.project, server },
							}).pipe(
								Command.match({
									onSuccess: (reply) =>
										reply._tag === "Tried"
											? Message.Tried({ at, machine: name, result: reply.result })
											: Message.NotTried({
													at,
													why: "That machine gave no answer that can be read.",
												}),
									onFailure: (why: string) => Message.NotTried({ at, why }),
								}),
							),
						)
			},
			Tried: (trial) =>
				$.evolve({
					trial: { _tag: "Tried", at: trial.at, machine: trial.machine, result: trial.result },
				}),
			NotTried: ({ at, why }) => $.evolve({ trial: { _tag: "NotTried", at, why } }),
		})
	},
	view: (h, { draft, saving, error, trial }) => {
		const detail = Option.getOrNull(AsyncResult.value(h.queries.detail))
		const { archived } = h.props
		if (detail === null) {
			return h.div
		}
		const servers = toolServersIn(detail.project.tool_servers)
		if (archived && servers.length === 0) {
			return h.div
		}
		const connections = Option.getOrElse(
			AsyncResult.value(h.queries.connections),
			(): ReadonlyArray<Connection> => [],
		)
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email
		const everyone = peopleOf(h.queries.directory)
		const role = everyone.find(({ email }) => email === me)?.role ?? "member"
		const online = mineOf(h.queries).filter((machine) => machine.online)
		const free = connections.filter(
			({ id, owner, kind, state }) =>
				owner === WORKSPACE &&
				kind === "mcp" &&
				state !== "disconnected" &&
				!servers.some((server) => server._tag === "Connection" && server.connection === id),
		)
		const adds =
			!archived && draft === null && servers.length < SERVERS_MOST
				? h.div.attrs(sx(styles.line)).children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", Message.ClickedAdd({ kind: "Program" }))
							.children("Add a program as a tool server"),
						free.length > 0 &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", Message.ClickedAdd({ kind: "Connection" }))
								.children("Add a connection as a tool server"),
					)
				: false
		const wrong = error === null ? false : InlineNotice(h, { tone: "danger", text: error })
		if (servers.length === 0 && draft === null) {
			return h.div.children(adds, wrong)
		}
		return h.section.attrs({ "aria-labelledby": "tools-heading", ...sx(styles.box) }).children(
			h.h2.attrs({ id: "tools-heading", ...sx(styles.title) }).children("Tool servers"),
			h.p
				.attrs(sx(styles.note))
				.children(
					"Given to the project's coding sessions from their next start. On a person's own machine, its owner reads each one and allows it there, again when it changes, and the agent's own permissions decide about each call. In the cloud, a connection is given once whoever answers for it allows it, with the tools and permissions it has for bots; a program isn't.",
				),
			servers.length > 0 &&
				h.ul.attrs(sx(styles.list)).children(
					servers.map((server, at) => {
						const { name, does, values } = wordsOf(server, connections)
						const not = notOnMachines(server, connections)
						const connection =
							server._tag === "Connection"
								? connections.find(({ id }) => id === server.connection)
								: undefined
						const use =
							server._tag === "Connection" ? hostedUse(detail.project, connection) : "gone"
						const allows =
							!archived &&
							connection !== undefined &&
							me !== undefined &&
							(connection.ownAccount === null
								? connection.signedInBy === me || hasRole(role, "admin")
								: connection.ownAccount === me)
						const tryable = !archived && server.on && not === null ? online : []
						return h.li
							.key(`${at}:${name}`)
							.attrs({ "aria-label": name, ...sx(styles.row) })
							.children(
								h.div.attrs(sx(styles.line)).children(
									h.span.attrs(sx(styles.name)).children(name),
									...tryable.map((machine) =>
										Button(h, { size: "sm", emphasis: "ghost" })
											.key(machine.id)
											.disabled(trial._tag === "Trying")
											.attr("aria-label", `Test ${name} on ${machine.name}`)
											.on(
												"click",
												Message.ClickedTry({ at, machine: machine.id, name: machine.name }),
											)
											.children(
												trial._tag === "Trying" && trial.at === at
													? "Testing…"
													: online.length === 1
														? "Test"
														: `Test on ${machine.name}`,
											),
									),
									!archived &&
										Button(h, { size: "sm", emphasis: "ghost" })
											.attr("aria-label", `Edit ${name}`)
											.on("click", Message.ClickedEdit({ at }))
											.children("Edit"),
									!archived &&
										Button(h, { size: "sm", emphasis: "ghost" })
											.attr("aria-label", `Remove ${name}`)
											.disabled(saving)
											.on("click", Message.ClickedRemove({ at }))
											.children("Remove"),
									Switch(h, {
										key: `on:${at}`,
										checked: server.on,
										ariaLabel: `Give sessions ${name}`,
										disabled: archived || saving,
										onToggle: (on) => Message.Switched({ at, on }),
									}),
								),
								h.span.attrs(sx(styles.code)).children(does),
								values.length > 0 &&
									h.p
										.attrs(sx(styles.note))
										.children(`Read from the machine: ${values.join(", ")}.`),
								server.on &&
									connection !== undefined &&
									(use === "given" || use === "waiting" || use === "not_working") &&
									h.div.attrs(sx(styles.line)).children(
										h.p
											.attrs(sx(styles.note))
											.children(
												use === "given"
													? "Given to cloud sessions."
													: use === "not_working"
														? "Not given to cloud sessions while the connection isn't working."
														: allows
															? "Not given to cloud sessions until you allow it."
															: `Not given to cloud sessions until ${answersFor(connection, everyone)} allows it.`,
											),
										allows &&
											use !== "not_working" &&
											Button(h, { size: "sm", emphasis: "ghost" })
												.attr(
													"aria-label",
													use === "given"
														? `Stop giving ${name} to cloud sessions`
														: `Allow ${name} in cloud sessions`,
												)
												.disabled(saving)
												.on(
													"click",
													Message.ClickedAllow({
														connection: connection.id,
														digest: use === "given" ? null : digestOfUse(connection),
													}),
												)
												.children(use === "given" ? "Stop" : "Allow in the cloud"),
									),
								not === "gone" &&
									h.p
										.attrs(sx(styles.note))
										.children("Not given to any session: the connection is disconnected."),
								not === "needs_value" &&
									h.p
										.attrs(sx(styles.note))
										.children(
											"Not given to sessions on a machine: its sign-in stays with the agent service. Edit it to name a header and the variable that holds its key on the machine.",
										),
								trial._tag === "Tried" &&
									trial.at === at &&
									h.p
										.attrs({ role: "status", ...sx(styles.note) })
										.children(triedWords(trial.result, trial.machine)),
								trial._tag === "NotTried" &&
									trial.at === at &&
									InlineNotice(h, { tone: "danger", text: trial.why }),
							)
					}),
				),
			draft !== null &&
				h.form
					.attrs({ "aria-label": "Tool server", ...sx(styles.form) })
					.on("submit", Message.Submitted(), { preventDefault: true })
					.children(
						draft.kind === "Connection"
							? FormField(h, { id: "tool-connection", label: "Connection" }, (attrs) =>
									Select(h)
										.attrs({ ...attrs, disabled: draft.at === null ? undefined : "" })
										.on("change", ({ value }) =>
											Message.Typed({ draft: { ...draft, connection: value } }),
										)
										.children(
											h.option.attrs({ value: "" }).children("Pick one"),
											connections
												.filter(
													({ id }) =>
														id === draft.connection || free.some((each) => each.id === id),
												)
												.map(({ id, server }) =>
													h.option
														.key(id)
														.attrs({
															value: id,
															selected: id === draft.connection ? "" : undefined,
														})
														.children(hostOf(server)),
												),
										),
								)
							: [
									FormField(h, { id: "tool-name", label: "Name" }, (attrs) =>
										Input(h)
											.attrs({
												...attrs,
												placeholder: "database",
												autocomplete: "off",
												spellcheck: "false",
											})
											.value(draft.name)
											.on("input", ({ value }) =>
												Message.Typed({ draft: { ...draft, name: value } }),
											),
									),
									FormField(h, { id: "tool-command", label: "Program" }, (attrs) =>
										Input(h)
											.attrs({
												...attrs,
												placeholder: "npx",
												autocomplete: "off",
												spellcheck: "false",
											})
											.value(draft.command)
											.on("input", ({ value }) =>
												Message.Typed({ draft: { ...draft, command: value } }),
											),
									),
									FormField(
										h,
										{ id: "tool-args", label: "Arguments", description: "One on each line." },
										(attrs) =>
											Textarea(h)
												.attrs({ ...attrs, rows: "3", spellcheck: "false" })
												.value(draft.args)
												.on("input", ({ value }) =>
													Message.Typed({ draft: { ...draft, args: value } }),
												),
									),
								],
						FormField(
							h,
							draft.kind === "Connection"
								? {
										id: "tool-values",
										label: "Headers on a machine",
										description:
											"One on each line, as Name: VARIABLE. The variable of that machine holds the whole value. Never write the secret here.",
									}
								: {
										id: "tool-values",
										label: "Variables",
										description:
											"One name on each line, or NAME=OTHER to read it from another variable of the machine. Never write the secret here.",
									},
							(attrs) =>
								Textarea(h)
									.attrs({
										...attrs,
										rows: "2",
										spellcheck: "false",
										placeholder:
											draft.kind === "Connection" ? "Authorization: ERRORS_AUTH" : "DATABASE_URL",
									})
									.value(draft.values)
									.on("input", ({ value }) =>
										Message.Typed({ draft: { ...draft, values: value } }),
									),
						),
						h.div
							.attrs(sx(styles.line))
							.children(
								Button(h, { size: "sm", tone: "accent", type: "submit" })
									.disabled(saving)
									.children("Save"),
								Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", Message.Canceled())
									.children("Cancel"),
							),
					),
			wrong,
			adds,
		)
	},
})
