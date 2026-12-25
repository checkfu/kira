import { appNameOf, mayBringOutside, WORKSPACE } from "@kira/board/Connections"
import type { Connection as BotConnection } from "@kira/board/Connections"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { ConnectionAttach, ConnectionsOf, failureText, GetMe, HostedBots, People } from "../Kira.ts"
import { askAnAdmin, peopleOf } from "../kira/Selectors.ts"
import type { Failure } from "../kira/Client.ts"
import { AppWall, hostOf, logo } from "./AppWall.ts"
import { ConnectForm } from "./ConnectApp.ts"
import { withAccount } from "./AccountNames.ts"
import { holdsNote } from "./Choices.ts"
import { CustomServerForm, pillOf } from "./ConnectionsParts.ts"
import { AppRoute } from "../routes.ts"
import { part as settings } from "../settings/parts.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Sheet } from "../ui/uicontext/components/Sheet.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "../StillOpen.ts"

// The outside apps a bot takes its tools from. What is connected on the Connections page is the
// workspace's: here its person says which of it this bot takes, and connects an app the workspace
// has none of yet, picking it from the same wall the Connections page shows, or giving a server's
// address. A connection given to this bot from before is its own, and reads here with nothing to
// change.

export const BotConnectionsMessage = UiSchema.TaggedEnum({
	ToggledTake: { id: Schema.String, on: Schema.Boolean },
	ClickedConnect: {},
	PickedAppWall: { id: Schema.String },
	ClickedCustomWall: {},
	/** the sheet was shut: it keeps nothing */
	ClosedSheet: {},
	/** a form connected one: it is the workspace's, and this bot has it */
	ConnectedCustomServerForm: {},
	ConnectedConnectForm: {},
	SucceededConnectionAttach: {},
	FailedConnectionAttach: { error: Schema.String },
})

/** What the sheet in the corner shows: the wall of apps, one app's form, or the form for a server by its address. */
const Shown = Schema.Union([
	Schema.TaggedStruct("Wall", {}),
	Schema.TaggedStruct("App", { id: Schema.String }),
	Schema.TaggedStruct("Custom", {}),
])

const styles = stylex.create({
	rows: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	row: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		paddingBlock: 4,
	},
	// on a phone what is said of an app goes under its name, which is never squeezed out
	words: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "baseline",
		columnGap: 8,
		flexGrow: 1,
		minWidth: 0,
	},
	server: {
		maxWidth: "100%",
		fontSize: font.base,
		color: color.fg,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	ownMark: { fontSize: font.sm, color: color.muted, whiteSpace: "nowrap" },
	actions: { display: "flex", alignItems: "center", gap: 8, marginBlockStart: space.sm },
	spread: { marginInlineStart: "auto" },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	// in line with the words of the row above it, past its logo
	underRow: { marginInlineStart: 36 },
})

