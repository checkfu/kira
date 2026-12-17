import { ConnectionKey } from "./ConnectionKey.ts"
import { ConnectionSignIn } from "./ConnectionSignIn.ts"
import type { CatalogRow } from "@kira/board/Catalog"
import { WORKSPACE } from "@kira/board/Connections"
import type { Connection, FoundTool, Tool } from "@kira/board/Connections"
import { canConnect, HOW_WORDS, isHttpsAddress, whyNot } from "@kira/board/Catalog"
import { OutwardPolicy, POLICY_WORDS } from "@kira/board/Outward"
import { unseenWritten } from "@kira/board/Approvals"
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
import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
	Bots,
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
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import { Badge } from "../ui/uicontext/components/Badge.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input, Select } from "../ui/uicontext/components/FormControls.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { Sheet } from "../ui/uicontext/components/Sheet.ts"
import { SkeletonList } from "../ui/uicontext/components/Skeleton.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { peopleOf } from "../kira/Selectors.ts"
import { loading, part } from "./parts.ts"
import { StandingList } from "./StandingList.ts"
import { ConnectionKey } from "./ConnectionKey.ts"
import { ConnectionSignIn } from "./ConnectionSignIn.ts"
import { CatalogOf, ConnectForm } from "./ConnectApp.ts"

<<<<<<< HEAD
// Connectors: the outside apps a person gave their bots. The page asks first which bot the wall is
// about — connections are given to one bot each — then shows what that bot is already connected to,
// and a wall of the apps the agent service knows, with a tile for any other server by its address.
// A tile opens what connecting it needs; a connected card opens its tools, and what each may do.

