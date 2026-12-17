import { unseenWritten } from "@kira/board/Approvals"
import { plural } from "../Plural.ts"
import { WORKSPACE } from "@kira/board/Connections"
import type { Connection, FoundTool, Tool } from "@kira/board/Connections"
import { OutwardPolicy, POLICY_WORDS } from "@kira/board/Outward"
import { Command, UiSchema } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import type { Failure } from "../kira/Client.ts"
import { Badge } from "../ui/uicontext/components/Badge.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input, Select } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import { failureText } from "../Kira.ts"
import { StandingList } from "./StandingList.ts"
import { ConnectionKey } from "./ConnectionKey.ts"
import { ConnectionSignIn } from "./ConnectionSignIn.ts"
import { hostOf, logo } from "./AppWall.ts"

// Connectors' parts: what one connection shows, and what a server by its address asks. The page
// (Connections.ts) holds the state and the calls; these are what its view is built of, each with
// the words it says in one place.

export const ConnectionsMessage = UiSchema.TaggedEnum({
	Chose: { id: Schema.String },
	TypedServer: { value: Schema.String },
	ToggledOutside: { on: Schema.Boolean },
	ToggledOwn: { on: Schema.Boolean },
	ClickedConnect: { me: Schema.NullOr(Schema.String) },
	/** one of a bot's own is connected the same way for the workspace */
	ClickedForWorkspace: { connection: Schema.String },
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

/** The type of one of the page's messages, as the parts' h carries it. */
export type ConnectionsMessageOf = typeof ConnectionsMessage.Type

export const styles = stylex.create({
	lede: { margin: 0, marginBlockEnd: 16, fontSize: font.base, color: color.muted, lineHeight: 1.5 },
	section: { margin: 0, fontSize: font.base, fontWeight: 600, color: color.fg },
	cards: {
		display: "flex",
		flexWrap: "wrap",
		gap: space.sm,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	card: {
		display: "flex",
		flexDirection: "column",
		alignItems: "start",
		gap: 6,
		width: 220,
		padding: space.sm,
		textAlign: "start",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		backgroundColor: { default: "transparent", ":hover": color.raised },
		color: color.fg,
		cursor: "pointer",
	},
	cardHead: { display: "flex", alignItems: "center", gap: 8, minWidth: 0 },
	cardSide: { display: "flex", alignItems: "center", gap: 8 },
	account: {
		display: "flex",
		alignItems: "center",
		gap: 4,
		fontSize: font.sm,
		color: color.muted,
		whiteSpace: "nowrap",
	},
	ownMark: {
		fontSize: font.sm,
		color: color.muted,
		whiteSpace: "nowrap",
		overflow: "hidden",
		textOverflow: "ellipsis",
		maxWidth: 160,
	},
	server: { fontSize: font.sm, fontWeight: 600, color: color.fg, overflowWrap: "anywhere" },
	form: {
		display: "flex",
		flexDirection: "column",
		gap: 12,
		padding: 16,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		backgroundColor: color.panel,
	},
	warn: { margin: 0, fontSize: font.base, color: color.muted, lineHeight: 1.5 },
	hint: { margin: 0, fontSize: font.sm, color: color.faint, lineHeight: 1.5 },
	state: { fontSize: font.base, color: color.muted, flexShrink: 0 },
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
	tool: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "flex-start",
		justifyContent: "space-between",
		gap: 12,
	},
	toolText: { display: "flex", flexDirection: "column", gap: 2, flex: "1 1 14rem", minWidth: 0 },
	policy: { flex: "0 1 16rem", minWidth: 0 },
	stack: { display: "flex", flexDirection: "column", gap: 8 },
	toolName: { fontSize: font.base, fontWeight: 500, color: color.fg },
	described: {
		fontSize: font.base,
		color: color.muted,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	actions: { display: "flex", justifyContent: "flex-end", gap: 8 },
	body: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
})

/** How a connection stands, as its pill says it. */
const STATE_PILL: Readonly<
	Record<
		Connection["state"],
		{ readonly words: string; readonly tone: "success" | "warning" | "neutral" }
	>
> = {
	checking: { words: "Checking", tone: "neutral" },
	working: { words: "Working", tone: "success" },
	broken: { words: "Needs attention", tone: "warning" },
	disconnected: { words: "Disconnected", tone: "neutral" },
}

/** Whether a server can change things, said plainly where its tools are read: from what each tool says of itself. */
const writeWords = (tools: ReadonlyArray<{ readonly readOnly: boolean }>): string => {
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

export const settled = Command.match({
	onSuccess: () => ConnectionsMessage.Settled({ error: null, connected: false }),
	onFailure: (failure: typeof Failure.Type) =>
		ConnectionsMessage.Settled({ error: failureText(failure), connected: false }),
})

/** What the page's view gives the parts: who is here, and the choices already made. */
export type View = {
	readonly me: { readonly email: string } | undefined
	readonly bots: ReadonlyArray<{
		readonly id: string
		readonly client: string
		readonly owner: string
		readonly connected: boolean
	}>
	readonly mine: ReadonlyArray<{ readonly id: string }>
	readonly busy: boolean
	readonly model: {
		readonly server: string
		readonly bringsOutside: boolean
		readonly own: boolean
		readonly leftOut: Readonly<Record<string, ReadonlyArray<string>>>
		readonly filter: Readonly<Record<string, string>>
		readonly named: Readonly<Record<string, string>>
	}
	readonly accountWords: (connection: Connection) => string
	readonly personName: (email: string) => string
}

/** A connected server's card: its logo, its name, how it stands. The drawer holds its tools. */
export const connectionCard = (
	h: Html.H<ConnectionsMessageOf>,
	view: View,
	connection: Connection,
	ownWordsOf?: string,
) => {
	const pill = STATE_PILL[connection.state]
	const host = hostOf(connection.server)
	return h.li.key(connection.id).children(
		h.button
			.attrs({
				type: "button",
				"aria-label": `${connection.server}, ${pill.words}${ownWordsOf ?? ""}`,
				"aria-haspopup": "dialog",
				...sx(styles.card),
			})
			.on("click", ConnectionsMessage.Chose({ id: connection.id }))
			.children(
				h.span.attrs(sx(styles.cardHead)).children(
					logo(h, connection.id, connection.server, host),
					h.span.attrs(sx(styles.cardSide)).children(
						h.span.attrs(sx(styles.server)).children(connection.server),
						// whose account it runs under: a person's own, with their face, or the team's
						h.span
							.attrs(sx(styles.account))
							.children(
								connection.ownAccount !== null &&
									Avatar(
										h,
										{ id: connection.ownAccount, name: view.personName(connection.ownAccount) },
										14,
									),
								view.accountWords(connection),
							),
					),
				),
				h.span.attrs(sx(styles.cardSide)).children(
					ownWordsOf !== undefined && h.span.attrs(sx(styles.ownMark)).children(ownWordsOf),
					// which bots take it: named in its drawer
					connection.owner === WORKSPACE &&
						connection.attached.length > 0 &&
						h.span
							.attrs(sx(styles.ownMark))
							.children(`Used by ${plural(connection.attached.length, "bot")}`),
					Badge(h, { size: "sm", tone: pill.tone, emphasis: "soft" }).children(pill.words),
				),
			),
	)
}

/** A connection's tools and choices, as the drawer holds them. */
export const connectionDetail = (
	h: Html.H<ConnectionsMessageOf>,
	view: View,
	connection: Connection,
) => {
	const out = new Set(view.model.leftOut[connection.id] ?? [])
	// someone's own account is theirs to change: anyone else sees it, and changes nothing
	const theirs = connection.ownAccount !== null && connection.ownAccount !== view.me?.email
	return h.div.attrs(sx(styles.body)).children(
		connection.why === null
			? h.div.attrs({ hidden: "" })
			: InlineNotice(h, { tone: "warning", text: connection.why }),
		// whose it runs under, said first; the workspace's own add their own words
		h.p
			.attrs(sx(styles.hint))
			.children(
				connection.signedInBy === null
					? view.accountWords(connection)
					: `Connected as ${view.personName(connection.signedInBy)} · ${view.accountWords(connection)}`,
				connection.owner === WORKSPACE ? " · every bot in the workspace can use this." : "",
			),
		// the bots that take it, by name: what a card's Used-by count opens
		connection.owner === WORKSPACE && connection.attached.length > 0
			? h.p
					.attrs(sx(styles.hint))
					.children(
						`Used by ${connection.attached
							.map((id) => view.bots.find((each) => each.id === id)?.client ?? "a bot")
							.join(", ")}.`,
					)
			: h.div.attrs({ hidden: "" }),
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
								disabled: view.busy || connection.found.length === out.size ? "" : undefined,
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
							.value(view.model.filter[connection.id] ?? "")
							.on("input", ({ value }) =>
								ConnectionsMessage.TypedFilter({ connection: connection.id, value }),
							),
					h.ul
						.attrs({ "aria-label": "Found tools", ...sx(styles.tools, styles.scrolled) })
						.children(
							connection.found
								.filter((tool) => {
									const narrow = (view.model.filter[connection.id] ?? "").trim().toLowerCase()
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
							.value(view.model.named[connection.id] ?? "")
							.on("input", ({ value }) =>
								ConnectionsMessage.TypedToolName({ connection: connection.id, value }),
							),
						Button(h, { size: "sm" })
							.attrs({
								disabled:
									view.busy || (view.model.named[connection.id] ?? "").trim() === ""
										? ""
										: undefined,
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
						// the workspace's connection: the standing names one bot of the person's
						// that takes it, picked here; a bot's own names that bot
						...(connection.owner === WORKSPACE
							? {
									takers: connection.attached
										.flatMap((id) => {
											const bot = view.bots.find((each) => each.id === id)
											return bot === undefined ? [] : [{ id, name: bot.client }]
										})
										.filter((each) => view.mine.some((own) => own.id === each.id)),
								}
							: {}),
					},
				})
			: h.div.attrs({ hidden: "" }),
		// a bot's own connection connects again as the workspace's: the same server, its
		// tools to read and confirm afresh
		connection.owner === WORKSPACE || theirs || connection.state === "disconnected"
			? h.div.attrs({ hidden: "" })
			: h.div.attrs(sx(styles.actions)).children(
					Button(h, { size: "sm" })
						.attrs({ disabled: view.busy ? "" : undefined })
						.on("click", ConnectionsMessage.ClickedForWorkspace({ connection: connection.id }))
						.children("Connect for the workspace"),
				),
		connection.state === "disconnected" || theirs
			? h.div.attrs({ hidden: "" })
			: h.div.attrs(sx(styles.actions)).children(
					connection.state === "broken"
						? Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({ disabled: view.busy ? "" : undefined })
								.on("click", ConnectionsMessage.ClickedReconnect({ connection: connection.id }))
								.children("Check again")
						: h.span.attrs({ hidden: "" }),
					Button(h, { size: "sm", emphasis: "ghost" })
						.attrs({ disabled: view.busy ? "" : undefined })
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

/** The form for a server by its address, as the custom tile's sheet holds it. */
export const customForm = (h: Html.H<ConnectionsMessageOf>, view: View) =>
	h.form
		.attrs({ "aria-label": "Connect a server", ...sx(styles.form) })
		.on("submit", ConnectionsMessage.ClickedConnect({ me: view.me?.email ?? null }))
		.children(
			h.p
				.attrs(sx(styles.warn))
				.children(
					"Calendars, inboxes and trackers carry text written by people outside kira. Connecting a server shares its tools with the bots that take it: you say which on each bot's page. Every bot in the workspace can use this.",
				),
			FormField(h, { id: "connection-server", label: "Server address" }, (attrs) =>
				Input(h, { size: "sm" })
					.attrs({ ...attrs, type: "url", placeholder: "https://tools.example.com/mcp" })
					.value(view.model.server)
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
				checked: view.model.bringsOutside,
				onToggle: (on) => ConnectionsMessage.ToggledOutside({ on }),
			}),
			Switch(h, {
				label: "This is my own account",
				checked: view.model.own,
				onToggle: (on) => ConnectionsMessage.ToggledOwn({ on }),
			}),
			view.model.own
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
						disabled: view.busy || view.model.server.trim() === "" ? "" : undefined,
					})
					.children("Connect"),
			),
		)