export const BotConnections = Html.component({
	name: "BotConnections",
	props: Schema.Struct({
		bot: Schema.String,
		name: Schema.String,
	}),
	model: Schema.Struct({
		/** the sheet: shut (null), or open on one of its three */
		shown: Schema.NullOr(Shown),
		asked: Asked,
	}),
	message: BotConnectionsMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		connections: { query: ConnectionsOf, args: () => ({}) },
		hosted: { query: HostedBots, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({ shown: null, asked: IDLE }),
	update: ($, message) =>
		BotConnectionsMessage.match(message, {
			ToggledTake: ({ id, on }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							ConnectionAttach.make({ id, bot: $.props.bot, on }).pipe(
								Command.match({
									onSuccess: () => BotConnectionsMessage.SucceededConnectionAttach(),
									onFailure: (failure: typeof Failure.Type) =>
										BotConnectionsMessage.FailedConnectionAttach({ error: failureText(failure) }),
								}),
							),
						),
			ClickedConnect: () => $.evolve({ shown: { _tag: "Wall" } }),
			PickedAppWall: ({ id }) => $.evolve({ shown: { _tag: "App", id } }),
			ClickedCustomWall: () => $.evolve({ shown: { _tag: "Custom" } }),
			ClosedSheet: () => $.evolve({ shown: null }),
			// connected: back to the wall, to connect another, or shut the sheet and take what was connected
			ConnectedCustomServerForm: () => $.evolve({ shown: { _tag: "Wall" } }),
			ConnectedConnectForm: () => $.evolve({ shown: { _tag: "Wall" } }),
			SucceededConnectionAttach: () => $.evolve({ asked: ended(null) }),
			FailedConnectionAttach: ({ error }) => $.evolve({ asked: ended(error) }),
		}),
	view: (h, model) => {
		const failed = failureOf(model.asked)
		const bot = { id: h.props.bot, name: h.props.name }
		// a disconnected one is gone, and its key with it: the list is what can still be used
		const connections = Option.getOrUndefined(stillOpen(h.queries.connections))?.filter(
			(each) => each.state !== "disconnected",
		)
		// its own from before, and the workspace's: taken ones first, then the rest to take
		const me = Option.getOrUndefined(stillOpen(h.queries.me))
		const people = peopleOf(h.queries.people)
		const ask = askAnAdmin(h.queries.me, h.queries.people)
		const personName = (email: string) =>
			people.find((one) => one.email === email)?.name ?? "A teammate"
		/** The account a connection runs under, as the row says it. */
		const accountWords = (ownAccount: string | null) =>
			ownAccount === null
				? "Team account"
				: ownAccount === me?.email
					? "Your account"
					: `${personName(ownAccount)}'s account`
		const own = connections?.filter((each) => each.owner === h.props.bot) ?? []
		const workspace = connections?.filter((each) => each.owner === WORKSPACE) ?? []
		const taken = workspace.filter((each) => each.attached.includes(h.props.bot))
		const rest = workspace.filter((each) => !each.attached.includes(h.props.bot))
		/** Someone else's own account serves their bots alone: here it is only let go. */
		const theirs = (connection: BotConnection) =>
			connection.ownAccount !== null && connection.ownAccount !== me?.email
		const mode = Option.getOrElse(stillOpen(h.queries.hosted), () => []).find(
			(each) => each.id === h.props.bot,
		)?.mode
		const bringing = [...own, ...taken].filter(mayBringOutside)
		const holds =
			mode === undefined
				? null
				: holdsNote(mode, bringing.map(appNameOf), {
						own: own.some(mayBringOutside),
						admins:
							ask !== null &&
							taken.some((each) => mayBringOutside(each) && each.ownAccount !== me?.email),
					})
		const line = (connection: BotConnection, mark?: string) =>
			h.div.attrs(sx(styles.row)).children(
				logo(h, connection.id, connection.server, hostOf(connection.server)),
				h.span.attrs(sx(styles.words)).children(
					h.span
						.attrs(sx(styles.server))
						.children(withAccount(connection.server, connection.label)),
					h.span.attrs(sx(styles.ownMark)).children(accountWords(connection.ownAccount)),
					mark !== undefined && h.span.attrs(sx(styles.ownMark)).children(mark),
					// its key, its sign-in and its tools are given on its card there
					connection.state !== "working" &&
						h.a
							.attrs({
								href: AppRoute.BotsConnections.href(),
								...sx(styles.ownMark, settings.inlineLink),
							})
							.children(`${pillOf(connection).words}, in Connections`),
				),
				h.span.attrs(sx(styles.spread)).children(
					// the workspace's are the ones to take and let go: one already this bot's
					// own is only named here
					connection.owner === WORKSPACE && (!theirs(connection) || taken.includes(connection))
						? Switch(h, {
								ariaLabel: `Take ${withAccount(connection.server, connection.label)}`,
								checked: taken.some((each) => each.id === connection.id),
								onToggle: (on) => BotConnectionsMessage.ToggledTake({ id: connection.id, on }),
							})
						: h.span.attrs({ hidden: "" }),
				),
			)
		/** Its line, with the plain word under it when it is someone else's account. */
		const row = (connection: BotConnection, mark?: string) =>
			h.li
				.key(connection.id)
				.children(
					line(connection, mark),
					connection.ownAccount !== null &&
						theirs(connection) &&
						h.p
							.attrs(sx(styles.note, styles.underRow))
							.children(`Only ${personName(connection.ownAccount)}'s bots can use it.`),
				)
		return h.div.attrs({}).children(
			connections === undefined
				? h.p.attrs(sx(styles.note)).children("Reading its apps…")
				: h.div
						.attrs({})
						.children(
							own.length === 0 && taken.length === 0
								? h.p.attrs(sx(styles.note)).children("It uses no app yet.")
								: h.ul
										.attrs({ "aria-label": "Its apps", ...sx(styles.rows) })
										.children([
											...own.map((each) => row(each, "this bot's own")),
											...taken.map((each) => row(each)),
										]),
							holds !== null && h.p.attrs(sx(styles.note)).children(holds),
							rest.length > 0 &&
								h.div
									.attrs({})
									.children(
										h.p.attrs(sx(styles.note)).children("Also connected for the workspace:"),
										h.ul
											.attrs({ "aria-label": "The workspace's other apps", ...sx(styles.rows) })
											.children(rest.map((each) => row(each))),
									),
						),
			failed === null
				? h.div.attrs({ hidden: "" })
				: InlineNotice(h, { tone: "danger", text: failed, comesIntoView: true }),
			h.div.attrs(sx(styles.actions)).children(
				Button(h, { size: "sm", emphasis: "outline" })
					.attrs({ disabled: ask === null ? undefined : "" })
					.on("click", BotConnectionsMessage.ClickedConnect())
					.children("Connect an app"),
				// connecting is an admin's, for the whole workspace; which it takes stays its person's
				ask !== null && h.p.attrs(sx(styles.note)).children(ask),
			),
			Sheet(h, {
				key: `connect:${h.props.bot}`,
				open: model.shown !== null,
				side: "end",
				size: "sm",
				title: `Connect an app for ${h.props.name}`,
				description: "It is connected for the whole workspace.",
				onOpenChange: (open) =>
					open ? BotConnectionsMessage.ClickedConnect() : BotConnectionsMessage.ClosedSheet(),
				children: [
					model.shown?._tag === "App"
						? ConnectForm(h, {
								key: model.shown.id,
								props: { id: model.shown.id, open: true, bot },
								onEmit: only({ Connected: () => BotConnectionsMessage.ConnectedConnectForm() }),
							})
						: model.shown?._tag === "Custom"
							? CustomServerForm(h, {
									key: "custom-server",
									props: { me: me?.email ?? null, bot },
									onEmit: only({
										Connected: () => BotConnectionsMessage.ConnectedCustomServerForm(),
									}),
								})
							: AppWall(h, {
									key: `wall:${h.props.bot}`,
									onEmit: only({
										PickedApp: ({ id }) => BotConnectionsMessage.PickedAppWall({ id }),
										ClickedCustom: () => BotConnectionsMessage.ClickedCustomWall(),
									}),
								}),
				],
			}),
		)
	},
})
