import { ConnectApp } from "./ConnectApp.ts"
import { ConnectionKey } from "./ConnectionKey.ts"
import { ConnectionSignIn } from "./ConnectionSignIn.ts"
import { unseenWritten } from "@kira/board/Approvals"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import type { Connection, FoundTool, Tool } from "@kira/board/Connections"
import { OutwardPolicy, POLICY_WORDS } from "@kira/board/Outward"
import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
	Bots,
	HostedBots,
	ConfirmTools,
	ConnectionsOf,
	DisconnectTool,
	NameTool,
	failureText,
	GetMe,
	People,
	ReconnectTool,
	SetToolPolicy,
	StartConnection,
} from "../Kira.ts"
import type { Failure } from "../kira/Client.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input, Select } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { peopleOf } from "../kira/Selectors.ts"
import { loading, part } from "./parts.ts"
import { runsAsChoices } from "../RunsAs.ts"
import { runsAsOptions } from "../RunsAsOptions.ts"
import { StandingList } from "./StandingList.ts"

// The outside servers a person gave their bots, and the tools on each. A server is checked before
// anything is listed; its tools come in only once a person confirms them, reading each one's
// description in full, with characters nobody can see written out. Each tool has the policy that
// decides its calls. The words are the server's: shown as data.

const ConnectionsMessage = UiSchema.TaggedEnum({
	PickedOwner: { value: Schema.String },
	TypedServer: { value: Schema.String },
	ToggledOutside: { on: Schema.Boolean },
	ToggledOwn: { on: Schema.Boolean },
	ClickedConnect: { owner: Schema.String, me: Schema.NullOr(Schema.String) },
	ToggledTool: { connection: Schema.String, tool: Schema.String, on: Schema.Boolean },
	/** what is typed to narrow a long list of found tools */
	TypedFilter: { connection: Schema.String, value: Schema.String },
	ClickedConfirm: { connection: Schema.String, was: Schema.String },
	TypedToolName: { connection: Schema.String, value: Schema.String },
	ClickedNameTool: { connection: Schema.String },
	PickedPolicy: {
		connection: Schema.String,
		tool: Schema.String,
		was: OutwardPolicy,
		to: OutwardPolicy,
	},
	ClickedReconnect: { connection: Schema.String },
	ClickedDisconnect: { connection: Schema.String, server: Schema.String },
	/** one was disconnected: it leaves the list, and the page says so */
	Disconnected: { server: Schema.String },
	Settled: { error: Schema.NullOr(Schema.String), connected: Schema.Boolean },
	/** a typed tool name was checked: confirmed, or why not; the name is kept until it is confirmed */
	ToolNamed: { connection: Schema.String, error: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	form: {
		display: "flex",
		flexDirection: "column",
		gap: 12,
		padding: 16,
		marginBlockEnd: 24,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		backgroundColor: color.panel,
	},
	title: { margin: 0, fontSize: font.base, fontWeight: 600, color: color.fg },
	warn: { margin: 0, fontSize: font.base, color: color.muted, lineHeight: 1.5 },
	// what is true of the card as a whole, small, under its buttons
	hint: { margin: 0, fontSize: font.sm, color: color.faint, lineHeight: 1.5 },
	card: {
		display: "flex",
		flexDirection: "column",
		gap: 10,
		padding: 16,
		marginBlockEnd: 12,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
	},
	head: { display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 },
	server: { fontSize: font.base, fontWeight: 600, color: color.fg, overflowWrap: "anywhere" },
	state: { fontSize: font.base, color: color.muted, flexShrink: 0 },
	// a long list scrolls, and a person narrows it
	scrolled: {
		maxBlockSize: 360,
		overflowY: "auto",
		padding: 12,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
	},
	tools: {
		display: "flex",
		flexDirection: "column",
		gap: 8,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	// a tool's words have room to read, and its control goes under them where there is none
	tool: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "flex-start",
		justifyContent: "space-between",
		gap: 12,
	},
	toolText: { display: "flex", flexDirection: "column", gap: 2, flex: "1 1 14rem", minWidth: 0 },
	// the one choice for a tool: as wide as its words, beside them where there is room
	policy: { flex: "0 1 16rem", minWidth: 0 },
	// what a card holds in one block (a key, a check): its parts with room between them
	stack: { display: "flex", flexDirection: "column", gap: 8 },
	toolName: { fontSize: font.base, fontWeight: 500, color: color.fg },
	described: {
		fontSize: font.base,
		color: color.muted,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	actions: { display: "flex", justifyContent: "flex-end", gap: 8 },
})

const STATE_WORDS: Readonly<Record<Connection["state"], string>> = {
	checking: "Checking",
	working: "Working",
	broken: "Broken",
	disconnected: "Disconnected",
}

/** Whether a server can change things, said plainly where its tools are read: from what each tool says of itself. */
export const writeWords = (tools: ReadonlyArray<{ readonly readOnly: boolean }>): string => {
	const writes = tools.filter((tool) => !tool.readOnly).length
	return tools.length === 0
		? ""
		: writes === 0
			? "It only reads: none of its tools changes anything."
			: `It can change things: ${writes} of its ${tools.length} tools may send, post, change or delete. Each asks first until you let it run.`
}

/** A tool's name and what it says it does, in full, with what can't be seen written out. */
const toolWords = <M>(h: Html.H<M>, tool: FoundTool | Tool) =>
	h.div
		.attrs(sx(styles.toolText))
		.children(
			h.span
				.attrs(sx(styles.toolName))
				.children(`${unseenWritten(tool.name)}${tool.readOnly ? " · only reads" : ""}`),
			h.span.attrs(sx(styles.described)).children(unseenWritten(tool.description)),
		)

const settled = Command.match({
	onSuccess: () => ConnectionsMessage.Settled({ error: null, connected: false }),
	onFailure: (failure: typeof Failure.Type) =>
		ConnectionsMessage.Settled({ error: failureText(failure), connected: false }),
})

export const Connections = Html.component({
	name: "BotConnections",
	reads: { locale: localeSource },
	model: Schema.Struct({
		owner: Schema.String,
		server: Schema.String,
		bringsOutside: Schema.Boolean,
		/** whether it is the person's own account: their mailbox, their calendar */
		own: Schema.Boolean,
		/** the found tools a person left out, by connection */
		leftOut: Schema.Record(Schema.String, Schema.Array(Schema.String)),
		/** what narrows a long list of found tools, by connection */
		filter: Schema.Record(Schema.String, Schema.String),
		/** the name of a tool a person is typing, by connection */
		named: Schema.Record(Schema.String, Schema.String),
		/** what was last asked about a connection: on its way, or why it did not happen */
		asked: Asked,
	}),
	message: ConnectionsMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		me: { query: GetMe, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		connections: { query: ConnectionsOf, args: () => ({}) },
		// the bots made here, to name each as the automation builder does
		hosted: { query: HostedBots, args: () => ({}) },
	},
}).make({
	init: () => ({
		owner: "",
		server: "",
		bringsOutside: true,
		own: false,
		leftOut: {},
		filter: {},
		named: {},
		asked: IDLE,
	}),
	head: () => [Head.title("Tools from other apps")],
	update: ($, message) =>
		ConnectionsMessage.match(message, {
			PickedOwner: ({ value }) => $.evolve({ owner: value }),
			TypedServer: ({ value }) => $.evolve({ server: value }),
			ToggledOutside: ({ on }) => $.evolve({ bringsOutside: on }),
			ToggledOwn: ({ on }) => $.evolve({ own: on }),
			ClickedConnect: ({ owner, me }) =>
				isBusy($.model.asked) || owner === "" || $.model.server.trim() === ""
					? $.model
					: $.evolve({ asked: BUSY }).run(
							StartConnection.make({
								owner,
								server: $.model.server.trim(),
								bringsOutside: $.model.bringsOutside,
								ownAccount: $.model.own ? me : null,
							}).pipe(
								Command.match({
									onSuccess: () => ConnectionsMessage.Settled({ error: null, connected: true }),
									onFailure: (failure: typeof Failure.Type) =>
										ConnectionsMessage.Settled({ error: failureText(failure), connected: false }),
								}),
							),
						),
			ToggledTool: ({ connection, tool, on }) => {
				const out = ($.model.leftOut[connection] ?? []).filter((name) => name !== tool)
				return $.evolve({
					leftOut: { ...$.model.leftOut, [connection]: on ? out : [...out, tool] },
				})
			},
			ClickedConfirm: ({ connection, was }) => {
				const found =
					Option.getOrUndefined(AsyncResult.value($.queries.connections))?.find(
						(each) => each.id === connection,
					)?.found ?? []
				const out = new Set($.model.leftOut[connection] ?? [])
				return $.evolve({ asked: BUSY }).run(
					ConfirmTools.make({
						id: connection,
						was,
						tools: found.map((tool) => tool.name).filter((name) => !out.has(name)),
					}).pipe(settled),
				)
			},
			TypedFilter: ({ connection, value }) =>
				$.evolve({ filter: { ...$.model.filter, [connection]: value } }),
			TypedToolName: ({ connection, value }) =>
				$.evolve({ named: { ...$.model.named, [connection]: value } }),
			ClickedNameTool: ({ connection }) => {
				const tool = ($.model.named[connection] ?? "").trim()
				return isBusy($.model.asked) || tool === ""
					? $.model
					: // the name stays where it was typed until the tool is confirmed: a check that fails is tried again
						$.evolve({ asked: BUSY }).run(
							NameTool.make({ id: connection, tool }).pipe(
								Command.match({
									onSuccess: () => ConnectionsMessage.ToolNamed({ connection, error: null }),
									onFailure: (failure: typeof Failure.Type) =>
										ConnectionsMessage.ToolNamed({ connection, error: failureText(failure) }),
								}),
							),
						)
			},
			ToolNamed: ({ connection, error }) =>
				error === null
					? $.evolve({
							asked: ended(null),
							named: Object.fromEntries(
								Object.entries($.model.named).filter(([id]) => id !== connection),
							),
						})
					: $.evolve({ asked: ended(error) }),
			PickedPolicy: ({ connection, tool, was, to }) =>
				was === to
					? $.model
					: $.evolve({ asked: BUSY }).run(
							SetToolPolicy.make({ connection, tool, was, to }).pipe(settled),
						),
			ClickedReconnect: ({ connection }) =>
				$.evolve({ asked: BUSY }).run(ReconnectTool.make({ id: connection }).pipe(settled)),
			ClickedDisconnect: ({ connection, server }) =>
				$.evolve({ asked: BUSY }).run(
					DisconnectTool.make({ id: connection }).pipe(
						Command.match({
							onSuccess: () => ConnectionsMessage.Disconnected({ server }),
							onFailure: (failure: typeof Failure.Type) =>
								ConnectionsMessage.Settled({ error: failureText(failure), connected: false }),
						}),
					),
				),
			// its key is gone from the agent service with it: it comes back only by connecting again
			Disconnected: ({ server }) =>
				$.evolve({ asked: ended(null) }).send(
					ToastProvider,
					showToast({
						id: "bot-connections:disconnected",
						title: `Disconnected ${server}. Its key is gone with it: connect it again to use it.`,
						variant: "success",
					}),
				),
			Settled: ({ error, connected }) =>
				connected
					? $.evolve({ asked: ended(error), server: "" })
					: $.evolve({ asked: ended(error) }),
		}),
	view: (h, model) => {
		const busy = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const bots = Option.getOrElse(AsyncResult.value(h.queries.bots), () => [])
		const mine = bots.filter((bot) => bot.owner === me?.email && bot.connected)
		const nameOfOwner = (owner: string) =>
			owner === "workspace"
				? "The workspace"
				: (bots.find((bot) => bot.id === owner)?.client ?? "A bot")
		// a disconnected one is gone, and its key with it: the list is what can still be used
		const connections = Option.getOrUndefined(AsyncResult.value(h.queries.connections))?.filter(
			(each) => each.state !== "disconnected",
		)
		const people = peopleOf(h.queries.people)
		/** Whose own account it is, as the card says it: yours, or theirs by name. */
		const ownWords = (ownAccount: string) =>
			ownAccount === me?.email
				? " · your own account"
				: ` · ${people.find((person) => person.email === ownAccount)?.name ?? "someone else"}'s own account`
		const owner = model.owner === "" ? (mine[0]?.id ?? "") : model.owner
		// named and grouped as the automation builder's "Runs as" is: its own bots, then connected apps by their day
		const ownChoices = runsAsChoices(
			mine,
			Option.getOrElse(AsyncResult.value(h.queries.hosted), () => []),
		)
		const form = h.form
			.attrs({ "aria-label": "Connect a server", ...sx(styles.form) })
			.on("submit", ConnectionsMessage.ClickedConnect({ owner, me: me?.email ?? null }))
			.children(
				h.h2.attrs(sx(styles.title)).children("Connect a server"),
				h.p
					.attrs(sx(styles.warn))
					.children(
						"Calendars, inboxes and trackers carry text written by people outside Kira. Connecting a server to a bot shares its tools with everyone who can talk to that bot.",
					),
				mine.length === 0
					? h.p
							.attrs(sx(styles.warn))
							.children("Connect or make a bot first: a server is given to a bot.")
					: FormField(h, { id: "connection-owner", label: "Bot" }, (attrs) =>
							Select(h, { size: "sm" })
								.attrs(attrs)
								.value(owner)
								.on("change", ({ value }) => ConnectionsMessage.PickedOwner({ value }))
								.children(runsAsOptions(h, ownChoices, owner)),
						),
				FormField(h, { id: "connection-server", label: "Server address" }, (attrs) =>
					Input(h, { size: "sm" })
						.attrs({ ...attrs, type: "url", placeholder: "https://tools.example.com/mcp" })
						.value(model.server)
						.on("input", ({ value }) => ConnectionsMessage.TypedServer({ value })),
				),
				// where a key goes, said before connecting: its field is on the card the connection gets, not here
				h.p
					.attrs(sx(styles.warn))
					.children(
						"A server that wants a key (or a sign-in) is given it on its card once it is connected: a key is kept on the agent service, sent to that address alone, and never shown again.",
					),
				Switch(h, {
					label: "What it reads may carry words from outside",
					checked: model.bringsOutside,
					onToggle: (on) => ConnectionsMessage.ToggledOutside({ on }),
				}),
				Switch(h, {
					label: "This is my own account",
					checked: model.own,
					onToggle: (on) => ConnectionsMessage.ToggledOwn({ on }),
				}),
				model.own
					? h.p
							.attrs(sx(styles.warn))
							.children(
								"Only your own sessions with this bot, and automations you turn on, can use your account, to read or to send. Nobody else can ask the bot to use it, change its settings, or answer its approvals. What your bots read from it is kept in their sessions, which every member can open.",
							)
					: h.div.attrs({ hidden: "" }),
				h.div.attrs(sx(styles.actions)).children(
					Button(h, { size: "sm" })
						.attrs({
							type: "submit",
							disabled: busy || mine.length === 0 || model.server.trim() === "" ? "" : undefined,
						})
						.children("Connect"),
				),
			)
		const card = (connection: Connection) => {
			const out = new Set(model.leftOut[connection.id] ?? [])
			// someone's own account is theirs to change: anyone else sees it, and changes nothing
			const theirs = connection.ownAccount !== null && connection.ownAccount !== me?.email
			return h.li
				.key(connection.id)
				.attrs({ "aria-label": connection.server, ...sx(styles.card) })
				.children(
					h.div
						.attrs(sx(styles.head))
						.children(
							h.span
								.attrs(sx(styles.server))
								.children(
									`${connection.server} · ${nameOfOwner(connection.owner)}${connection.ownAccount === null ? "" : ownWords(connection.ownAccount)}`,
								),
							h.span.attrs(sx(styles.state)).children(STATE_WORDS[connection.state]),
						),
					connection.why === null
						? h.div.attrs({ hidden: "" })
						: InlineNotice(h, { tone: "warning", text: connection.why }),
					// a bot's key for its server: given here, kept on the agent service, never shown again
					connection.owner === "workspace"
						? h.div.attrs({ hidden: "" })
						: ConnectionKey(h, { key: `key:${connection.id}`, props: { id: connection.id } }),
					// or an account: signed in at the app's own page, and back here with the app connected
					connection.owner === "workspace"
						? h.div.attrs({ hidden: "" })
						: ConnectionSignIn(h, {
								key: `signin:${connection.id}`,
								props: { id: connection.id, broken: connection.state === "broken" },
							}),
					// a passing check waits for a person to read what it found and confirm it
					connection.foundDigest === null || theirs
						? h.div.attrs({ hidden: "" })
						: h.div.attrs(sx(styles.stack)).children(
								h.p
									.attrs(sx(styles.warn))
									.children(
										"This server lists these tools. The ones switched on are used: read each, and switch off any you do not want.",
									),
								h.p.attrs(sx(styles.warn)).children(writeWords(connection.found)),
								// the one press first: what is switched on is used, and the switches are for picking fewer
								h.div.attrs(sx(styles.actions)).children(
									Button(h, { size: "sm" })
										.attrs({
											disabled: busy || connection.found.length === out.size ? "" : undefined,
										})
										.on(
											"click",
											ConnectionsMessage.ClickedConfirm({
												connection: connection.id,
												was: connection.foundDigest,
											}),
										)
										.children(
											connection.found.length - out.size === 1
												? "Use this tool"
												: `Use these ${connection.found.length - out.size} tools`,
										),
								),
								connection.found.length > 8 &&
									Input(h, { size: "sm" })
										.attrs({ "aria-label": "Filter tools", placeholder: "Filter tools" })
										.value(model.filter[connection.id] ?? "")
										.on("input", ({ value }) =>
											ConnectionsMessage.TypedFilter({ connection: connection.id, value }),
										),
								h.ul
									.attrs({ "aria-label": "Found tools", ...sx(styles.tools, styles.scrolled) })
									.children(
										connection.found
											.filter((tool) => {
												const narrow = (model.filter[connection.id] ?? "").trim().toLowerCase()
												return (
													narrow === "" ||
													`${tool.name} ${tool.description}`.toLowerCase().includes(narrow)
												)
											})
											.map((tool) =>
												h.li
													.key(tool.name)
													.attrs(sx(styles.tool))
													.children(
														toolWords(h, tool),
														Switch(h, {
															ariaLabel: `List ${tool.name}`,
															checked: !out.has(tool.name),
															onToggle: (on) =>
																ConnectionsMessage.ToggledTool({
																	connection: connection.id,
																	tool: tool.name,
																	on,
																}),
														}),
													),
											),
									),
							),
					connection.tools.length === 0
						? h.div.attrs({ hidden: "" })
						: h.p.attrs(sx(styles.warn)).children(writeWords(connection.tools)),
					connection.tools.length === 0
						? h.div.attrs({ hidden: "" })
						: h.ul.attrs({ "aria-label": "Tools", ...sx(styles.tools) }).children(
								connection.tools.map((tool) =>
									h.li
										.key(tool.name)
										.attrs(sx(styles.tool))
										.children(
											toolWords(h, tool),
											theirs
												? h.span.attrs(sx(styles.state)).children(POLICY_WORDS[tool.policy])
												: h.div.attrs(sx(styles.policy)).children(
														Select(h, { size: "sm" })
															.attrs({ "aria-label": `${tool.name}: each call` })
															.value(tool.policy)
															.on("change", ({ value }) =>
																ConnectionsMessage.PickedPolicy({
																	connection: connection.id,
																	tool: tool.name,
																	was: tool.policy,
																	to: Schema.is(OutwardPolicy)(value) ? value : tool.policy,
																}),
															)
															.children(
																OutwardPolicy.literals.map((policy) =>
																	h.option
																		.key(policy)
																		.attrs({
																			value: policy,
																			selected: policy === tool.policy ? "" : undefined,
																		})
																		.children(POLICY_WORDS[policy]),
																),
															),
													),
										),
								),
							),
					// the agent service checks a tool by its name and can't list a server's tools: a person
					// types the name, and it is listed only when the service finds no problem calling it
					theirs ||
						connection.state === "disconnected" ||
						connection.state === "broken" ||
						// one that listed its tools needs no name typed
						connection.foundDigest !== null
						? h.div.attrs({ hidden: "" })
						: h.div.attrs(sx(styles.stack)).children(
								h.p
									.attrs(sx(styles.warn))
									.children(
										"This server did not list its tools. If you know one, type its name: it is used only once it is found. A call that may change something asks first until you let it run.",
									),
								h.div.attrs(sx(styles.actions)).children(
									Input(h, { size: "sm" })
										.attrs({ "aria-label": "A tool's name", placeholder: "search" })
										.value(model.named[connection.id] ?? "")
										.on("input", ({ value }) =>
											ConnectionsMessage.TypedToolName({ connection: connection.id, value }),
										),
									Button(h, { size: "sm" })
										.attrs({
											disabled:
												busy || (model.named[connection.id] ?? "").trim() === "" ? "" : undefined,
										})
										.on("click", ConnectionsMessage.ClickedNameTool({ connection: connection.id }))
										.children("Check and confirm"),
								),
							),
					// what may run without a yes: only on a working connection, for tools set to ask
					connection.state === "working" && connection.tools.length > 0 && !theirs
						? StandingList(h, {
								key: `standing:${connection.id}`,
								props: {
									connection: connection.id,
									bot: connection.owner,
									tools: connection.tools
										.filter((tool) => tool.policy === "ask" || tool.policy === "each")
										.map((tool) => tool.name),
								},
							})
						: h.div.attrs({ hidden: "" }),
					connection.state === "disconnected" || theirs
						? h.div.attrs({ hidden: "" })
						: h.div.attrs(sx(styles.actions)).children(
								connection.state === "broken"
									? Button(h, { size: "sm", emphasis: "ghost" })
											.attrs({ disabled: busy ? "" : undefined })
											.on(
												"click",
												ConnectionsMessage.ClickedReconnect({ connection: connection.id }),
											)
											.children("Check again")
									: h.span.attrs({ hidden: "" }),
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ disabled: busy ? "" : undefined })
									.on(
										"click",
										ConnectionsMessage.ClickedDisconnect({
											connection: connection.id,
											server: connection.server,
										}),
									)
									.children("Disconnect"),
							),
					// said once under what is listed: what a change to a tool does to a conversation already begun
					connection.state === "disconnected" || theirs
						? h.div.attrs({ hidden: "" })
						: h.p
								.attrs(sx(styles.hint))
								.children(
									"A change to a tool, or a new one, holds from the bot's next turn, in your conversations with it too: a turn already running finishes under the rules it started with. Where the agent service can't change a conversation already begun, it holds in the ones begun after.",
								),
				)
		}
		return Page(
			h,
			{
				trail: [{ label: "Tools from other apps" }],
				// an app from the agent service's list; a server by its address is below, for anything else
				actions: ConnectApp(h, { key: "connect-app" }),
			},
			PageColumn(
				h,
				{ style: part.body },
				h.p
					.attrs(sx(part.lede))
					.children(
						"Connect your bots to other apps, so they can read from them or act in them. For each thing a bot can do there, you choose whether it goes ahead, waits for your yes, or is refused.",
					),
				form,
				failed === null
					? h.div.attrs({ hidden: "" })
					: InlineNotice(h, { tone: "danger", text: failed }),
				connections === undefined
					? loading(h, h.queries.connections)
					: connections.length === 0
						? h.p.attrs(sx(part.empty)).children("No servers are connected yet.")
						: h.ul
								.attrs({ "aria-label": "Connections", ...sx(part.list) })
								.children(connections.map(card)),
			),
		)
	},
})
