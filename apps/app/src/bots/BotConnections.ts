import { WORKSPACE } from "@kira/board/Connections"
import type { Connection as BotConnection } from "@kira/board/Connections"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { ConnectionAttach, ConnectionsOf, failureText, GetMe, People } from "../Kira.ts"
import { peopleOf } from "../kira/Selectors.ts"
import type { Failure } from "../kira/Client.ts"
import { AppWall, hostOf, logo } from "./AppWall.ts"
import { ConnectForm } from "./ConnectApp.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Sheet } from "../ui/uicontext/components/Sheet.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"

// The outside apps a bot takes its tools from. What is connected on the Connectors page is the
// workspace's: here its person says which of it this bot takes, and connects an app the workspace
// has none of yet, picking it from the same wall the Connectors page shows. A connection given to
// this bot from before is its own, and reads here with nothing to change.

const Message = UiSchema.TaggedEnum({
	ToggledTake: { id: Schema.String, on: Schema.Boolean },
	ClickedConnect: {},
	Closed: {},
	PickedApp: { id: Schema.String },
	LeftApp: {},
	Settled: { error: Schema.NullOr(Schema.String) },
})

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
	server: {
		fontSize: font.base,
		color: color.fg,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	ownMark: { fontSize: font.sm, color: color.muted, whiteSpace: "nowrap" },
	actions: { display: "flex", gap: 8, marginBlockStart: space.sm },
	spread: { marginInlineStart: "auto" },
	rowWrap: { display: "flex", flexDirection: "column", paddingBlock: 2 },
	headsUp: { margin: 0, marginInlineStart: 36, fontSize: font.sm, color: color.muted },
})

export const BotConnections = Html.component({
	name: "BotConnections",
	props: Schema.Struct({
		bot: Schema.String,
		name: Schema.String,
	}),
	model: Schema.Struct({
		open: Schema.Boolean,
		/** the app of the catalogue chosen in the wall, "custom", or "" */
		app: Schema.String,
		asked: Asked,
	}),
	message: Message,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		connections: { query: ConnectionsOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({ open: false, app: "", asked: IDLE }),
	update: ($, message) =>
		Message.match(message, {
			ToggledTake: ({ id, on }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							ConnectionAttach.make({ id, bot: $.props.bot, on }).pipe(
								Command.match({
									onSuccess: () => Message.Settled({ error: null }),
									onFailure: (failure: typeof Failure.Type) =>
										Message.Settled({ error: failureText(failure) }),
								}),
							),
						),
			ClickedConnect: () => $.evolve({ open: true, app: "" }),
			Closed: () => $.evolve({ open: false, app: "" }),
			PickedApp: ({ id }) => $.evolve({ app: id }),
			LeftApp: () => $.evolve({ app: "" }),
			Settled: ({ error }) =>
				error === null ? $.evolve({ asked: ended(null) }) : $.evolve({ asked: ended(error) }),
		}),
	view: (h, model) => {
		const failed = failureOf(model.asked)
		// a disconnected one is gone, and its key with it: the list is what can still be used
		const connections = Option.getOrUndefined(AsyncResult.value(h.queries.connections))?.filter(
			(each) => each.state !== "disconnected",
		)
		// its own from before, and the workspace's: taken ones first, then the rest to take
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const people = peopleOf(h.queries.people)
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
		const row = (connection: BotConnection, mark?: string) =>
			h.li
				.key(connection.id)
				.attrs(sx(styles.row))
				.children(
					logo(h, connection.id, connection.server, hostOf(connection.server)),
					h.span
						.attrs(sx(styles.server))
						.children(
							connection.server,
							h.span.attrs(sx(styles.ownMark)).children(accountWords(connection.ownAccount)),
						),
					mark !== undefined && h.span.attrs(sx(styles.ownMark)).children(mark),
					h.span.attrs(sx(styles.spread)).children(
						// the workspace's are the ones to take and let go: one already this bot's
						// own is only named here
						connection.owner === WORKSPACE
							? Switch(h, {
									ariaLabel: `Take ${connection.server}`,
									checked: taken.some((each) => each.id === connection.id),
									onToggle: (on) => Message.ToggledTake({ id: connection.id, on }),
								})
							: h.span.attrs({ hidden: "" }),
					),
				)
		/** A taken row, with the plain word under it when the bot acts as someone else. */
		const rowOf = (connection: BotConnection, asSomeone: boolean) =>
			asSomeone
				? h.li
						.key(connection.id)
						.attrs(sx(styles.rowWrap))
						.children(
							row(connection),
							h.p
								.attrs(sx(styles.headsUp))
								.children(
									`This bot will act as ${personName(connection.ownAccount ?? "")} in ${
										hostOf(connection.server) ?? connection.server
									}.`,
								),
						)
				: row(connection)
		return h.div.attrs({}).children(
			connections === undefined
				? h.p.attrs(sx(styles.headsUp)).children("Reading its apps…")
				: h.div
						.attrs({})
						.children(
							own.length === 0 && taken.length === 0
								? h.p
										.attrs(sx(styles.headsUp))
										.children("No app is taken yet. Connect one, or take one the workspace has.")
								: h.ul
										.attrs({ "aria-label": "Its apps", ...sx(styles.rows) })
										.children([
											...own.map((each) => row(each, "this bot's own")),
											...taken.map((each) =>
												rowOf(each, each.ownAccount !== null && each.ownAccount !== me?.email),
											),
										]),
							rest.length > 0 &&
								h.div
									.attrs({})
									.children(
										h.p
											.attrs(sx(styles.headsUp))
											.children("The workspace also has, not taken yet:"),
										h.ul
											.attrs({ "aria-label": "The workspace's other apps", ...sx(styles.rows) })
											.children(rest.map((each) => row(each))),
									),
						),
			failed === null
				? h.div.attrs({ hidden: "" })
				: InlineNotice(h, { tone: "danger", text: failed }),
			h.div
				.attrs(sx(styles.actions))
				.children(
					Button(h, { size: "sm", emphasis: "outline" })
						.on("click", Message.ClickedConnect())
						.children("Connect an app"),
				),
			Sheet(h, {
				key: `connect:${h.props.bot}`,
				open: model.open,
				side: "end",
				size: "sm",
				title: `Connect an app for ${h.props.name}`,
				description:
					"It is the workspace's: this bot takes it here, its person takes it for others where theirs are.",
				onOpenChange: (open) => (open ? Message.ClickedConnect() : Message.Closed()),
				children: [
					model.app === ""
						? AppWall(h, {
								key: `wall:${h.props.bot}`,
								onEmit: only({ Picked: ({ id }) => Message.PickedApp({ id }) }),
							})
						: model.app !== "custom"
							? ConnectForm(h, {
									key: model.app,
									props: { id: model.app, open: model.open },
									onEmit: only({ Connected: () => Message.LeftApp() }),
								})
							: h.p
									.attrs(sx(styles.headsUp))
									.children("A server by its address is connected on the Connectors page."),
				],
			}),
		)
	},
})
