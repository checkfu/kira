import { isHttpsAddress } from "@kira/board/Catalog"
import { unseenWritten } from "@kira/board/Approvals"
import { plural } from "../Plural.ts"
import { appNameOf, WORKSPACE } from "@kira/board/Connections"
import type { Connection, FoundTool, Tool } from "@kira/board/Connections"
import { OutwardPolicy, POLICY_WORDS } from "@kira/board/Outward"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { Badge } from "../ui/uicontext/components/Badge.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input, Select } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { touch } from "../ui/uicontext/components/Touch.ts"
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import {
	Asked,
	askedAtRest,
	BUSY,
	ended,
	failureOf,
	IDLE,
	isBusy,
	withoutFailure,
} from "../Asked.ts"
import { ConnectionsOf, failureText, GetMe, People, StartConnection } from "../Kira.ts"
import { askAnAdmin } from "../kira/Selectors.ts"
import { nameFields, namesGiven, NO_NAMES, TypedNames, withAccount } from "./AccountNames.ts"
import type { Failure } from "../kira/Client.ts"
import { StandingList } from "./StandingList.ts"
import { ConnectionKey } from "./ConnectionKey.ts"
import { ConnectionSignIn } from "./ConnectionSignIn.ts"
import { TakenBy, takenWords } from "./ConnectApp.ts"
import { hostOf, logo } from "./AppWall.ts"
import { stillOpen } from "../StillOpen.ts"

// Connections' parts: what one connection shows, and what a server by its address asks. The page
// (Connections.ts) holds the state and the calls; these are what its view is built of, each with
// the words it says in one place.

export const ConnectionsMessage = UiSchema.TaggedEnum({
	/** a connected server's card: its drawer opens */
	ClickedCard: { id: Schema.String },
	/** the wall's tile for a server by its address: that form's sheet opens */
	ClickedCustomWall: {},
	/** the wall's tile for an app: its form's sheet opens */
	PickedAppWall: { id: Schema.String },
	/** one of a bot's own is connected the same way for the workspace */
	ClickedForWorkspace: { connection: Schema.String },
	/** what the account is called: empty takes the name away */
	NamedAccount: { connection: Schema.String, was: Schema.NullOr(Schema.String), to: Schema.String },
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
	/** whether what it reads may carry words from outside */
	ToggledOutside: { connection: Schema.String, to: Schema.Boolean },
	SettledOutside: { error: Schema.NullOr(Schema.String) },
	ClickedReconnect: { connection: Schema.String },
	/** asked first: its key is lost with it, and the bots that take it lose it */
	ClickedDisconnect: { id: Schema.String, server: Schema.String },
	CanceledDisconnect: {},
	ConfirmedDisconnect: {},
	/** a sheet was shut: nothing stands open */
	ClosedSheet: {},
	/** a form for a server by its address, or for an app, connected one: its sheet closes */
	ConnectedCustomServerForm: {},
	ConnectedConnectForm: {},
	SucceededStartConnection: {},
	FailedStartConnection: { error: Schema.String },
	SucceededLabelConnection: {},
	FailedLabelConnection: { error: Schema.String },
	SucceededConfirmTools: {},
	FailedConfirmTools: { error: Schema.String },
	SucceededSetToolPolicy: {},
	FailedSetToolPolicy: { error: Schema.String },
	SucceededReconnectTool: {},
	FailedReconnectTool: { error: Schema.String },
	/** one was disconnected: it leaves the list, and the page says so */
	SucceededDisconnectTool: { server: Schema.String },
	FailedDisconnectTool: { error: Schema.String },
	/** a typed tool name was checked: confirmed, or why not; the name is kept until it is confirmed */
	ToolNamed: { connection: Schema.String, error: Schema.NullOr(Schema.String) },
})

/** The type of one of the page's messages, as the parts' h carries it. */
type ConnectionsMessageOf = typeof ConnectionsMessage.Type