const ConnectionsMessage = UiSchema.TaggedEnum({
	PickedBot: { value: Schema.String },
	Chose: { id: Schema.String },
	TypedSearch: { value: Schema.String },
	SubmittedSearch: {},
	ClickedNext: { page: Schema.String },
	ClickedPrevious: {},
	PickedCategory: { value: Schema.String },
=======
// Connectors: the outside apps the workspace gives its bots. Connecting asks no bot: what is
// connected here is the workspace's, and a bot takes the ones it uses on its page. A connection
// given to a bot from before is listed under the bots' own, with a press that connects the same
// server for the workspace. A server is checked before anything is listed; its tools come in only
// once a person confirms them, reading each one's description in full, with characters nobody can
// see written out. Each tool has the policy that decides its calls. The words are the server's:
// shown as data.

const ConnectionsMessage = UiSchema.TaggedEnum({
>>>>>>> 5c19bfb98 (Connectors: connecting asks no bot, and what is made is the workspace's)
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

const styles = stylex.create({
	lede: { margin: 0, marginBlockEnd: 16, fontSize: font.base, color: color.muted, lineHeight: 1.5 },
	section: { margin: 0, fontSize: font.base, fontWeight: 600, color: color.fg },
	// the connected cards: tiles that grow as their names need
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
	server: { fontSize: font.sm, fontWeight: 600, color: color.fg, overflowWrap: "anywhere" },
	// the wall of apps: square tiles in a grid that wraps
	wall: {
		display: "grid",
		gridTemplateColumns: "repeat(auto-fill, minmax(112px, 1fr))",
		gap: space.sm,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	tile: {
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		gap: 6,
		padding: space.sm,
		textAlign: "center",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		backgroundColor: { default: "transparent", ":hover": color.raised },
		color: color.fg,
		cursor: "pointer",
	},
	tileOff: { cursor: "default", color: color.muted, opacity: 0.55 },
	tileName: {
		fontSize: font.sm,
		fontWeight: 500,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		maxWidth: "100%",
	},
	tileKind: {
		fontSize: font.sm,
		color: color.muted,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		maxWidth: "100%",
	},
	chips: { display: "flex", flexWrap: "wrap", gap: 6 },
	chip: {
		fontSize: font.sm,
		paddingBlock: 2,
		paddingInline: 8,
		borderRadius: 999,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		color: color.muted,
		cursor: "pointer",
	},
	chipOn: { borderColor: color.accent, color: color.fg },
	// the form for a server by its address, in its sheet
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
	// the list and its sections: one block with room between them
	body: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	section: { margin: 0, fontSize: font.base, fontWeight: 600, color: color.fg },
	// what is true of the card as a whole, small, under its buttons
	hint: { margin: 0, fontSize: font.sm, color: color.faint, lineHeight: 1.5 },
	head: { display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 },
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

const settled = Command.match({
	onSuccess: () => ConnectionsMessage.Settled({ error: null, connected: false }),
	onFailure: (failure: typeof Failure.Type) =>
		ConnectionsMessage.Settled({ error: failureText(failure), connected: false }),
})

/** The host a connection's server is at, for its logo. */
const hostOf = (server: string): string | undefined => {
	try {
		return new URL(server).hostname
	} catch {
		return undefined
	}
}

/** An app's face: its logo, fetched by this server from the app's own site, or its initials. */
const logo = <M>(h: Html.H<M>, id: string, name: string, host: string | undefined, size = 28) =>
	Avatar(
		h,
		{ id, name, app: true, ...(host === undefined ? {} : { image: `/api/logo/${host}` }) },
		size,
	)

export const Connections = Html.component({
	name: "BotConnections",
	reads: { locale: localeSource },
	model: Schema.Struct({
<<<<<<< HEAD
		/** the bot the wall and the cards are about */
		bot: Schema.String,
		/** a tile or card chosen: an app of the catalogue, "custom", or a connection whose drawer is open */
		chosen: Schema.String,
		/** what is typed in the wall's search box, and what was last searched */
		typed: Schema.String,
		query: Schema.String,
		category: Schema.String,
		/** the pages gone through, the last being the one shown; null is the first */
		pages: Schema.Array(Schema.NullOr(Schema.String)),
=======
>>>>>>> 5c19bfb98 (Connectors: connecting asks no bot, and what is made is the workspace's)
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
<<<<<<< HEAD
		// the bots made here, to name each as the automation builder does
		hosted: { query: HostedBots, args: () => ({}) },
		wall: {
			query: CatalogOf,
			args: ({ model }) => ({ query: model.query, page: model.pages.at(-1) ?? null }),
		},
	},
}).make({
	init: () => ({
		bot: "",
		chosen: "",
		typed: "",
		query: "",
		category: "",
		pages: [null],
=======
	},
}).make({
	init: () => ({
>>>>>>> 5c19bfb98 (Connectors: connecting asks no bot, and what is made is the workspace's)
		server: "",
		bringsOutside: true,
		own: false,
		leftOut: {},
		filter: {},
		named: {},
		asked: IDLE,
	}),
	head: () => [Head.title("Connectors")],
	update: ($, message) =>
		ConnectionsMessage.match(message, {
<<<<<<< HEAD
			PickedBot: ({ value }) => $.evolve({ bot: value }),
			Chose: ({ id }) => $.evolve({ chosen: id, asked: withoutFailure($.model.asked) }),
			TypedSearch: ({ value }) => $.evolve({ typed: value }),
			SubmittedSearch: () => $.evolve({ query: $.model.typed.trim(), pages: [null] }),
			ClickedNext: ({ page }) => $.evolve({ pages: [...$.model.pages, page] }),
			ClickedPrevious: () =>
				$.evolve({ pages: $.model.pages.length > 1 ? $.model.pages.slice(0, -1) : $.model.pages }),
			PickedCategory: ({ value }) => $.evolve({ category: value }),
			TypedServer: ({ value }) => $.evolve({ server: value }),
			ToggledOutside: ({ on }) => $.evolve({ bringsOutside: on }),
			ToggledOwn: ({ on }) => $.evolve({ own: on }),
			ClickedConnect: ({ owner, me }) => {
				const server = $.model.server.trim()
				if (isBusy($.model.asked) || owner === "" || server === "") {
					return $.model
				}
				if (!isHttpsAddress(server)) {
					return $.evolve({
						asked: ended("Its address isn't an https one, so Kira won't connect to it."),
					})
				}
				return $.evolve({ asked: BUSY }).run(
					StartConnection.make({
						owner,
=======
			TypedServer: ({ value }) => $.evolve({ server: value }),
			ToggledOutside: ({ on }) => $.evolve({ bringsOutside: on }),
			ToggledOwn: ({ on }) => $.evolve({ own: on }),
			ClickedConnect: ({ me }) => {
				const server = $.model.server.trim()
				if (isBusy($.model.asked) || server === "") {
					return $.model
				}
				return $.evolve({ asked: BUSY }).run(
					StartConnection.make({
						// the workspace's connection: a bot takes the ones it uses on its page
						owner: WORKSPACE,
>>>>>>> 5c19bfb98 (Connectors: connecting asks no bot, and what is made is the workspace's)
						server,
						bringsOutside: $.model.bringsOutside,
						ownAccount: $.model.own ? me : null,
					}).pipe(
						Command.match({
							onSuccess: () => ConnectionsMessage.Settled({ error: null, connected: true }),
							onFailure: (failure: typeof Failure.Type) =>
								ConnectionsMessage.Settled({ error: failureText(failure), connected: false }),
						}),
					),
				)
			},
<<<<<<< HEAD
=======
			ClickedForWorkspace: ({ connection }) => {
				const at = Option.getOrUndefined(AsyncResult.value($.queries.connections))?.find(
					(each) => each.id === connection,
				)
				if (at === undefined || isBusy($.model.asked)) {
					return $.model
				}
				return $.evolve({ asked: BUSY }).run(
					StartConnection.make({
						// a bot's own connects again as the workspace's: the same server, a new sign-in
						owner: WORKSPACE,
						server: at.server,
						bringsOutside: at.bringsOutside,
						ownAccount: null,
					}).pipe(
						Command.match({
							onSuccess: () => ConnectionsMessage.Settled({ error: null, connected: true }),
							onFailure: (failure: typeof Failure.Type) =>
								ConnectionsMessage.Settled({ error: failureText(failure), connected: false }),
						}),
					),
				)
			},
>>>>>>> 5c19bfb98 (Connectors: connecting asks no bot, and what is made is the workspace's)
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
				$.evolve({ asked: BUSY, chosen: "" }).run(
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
					? $.evolve({ asked: ended(error), server: "", chosen: "" })
					: $.evolve({ asked: ended(error) }),
		}),
	view: (h, model) => {
		const busy = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const bots = Option.getOrElse(AsyncResult.value(h.queries.bots), () => [])
<<<<<<< HEAD
		const mine = bots.filter((bot) => bot.owner === me?.email && bot.connected)
		// the wall is about one bot: the one chosen, else the one most recently connected to, else the first
		const chosenBot =
			model.bot !== "" && mine.some((bot) => bot.id === model.bot)
				? model.bot
				: (Option.getOrUndefined(AsyncResult.value(h.queries.connections))?.find(
						(each) => each.owner === mine[0]?.id,
					)?.owner ??
					mine[0]?.id ??
					"")
=======
>>>>>>> 5c19bfb98 (Connectors: connecting asks no bot, and what is made is the workspace's)
		const nameOfOwner = (owner: string) =>
			owner === WORKSPACE
				? "The workspace"
				: (bots.find((bot) => bot.id === owner)?.client ?? "A bot")
		// a disconnected one is gone, and its key with it: the list is what can still be used
		const connections = Option.getOrUndefined(AsyncResult.value(h.queries.connections))?.filter(
			(each) => each.state !== "disconnected",
		)
		// the workspace's connections, and the ones a bot was given before: theirs to change here
		const workspaceOnes = connections?.filter((each) => each.owner === WORKSPACE) ?? []
		const botsOwn = connections?.filter((each) => each.owner !== WORKSPACE) ?? []
		const people = peopleOf(h.queries.people)
		/** Whose own account it is, as the card says it: yours, or theirs by name. */
		const ownWords = (ownAccount: string) =>
			ownAccount === me?.email
				? " · your own account"
				: ` · ${people.find((person) => person.email === ownAccount)?.name ?? "someone else"}'s own account`
<<<<<<< HEAD
		const personName = (email: string) =>
			people.find((one) => one.email === email)?.name ?? "A teammate"
		const wall = Option.getOrUndefined(AsyncResult.value(h.queries.wall))
		// named and grouped as the automation builder's "Runs as" is: its own bots, then connected apps
		const ownChoices = runsAsChoices(
			mine,
			Option.getOrElse(AsyncResult.value(h.queries.hosted), () => []),
		)
		const rows =
			wall === undefined || wall._tag !== "Listed"
				? []
				: model.category === ""
					? wall.rows
					: wall.rows.filter((row) => row.categories.includes(model.category))
		const categories =
			wall === undefined || wall._tag !== "Listed"
				? []
				: [...new Set(wall.rows.flatMap((row) => row.categories))].sort()
		const chosenApp = model.chosen !== "" && model.chosen !== "custom" ? model.chosen : ""
		const drawer = connections?.find((each) => each.id === model.chosen)
		const owner = chosenBot
		// a teammate's connection: read here, changed by them in Settings
		const teammates =
			connections?.filter((each) => !mine.some((bot) => bot.id === each.owner)) ?? []

		/** A connected server's card: its logo, its name, how it stands. The drawer holds its tools. */
		const card = (connection: Connection) => {
			const pill = STATE_PILL[connection.state]
			const host = hostOf(connection.server)
			return h.li.key(connection.id).children(
				h.button
					.attrs({
						type: "button",
						"aria-label": `${connection.server}, ${pill.words}`,
						"aria-haspopup": "dialog",
						...sx(styles.card),
					})
					.on("click", ConnectionsMessage.Chose({ id: connection.id }))
					.children(
						h.span
							.attrs(sx(styles.cardHead))
							.children(
								logo(h, connection.id, connection.server, host),
								h.span.attrs(sx(styles.server)).children(connection.server),
							),
						Badge(h, { size: "sm", tone: pill.tone, emphasis: "soft" }).children(pill.words),
					),
			)
		}
		/** One app's tile of the wall. */
		const tileOf = (app: CatalogRow) => {
			const off = app.how !== null && !canConnect(app.how)
			const kind = [app.domain, ...app.categories].find((one) => one !== null && one !== "")
			const inside = [
				logo(h, app.id, app.name, app.domain ?? undefined, 40),
				h.span.attrs(sx(styles.tileName)).children(app.name),
				h.span.attrs(sx(styles.tileKind)).children(off ? (whyNot(app.how) ?? "") : (kind ?? "")),
			]
			return h.li.key(app.id).children(
				off
					? h.div
							.attrs({ title: whyNot(app.how) ?? "", ...sx(styles.tile, styles.tileOff) })
							.children(inside)
					: h.button
							.attrs({
								type: "button",
								"aria-label": `${app.name}${app.how === null ? "" : `, ${HOW_WORDS[app.how]}`}`,
								"aria-haspopup": "dialog",
								...sx(styles.tile),
							})
							.on("click", ConnectionsMessage.Chose({ id: app.id }))
							.children(inside),
			)
		}

		const customTile = h.li.key(":custom").children(
			h.button
				.attrs({
					type: "button",
					"aria-label": "Add a server by its address",
					"aria-haspopup": "dialog",
					...sx(styles.tile),
				})
				.on("click", ConnectionsMessage.Chose({ id: "custom" }))
				.children(
					h.span.attrs(sx(styles.tileName)).children("+ Add custom MCP"),
					h.span.attrs(sx(styles.tileKind)).children("any server"),
				),
		)

		/** A connection's tools and choices, as the drawer holds them. */
		const detail = (connection: Connection) => {
			const out = new Set(model.leftOut[connection.id] ?? [])
			// someone's own account is theirs to change: anyone else sees it, and changes nothing
			const theirs = connection.ownAccount !== null && connection.ownAccount !== me?.email
			return h.div.attrs(sx(styles.body)).children(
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
										.on("click", ConnectionsMessage.ClickedReconnect({ connection: connection.id }))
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

		/** The form for a server by its address, as the custom tile's sheet holds it. */
=======
>>>>>>> 5c19bfb98 (Connectors: connecting asks no bot, and what is made is the workspace's)
		const form = h.form
			.attrs({ "aria-label": "Connect a server", ...sx(styles.form) })
			.on("submit", ConnectionsMessage.ClickedConnect({ me: me?.email ?? null }))
			.children(
				h.p
					.attrs(sx(styles.warn))
					.children(
						"Calendars, inboxes and trackers carry text written by people outside Kira. Connecting a server shares its tools with the bots that take it: you say which on each bot's page.",
					),
<<<<<<< HEAD
				mine.length === 0
					? h.p
							.attrs(sx(styles.warn))
							.children("Connect or make a bot first: a server is given to a bot.")
					: FormField(h, { id: "connection-owner", label: "Bot" }, (attrs) =>
							Select(h, { size: "sm" })
								.attrs(attrs)
								.value(owner)
								.on("change", ({ value }) => ConnectionsMessage.PickedBot({ value }))
								.children(runsAsOptions(h, ownChoices, owner)),
						),
=======
>>>>>>> 5c19bfb98 (Connectors: connecting asks no bot, and what is made is the workspace's)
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
							disabled: busy || model.server.trim() === "" ? "" : undefined,
						})
						.children("Connect"),
				),
			)
<<<<<<< HEAD

		/** A kind's chip, lit while it is the one the wall is narrowed to. */
		const chip = (on: boolean) => sx(styles.chip, on && styles.chipOn)

		return Page(
			h,
			{ trail: [{ label: "Connectors" }] },
=======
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
					connection.owner === WORKSPACE
						? h.div.attrs({ hidden: "" })
						: ConnectionKey(h, { key: `key:${connection.id}`, props: { id: connection.id } }),
					// or an account: signed in at the app's own page, and back here with the app connected
					connection.owner === WORKSPACE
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
					// a bot's own connection connects again as the workspace's: the same server, its
					// tools to read and confirm afresh
					connection.owner === WORKSPACE || theirs || connection.state === "disconnected"
						? h.div.attrs({ hidden: "" })
						: h.div.attrs(sx(styles.actions)).children(
								Button(h, { size: "sm" })
									.attrs({ disabled: busy ? "" : undefined })
									.on(
										"click",
										ConnectionsMessage.ClickedForWorkspace({ connection: connection.id }),
									)
									.children("Connect for the workspace"),
							),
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
				trail: [{ label: "Connectors" }],
			},
>>>>>>> 5c19bfb98 (Connectors: connecting asks no bot, and what is made is the workspace's)
			PageColumn(
				h,
				{ style: part.body },
				h.p.attrs(sx(styles.lede)).children("Let your bots use other apps."),
				mine.length === 0
					? h.p
							.attrs(sx(styles.warn))
							.children("Connect or make a bot first: an app is given to a bot.")
					: FormField(h, { id: "connectors-bot", label: "Bot" }, (attrs) =>
							Select(h, { size: "sm" })
								.attrs(attrs)
								.value(chosenBot)
								.on("change", ({ value }) => ConnectionsMessage.PickedBot({ value }))
								.children(runsAsOptions(h, ownChoices, chosenBot)),
						),
				h.h2.attrs(sx(styles.section)).children("Connected"),
				connections === undefined
					? loading(h, h.queries.connections)
					: h.div.attrs(sx(styles.body)).children(
							connections.filter((each) => each.owner === chosenBot).length === 0
								? h.p.attrs(sx(styles.note)).children("Nothing is connected to this bot yet.")
								: h.ul
										.attrs({ "aria-label": "Connected", ...sx(styles.cards) })
										.children(connections.filter((each) => each.owner === chosenBot).map(card)),
							// a teammate's connection is theirs to change: it is here to read, in a drawer of its own
							...(teammates.length > 0
								? [
										h.h3.key(":shared").attrs(sx(styles.section)).children("Teammates' bots"),
										h.ul
											.key(":shared-list")
											.attrs({ "aria-label": "Teammates' bots", ...sx(styles.cards) })
											.children(teammates.map(card)),
									]
								: []),
						),
				h.h2.attrs(sx(styles.section)).children("Add an app"),
				failed === null
					? h.div.attrs({ hidden: "" })
					: InlineNotice(h, { tone: "danger", text: failed }),
<<<<<<< HEAD
				h.form
					.attrs({ "aria-label": "Find an app", role: "search" })
					.on("submit", ConnectionsMessage.SubmittedSearch())
					.children(
						Input(h, { size: "sm" })
							.attrs({ "aria-label": "Search apps", type: "search", placeholder: "Search by name" })
							.value(model.typed)
							.on("input", ({ value }) => ConnectionsMessage.TypedSearch({ value })),
					),
				categories.length > 0 &&
					h.div.attrs({ role: "group", "aria-label": "Kinds", ...sx(styles.chips) }).children(
						h.button
							.key(":all")
							.attrs({ type: "button", ...chip(model.category === "") })
							.on("click", ConnectionsMessage.PickedCategory({ value: "" }))
							.children("All"),
						categories.map((one) =>
							h.button
								.key(one)
								.attrs({ type: "button", ...chip(model.category === one) })
								.on("click", ConnectionsMessage.PickedCategory({ value: one }))
								.children(one),
						),
					),
				// the wall: every app the service lists, and first the tile for a server by its address,
				// which stands however the list stands
				h.ul
					.attrs({ "aria-label": "Apps", ...sx(styles.wall) })
					.children([
						customTile,
						...(wall === undefined ? [] : wall._tag === "Listed" ? rows.map(tileOf) : []),
					]),
				wall === undefined
					? AsyncResult.isFailure(h.queries.wall)
						? h.p.attrs(sx(styles.note)).children("The list couldn't be read just now; try again.")
						: SkeletonList(h, { label: "Reading the apps", shape: "rows" })
					: wall._tag === "Unavailable"
						? h.p
								.attrs(sx(styles.note))
								.children(
									"The agent service has no list of apps, so connect a server by its address.",
								)
						: rows.length === 0
							? h.p.attrs(sx(styles.note)).children("No app matches that.")
							: h.div.attrs({ hidden: "" }),
				wall !== undefined &&
					wall._tag === "Listed" &&
					h.div.attrs(sx(styles.actions)).children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ "aria-disabled": model.pages.length > 1 ? "false" : "true" })
							.on("click", ConnectionsMessage.ClickedPrevious())
							.children("Previous"),
						wall.next !== null &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", ConnectionsMessage.ClickedNext({ page: wall.next }))
								.children("Next"),
					),
=======
				connections === undefined
					? loading(h, h.queries.connections)
					: connections.length === 0
						? h.p.attrs(sx(part.empty)).children("No servers are connected yet.")
						: h.div.attrs(sx(styles.body)).children(
								workspaceOnes.length === 0
									? h.p.attrs(sx(part.empty)).children("Nothing is connected yet.")
									: h.ul
											.attrs({ "aria-label": "Connections", ...sx(part.list) })
											.children(workspaceOnes.map(card)),
								// a connection given to a bot from before is that bot's own: read here, with a
								// press that connects the same server for the workspace
								...(botsOwn.length > 0
									? [
											h.h3.attrs(sx(styles.section)).children("Bots' own"),
											h.ul
												.attrs({ "aria-label": "Bots' own", ...sx(part.list) })
												.children(botsOwn.map(card)),
										]
									: []),
							),
>>>>>>> 5c19bfb98 (Connectors: connecting asks no bot, and what is made is the workspace's)
			),
			Sheet(h, {
				key: "connect-custom",
				open: model.chosen === "custom",
				side: "end",
				size: "sm",
				title: "Add a server by its address",
				description: "Its tools are checked first, and none is listed until you have read them.",
				onOpenChange: (open) => ConnectionsMessage.Chose({ id: open ? "custom" : "" }),
				children: [form],
			}),
			Sheet(h, {
				key: "connect-app",
				open: chosenApp !== "",
				side: "end",
				size: "sm",
				title: "Connect an app",
				description: "Its tools are checked first, and none is listed until you have read them.",
				onOpenChange: (open) => ConnectionsMessage.Chose({ id: open ? chosenApp : "" }),
				children: [
					chosenApp === ""
						? h.div.attrs({ hidden: "" })
						: ConnectForm(h, {
								key: chosenApp,
								props: { id: chosenApp, open: chosenApp !== "" },
								onEmit: only({ Connected: () => ConnectionsMessage.Chose({ id: "" }) }),
							}),
				],
			}),
			Sheet(h, {
				key: "connection-drawer",
				open: drawer !== undefined,
				side: "end",
				size: "md",
				title:
					drawer === undefined
						? ""
						: `${drawer.server} · ${nameOfOwner(drawer.owner)}${drawer.ownAccount === null ? "" : ownWords(drawer.ownAccount)}`,
				description:
					drawer === undefined || drawer.ownAccount === null
						? "What it may do there, and what each thing asks first."
						: `Its tools, and the account of ${personName(drawer.ownAccount)} they run under.`,
				onOpenChange: (open) => ConnectionsMessage.Chose({ id: open ? (drawer?.id ?? "") : "" }),
				children: [drawer === undefined ? h.div.attrs({ hidden: "" }) : detail(drawer)],
			}),
		)
	},
})