export const styles = stylex.create({
	lede: { margin: 0, marginBlockEnd: 16, fontSize: font.base, color: color.muted, lineHeight: 1.5 },
	nextSection: { marginBlockStart: 16 },
	section: { margin: 0, fontSize: font.base, fontWeight: 600, color: color.fg },
	// the same columns as the wall of apps below, so the two line up
	cards: {
		display: "grid",
		gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
		gap: space.md,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	card: {
		display: "flex",
		flexDirection: "column",
		alignItems: "start",
		gap: 6,
		boxSizing: "border-box",
		width: "100%",
		padding: space.lg,
		textAlign: "start",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		backgroundColor: { default: "transparent", ":hover": color.raised },
		color: color.fg,
		cursor: "pointer",
	},
	cardHead: { display: "flex", alignItems: "center", gap: 8, minWidth: 0, maxWidth: "100%" },
	// its name over whose account it is, so neither cuts the other short
	cardNames: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0 },
	cardSide: { display: "flex", alignItems: "center", gap: 8, minWidth: 0 },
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
	server: {
		fontSize: font.sm,
		fontWeight: 600,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		minWidth: 0,
	},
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
	fold: {
		inlineSize: "fit-content",
		fontSize: font.sm,
		color: { default: color.muted, ":hover": color.fg },
		cursor: "pointer",
	},
	toolName: { fontSize: font.base, fontWeight: 500, color: color.fg },
	described: {
		fontSize: font.base,
		color: color.muted,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	actions: { display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 8 },
	body: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
})

/** What a person says of an app others can write to, such as one that reads mail. */
export const BRINGS_OUTSIDE = "What it reads may carry words from outside"

/** What `POLICY_WORDS.ask` comes to, said where a tool has it. */
const MARKED_WORDS = `"${POLICY_WORDS.ask}" lets a call run only while nothing the bot writes counts as from outside. How a bot asks is set on its page.`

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

/** How a connection stands: one whose check has passed waits for a person to confirm its tools. */
export const pillOf = (connection: Pick<Connection, "state" | "foundDigest">) =>
	connection.state === "checking" && connection.foundDigest !== null
		? ({ words: "Tools to confirm", tone: "warning" } as const)
		: STATE_PILL[connection.state]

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

/** The tools a passing check found, for a person to read and confirm: one press, or fewer picked first. */
export const foundTools = <M>(
	h: Html.H<M>,
	given: {
		readonly connection: Connection
		/** the ones switched off, by name */
		readonly out: ReadonlySet<string>
		readonly filter: string
		readonly busy: boolean
		readonly confirm: M
		readonly typed: (value: string) => M
		readonly toggled: (tool: string, on: boolean) => M
	},
) => {
	const { connection, out } = given
	const narrow = given.filter.trim().toLowerCase()
	const used = connection.found.length - out.size
	return h.div.attrs(sx(styles.stack)).children(
		h.p
			.attrs(sx(styles.warn))
			.children(
				"This server lists these tools. The ones switched on are used: read each, and switch off any you do not want.",
			),
		h.p.attrs(sx(styles.warn)).children(writeWords(connection.found)),
		// the one press first: what is switched on is used, and the switches are for picking fewer
		h.div.attrs(sx(styles.actions)).children(
			Button(h, { size: "sm" })
				.attrs({ disabled: given.busy || used === 0 ? "" : undefined })
				.on("click", given.confirm)
				.children(used === 1 ? "Use this tool" : `Use these ${used} tools`),
		),
		connection.found.length > 8 &&
			Input(h, { size: "sm" })
				.attrs({ "aria-label": "Filter tools", placeholder: "Filter tools" })
				.value(given.filter)
				.on("input", ({ value }) => given.typed(value)),
		h.ul.attrs({ "aria-label": "Found tools", ...sx(styles.tools, styles.scrolled) }).children(
			connection.found
				.filter(
					(tool) =>
						narrow === "" || `${tool.name} ${tool.description}`.toLowerCase().includes(narrow),
				)
				.map((tool) =>
					h.li
						.key(tool.name)
						.attrs(sx(styles.tool))
						.children(
							toolWords(h, tool),
							Switch(h, {
								ariaLabel: `List ${tool.name}`,
								checked: !out.has(tool.name),
								onToggle: (on) => given.toggled(tool.name, on),
							}),
						),
				),
		),
	)
}

/** What the page's view gives the parts: who is here, and the choices already made. */
export type View = {
	readonly me: { readonly email: string } | undefined
	/** whether they are an admin: a bot's own connection is theirs to end once its person has gone */
	readonly admin: boolean
	/** who to ask for what an admin does; null for an admin, and until it is known who is here */
	readonly ask: string | null
	/** whether they may only look: they read a connection and change none */
	readonly looking: boolean
	readonly bots: ReadonlyArray<{
		readonly id: string
		readonly client: string
		readonly owner: string
		readonly connected: boolean
	}>
	readonly mine: ReadonlyArray<{ readonly id: string }>
	readonly busy: boolean
	/** what the last press could not do, in words; null when nothing failed */
	readonly failed: string | null
	readonly model: {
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
	const pill = pillOf(connection)
	const host = hostOf(connection.server)
	return h.li.key(connection.id).children(
		h.button
			.attrs({
				type: "button",
				"aria-label": `${withAccount(connection.server, connection.label)}, ${pill.words}${ownWordsOf === undefined ? "" : `, ${ownWordsOf}`}`,
				"aria-haspopup": "dialog",
				...sx(styles.card),
			})
			.on("click", ConnectionsMessage.ClickedCard({ id: connection.id }))
			.children(
				h.span.attrs(sx(styles.cardHead)).children(
					logo(h, connection.id, connection.server, host),
					h.span.attrs(sx(styles.cardNames)).children(
						h.span.attrs(sx(styles.server)).children(appNameOf(connection)),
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
	// someone's own account, and a teammate's bot's own connection, are theirs to change: anyone else
	// sees it, and changes nothing, as one who only looks does with every one
	const theirAccount = connection.ownAccount !== null && connection.ownAccount !== view.me?.email
	// the workspace's own is an admin's to change: a member reads it, and is told who to ask
	const forAdmins =
		connection.owner === WORKSPACE && connection.ownAccount === null && view.ask !== null
	const theirs =
		view.looking ||
		theirAccount ||
		forAdmins ||
		(connection.owner !== WORKSPACE && !view.bots.some((each) => each.id === connection.owner))
	/** Its bot's person has gone, and an admin is looking: theirs to end, and nothing else of it. */
	const left = theirs && !theirAccount && connection.personGone === true && view.admin
	const live = connection.state !== "disconnected"
	const working = connection.state === "working"
	const toConfirm = connection.foundDigest !== null
	const none = () => h.div.attrs({ hidden: "" })
	/** A tool's name typed by hand: it is listed only when the service finds no problem calling it. */
	const byName = (words: string) =>
		h.div.attrs(sx(styles.stack)).children(
			h.p.attrs(sx(styles.warn)).children(words),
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
							view.busy || (view.model.named[connection.id] ?? "").trim() === "" ? "" : undefined,
					})
					.on("click", ConnectionsMessage.ClickedNameTool({ connection: connection.id }))
					.children("Check and confirm"),
			),
		)
	return h.div.attrs(sx(styles.body)).children(
		// first what it wants of a person: why it does not work, its tools to confirm, a key or a sign-in
		connection.why === null ? none() : InlineNotice(h, { tone: "warning", text: connection.why }),
		connection.state !== "broken" || theirs
			? none()
			: h.div.attrs(sx(styles.actions)).children(
					Button(h, { size: "sm" })
						.attrs({ disabled: view.busy ? "" : undefined })
						.on("click", ConnectionsMessage.ClickedReconnect({ connection: connection.id }))
						.children("Check again"),
				),
		// what a press in this drawer could not do, said here: the page behind it is covered
		view.failed === null ? none() : InlineNotice(h, { tone: "danger", text: view.failed }),
		forAdmins && !view.looking
			? h.p
					.attrs(sx(styles.hint))
					.children(`You can read what is set here, and not change it. ${view.ask}`)
			: none(),
		!toConfirm || theirs
			? none()
			: foundTools(h, {
					connection,
					out,
					filter: view.model.filter[connection.id] ?? "",
					busy: view.busy,
					confirm: ConnectionsMessage.ClickedConfirm({
						connection: connection.id,
						was: connection.foundDigest,
					}),
					typed: (value) => ConnectionsMessage.TypedFilter({ connection: connection.id, value }),
					toggled: (tool, on) =>
						ConnectionsMessage.ToggledTool({ connection: connection.id, tool, on }),
				}),
		// open while it still wants one of the two, and a press away once it works
		theirs || !live
			? none()
			: h.details
					.key("signs-in")
					.attrs({ open: working || toConfirm ? undefined : "" })
					.children(
						h.summary.attrs(sx(touch.target, styles.fold)).children("Key and sign-in"),
						// its server's key: given here, kept on the agent service, never shown again
						ConnectionKey(h, { key: `key:${connection.id}`, props: { id: connection.id } }),
						// or an account: signed in at the app's own page, and back here with the app connected
						ConnectionSignIn(h, {
							key: `signin:${connection.id}`,
							props: { id: connection.id, broken: connection.state === "broken" },
						}),
					),
		theirs || toConfirm || connection.state !== "checking"
			? none()
			: byName(
					"No tools are listed yet: the server may still be answering, or want its key or your sign-in first. If you know a tool, type its name: it is used only once it is found. A call that may change something asks first until you let it run.",
				),
		// the bots that take it, by name: what a card's Used-by count opens
		connection.owner === WORKSPACE
			? h.p
					.attrs(sx(styles.hint))
					.children(
						connection.attached.length > 0
							? `Used by ${connection.attached
									.map((id) => view.bots.find((each) => each.id === id)?.client ?? "a bot")
									.join(", ")}.`
							: "No bot uses this yet. Open a bot's page to give it this app.",
					)
			: none(),
		// then its tools, and what each asks first
		...(connection.tools.length === 0
			? []
			: [
					h.h3.attrs(sx(styles.section)).children("Tools"),
					h.p.attrs(sx(styles.warn)).children(writeWords(connection.tools)),
					h.ul.attrs({ "aria-label": "Tools", ...sx(styles.tools) }).children(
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
					connection.tools.some((tool) => tool.policy === "ask") &&
						h.p.attrs(sx(styles.hint)).children(MARKED_WORDS),
				]),
		// off, a bot that holds it counts as reading nothing from outside through it
		connection.tools.length === 0 || theirs
			? none()
			: Switch(h, {
					label: BRINGS_OUTSIDE,
					checked: connection.bringsOutside,
					disabled: view.busy,
					onToggle: (to) => ConnectionsMessage.ToggledOutside({ connection: connection.id, to }),
				}),
		// said once under what is listed: what a change to a tool does to a conversation already begun
		!live || theirs
			? none()
			: h.p
					.attrs(sx(styles.hint))
					.children(
						"A change to a tool holds from the bot's next turn. Where the agent service can't change a conversation already begun, it holds in the ones begun after.",
					),
		theirs || !working
			? none()
			: h.details
					.key("by-name")
					.children(
						h.summary.attrs(sx(touch.target, styles.fold)).children("Add a tool by its name"),
						byName(
							"For a tool the server did not list. It is used only once it is found, and a call asks first until you let it run.",
						),
					),
		// what may run without a yes: only on a working connection, for tools set to ask. On the
		// workspace's own it is each person's to say for their bots, an admin or not
		working && connection.tools.length > 0 && (!theirs || (forAdmins && !view.looking))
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
			: none(),
		// last the connection itself: what tells it from another account of the same app, and its end
		theirs || !live
			? none()
			: FormField(h, { id: "connection-label", label: "Account name" }, (attrs) =>
					Input(h, { size: "sm" })
						.attrs({ ...attrs, maxlength: "60", placeholder: "Work" })
						.value(connection.label ?? "")
						.on("change", ({ value }) =>
							ConnectionsMessage.NamedAccount({
								connection: connection.id,
								was: connection.label,
								to: value,
							}),
						),
				),
		// a bot's own connection connects again as the workspace's: the same server, its
		// tools to read and confirm afresh
		connection.owner === WORKSPACE || theirAccount || view.looking || !live
			? none()
			: h.div.attrs(sx(styles.actions)).children(
					view.ask !== null && h.p.attrs(sx(styles.hint)).children(view.ask),
					Button(h, { size: "sm" })
						.attrs({ disabled: view.busy || view.ask !== null ? "" : undefined })
						.on("click", ConnectionsMessage.ClickedForWorkspace({ connection: connection.id }))
						.children("Connect for the workspace"),
				),
		left && live
			? h.p
					.attrs(sx(styles.hint))
					.children(
						"The person this bot worked for is no longer here. As an admin, you can disconnect it.",
					)
			: none(),
		!live || (theirs && !left)
			? none()
			: h.div.attrs(sx(styles.actions)).children(
					Button(h, { size: "sm", emphasis: "ghost" })
						.attrs({ disabled: view.busy ? "" : undefined })
						.on(
							"click",
							ConnectionsMessage.ClickedDisconnect({
								id: connection.id,
								server: withAccount(connection.server, connection.label),
							}),
						)
						.children("Disconnect"),
				),
	)
}

const FormMessage = UiSchema.TaggedEnum({
	TypedServer: { value: Schema.String },
	TypedAccountNames: { names: TypedNames },
	ToggledOutside: { on: Schema.Boolean },
	ToggledOwn: { on: Schema.Boolean },
	ClickedConnect: {},
	SucceededStartConnection: {},
	FailedStartConnection: { error: Schema.String },
})

/** Said to what shows the form, once a server is connected, so its sheet can close. */
const CustomServerFormEvents = UiSchema.TaggedEnum({ Connected: {} })

/**
 * The form for a server by its address: the workspace's connection, made the usual way. Both the
 * Connections page and a bot's page show it, so a server the agent service lists none of is
 * connected from either.
 */
export const CustomServerForm = Html.component({
	name: "CustomServerForm",
	props: Schema.Struct({
		/** the person's own account is one's to give: who is here, for whose it then is */
		me: Schema.NullOr(Schema.String),
		/** the address it starts with, and the bot's offer it is connected for */
		server: Schema.optional(Schema.String),
		offer: Schema.optional(Schema.String),
		/** the person's bot whose page the form is on: that bot takes it */
		bot: Schema.optional(TakenBy),
	}),
	model: Schema.Struct({
		server: Schema.String,
		names: TypedNames.pipe(Schema.withDecodingDefaultKey(Effect.succeed(NO_NAMES))),
		bringsOutside: Schema.Boolean,
		/** whether it is the person's own account: their mailbox, their calendar */
		own: Schema.Boolean,
		/** what was last asked: on its way, or why it did not happen */
		asked: Asked,
	}),
	message: FormMessage,
	events: CustomServerFormEvents,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		connections: { query: ConnectionsOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: ({ props }) => ({
		server: props.server ?? "",
		names: NO_NAMES,
		bringsOutside: true,
		own: false,
		asked: IDLE,
	}),
	update: ($, message) =>
		FormMessage.match(message, {
			TypedServer: ({ value }) => $.evolve({ server: value, asked: withoutFailure($.model.asked) }),
			TypedAccountNames: ({ names }) => $.evolve({ names, asked: withoutFailure($.model.asked) }),
			ToggledOutside: ({ on }) => $.evolve({ bringsOutside: on }),
			ToggledOwn: ({ on }) => $.evolve({ own: on }),
			ClickedConnect: () => {
				const server = $.model.server.trim()
				if (isBusy($.model.asked) || server === "") {
					return $.model
				}
				if (!isHttpsAddress(server)) {
					return $.evolve({
						asked: ended("Its address isn't an https one, so kira won't connect to it."),
					})
				}
				const names = namesGiven(
					$.model.names,
					Option.getOrElse(stillOpen($.queries.connections), () => []),
					server,
					$.props.me,
				)
				if (names._tag === "Unnamed") {
					return $.evolve({ asked: ended(names.why) })
				}
				return $.evolve({ asked: BUSY }).run(
					StartConnection.make({
						// the workspace's connection: a bot takes the ones it uses on its page
						owner: WORKSPACE,
						server,
						bringsOutside: $.model.bringsOutside,
						ownAccount: $.model.own ? ($.props.me ?? null) : null,
						label: names.label,
						other: names.other,
						offer: $.props.offer,
						bot: $.props.bot?.id,
					}).pipe(
						Command.match({
							onSuccess: () => FormMessage.SucceededStartConnection(),
							onFailure: (failure: typeof Failure.Type) =>
								FormMessage.FailedStartConnection({ error: failureText(failure) }),
						}),
					),
				)
			},
			// connected: the address is forgotten, and the sheet holding the form closes
			SucceededStartConnection: () =>
				$.evolve({ asked: IDLE, server: "", names: NO_NAMES }).emit(
					CustomServerFormEvents.Connected(),
				),
			// refused: what was typed stays, to be changed and tried again
			FailedStartConnection: ({ error }) => $.evolve({ asked: ended(error) }),
		}),
	view: (h, model) => {
		const busy = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const ask = askAnAdmin(h.queries.me, h.queries.people)
		return h.form
			.attrs({ "aria-label": "Connect a server", ...sx(styles.form) })
			.on("submit", FormMessage.ClickedConnect())
			.children(
				FormField(h, { id: "connection-server", label: "Server address" }, (attrs) =>
					Input(h, { size: "sm" })
						.attrs({ ...attrs, type: "url", placeholder: "https://tools.example.com/mcp" })
						.value(model.server)
						.on("input", ({ value }) => FormMessage.TypedServer({ value })),
				),
				nameFields(h, {
					names: model.names,
					connections: Option.getOrElse(stillOpen(h.queries.connections), () => []),
					server: model.server.trim(),
					me: h.props.me,
					typed: (names) => FormMessage.TypedAccountNames({ names }),
				}),
				// where a key goes, said before connecting: its field is on the card the connection gets, not here
				h.p
					.attrs(sx(styles.warn))
					.children(
						"If it wants a key or a sign-in, you give it that on its card once it is connected. A key is kept on the agent service, sent to that address alone, and never shown again.",
					),
				Switch(h, {
					label: BRINGS_OUTSIDE,
					checked: model.bringsOutside,
					onToggle: (on) => FormMessage.ToggledOutside({ on }),
				}),
				h.p
					.attrs(sx(styles.warn))
					.children(
						"Calendars, inboxes and trackers do: they hold text written by people outside kira.",
					),
				Switch(h, {
					label: "This is my own account",
					checked: model.own,
					onToggle: (on) => FormMessage.ToggledOwn({ on }),
				}),
				h.p
					.attrs({ ...sx(styles.warn), "aria-live": "polite" })
					.children(
						model.own
							? "Only your bot sessions and automations you turn on can use this account to read or send. Only you can change its settings or approve requests. "
							: "Anyone in the workspace can use this account through the bots you connect. ",
						"Every workspace member can read results saved in bot sessions.",
					),
				h.props.bot !== undefined &&
					h.p.attrs(sx(styles.warn)).children(takenWords(h.props.bot.name)),
				failed === null
					? h.div.attrs({ hidden: "" })
					: InlineNotice(h, { tone: "danger", text: failed }),
				ask !== null && h.p.attrs(sx(styles.warn)).children(ask),
				h.div.attrs(sx(styles.actions)).children(
					Button(h, { size: "sm" })
						.attrs({
							type: "submit",
							disabled: busy || ask !== null || model.server.trim() === "" ? "" : undefined,
						})
						.children(busy ? "Connecting…" : "Connect"),
				),
			)
	},
})
