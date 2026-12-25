import { appNameOf, WORKSPACE } from "@kira/board/Connections"
import type { Connection } from "@kira/board/Connections"
import { NO_HOST } from "@kira/board/CodeSessions"
import { Command, Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { Option, Schema } from "effect"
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
import {
	Bots,
	ConfirmTools,
	ConnectionsOf,
	DisconnectTool,
	failureText,
	GetMe,
	NameTool,
	People,
	ReconnectTool,
	SetBringsOutside,
	SetToolPolicy,
	LabelConnection,
	StartConnection,
} from "../Kira.ts"
import type { Failure } from "../kira/Client.ts"
import { hasAgentService, ModelKeysOf } from "../ModelKeys.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { Sheet } from "../ui/uicontext/components/Sheet.ts"
import { AppWall } from "./AppWall.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { askAnAdmin, isAdmin, peopleOf } from "../kira/Selectors.ts"
import { lookingOf, lookingSource } from "../Looking.ts"
import { plural } from "../Plural.ts"
import { loading, part } from "./parts.ts"
import { ConnectForm } from "./ConnectApp.ts"
import { withAccount } from "./AccountNames.ts"

// Connections: the outside apps the workspace gives its bots. Connecting asks no bot: what is
// connected here is the workspace's, and a bot takes the ones it uses on its page. A bot's own
// connection from before is here to read, marked as its own, with a press that connects the same
// server for the workspace. The wall lists the apps the agent service knows, with a tile for any
// other server by its address; a tile opens what connecting it needs, a card its tools and choices.

import {
	ConnectionsMessage,
	connectionCard,
	connectionDetail,
	CustomServerForm,
	pillOf,
	styles,
} from "./ConnectionsParts.ts"
import type { View } from "./ConnectionsParts.ts"
import { stillOpen } from "../StillOpen.ts"

/**
 * What stands open over the page: the form for a server by its address, an app's form, a
 * connection's drawer, or whether to disconnect it.
 */
const Open = Schema.Union([
	Schema.TaggedStruct("Custom", {}),
	Schema.TaggedStruct("App", { id: Schema.String }),
	Schema.TaggedStruct("Drawer", { id: Schema.String }),
	Schema.TaggedStruct("Disconnecting", { id: Schema.String, server: Schema.String }),
])

/** Whether a connection waits for a person: it stopped working, or its tools are to be confirmed. */
const wants = (connection: Connection) => pillOf(connection).tone === "warning"

export const Connections = Html.component({
	name: "Connections",
	reads: { locale: localeSource, looking: lookingSource },
	model: Schema.Struct({
		/** what stands open: a sheet, a drawer or a question; null, the page alone */
		open: Schema.NullOr(Open),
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
		keys: { query: ModelKeysOf, args: () => ({}) },
	},
}).make({
	init: () => ({ open: null, leftOut: {}, filter: {}, named: {}, asked: IDLE }),
	head: () => [Head.title("Connections")],
	update: ($, message) =>
		ConnectionsMessage.match(message, {
			ClickedCard: ({ id }) =>
				$.evolve({ open: { _tag: "Drawer", id }, asked: withoutFailure($.model.asked) }),
			ClickedCustomWall: () =>
				$.evolve({ open: { _tag: "Custom" }, asked: withoutFailure($.model.asked) }),
			PickedAppWall: ({ id }) =>
				$.evolve({ open: { _tag: "App", id }, asked: withoutFailure($.model.asked) }),
			ClosedSheet: () => $.evolve({ open: null }),
			// a form connected one: its sheet closes, and the new connection's card is in the list
			ConnectedCustomServerForm: () => $.evolve({ open: null }),
			ConnectedConnectForm: () => $.evolve({ open: null }),
			ClickedForWorkspace: ({ connection }) => {
				const at = Option.getOrUndefined(stillOpen($.queries.connections))?.find(
					(each) => each.id === connection,
				)
				if (at === undefined || isBusy($.model.asked)) {
					return $.model
				}
				return $.evolve({ asked: BUSY }).run(
					StartConnection.make({
						owner: WORKSPACE,
						server: at.server,
						bringsOutside: at.bringsOutside,
						ownAccount: null,
						label: null,
						other: null,
					}).pipe(
						Command.match({
							onSuccess: () => ConnectionsMessage.SucceededStartConnection(),
							onFailure: (failure: typeof Failure.Type) =>
								ConnectionsMessage.FailedStartConnection({ error: failureText(failure) }),
						}),
					),
				)
			},
			NamedAccount: ({ connection, was, to }) => {
				const label = to.trim() === "" ? null : to.trim()
				return label === was || isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							LabelConnection.make({ id: connection, was, to: label }).pipe(
								Command.match({
									onSuccess: () => ConnectionsMessage.SucceededLabelConnection(),
									onFailure: (failure: typeof Failure.Type) =>
										ConnectionsMessage.FailedLabelConnection({ error: failureText(failure) }),
								}),
							),
						)
			},
			ToggledTool: ({ connection, tool, on }) => {
				const out = ($.model.leftOut[connection] ?? []).filter((name) => name !== tool)
				return $.evolve({
					leftOut: { ...$.model.leftOut, [connection]: on ? out : [...out, tool] },
				})
			},
			ClickedConfirm: ({ connection, was }) => {
				const found =
					Option.getOrUndefined(stillOpen($.queries.connections))?.find(
						(each) => each.id === connection,
					)?.found ?? []
				const out = new Set($.model.leftOut[connection] ?? [])
				return $.evolve({ asked: BUSY }).run(
					ConfirmTools.make({
						id: connection,
						was,
						tools: found.map((tool) => tool.name).filter((name) => !out.has(name)),
					}).pipe(
						Command.match({
							onSuccess: () => ConnectionsMessage.SucceededConfirmTools(),
							onFailure: (failure: typeof Failure.Type) =>
								ConnectionsMessage.FailedConfirmTools({ error: failureText(failure) }),
						}),
					),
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
							SetToolPolicy.make({ connection, tool, was, to }).pipe(
								Command.match({
									onSuccess: () => ConnectionsMessage.SucceededSetToolPolicy(),
									onFailure: (failure: typeof Failure.Type) =>
										ConnectionsMessage.FailedSetToolPolicy({ error: failureText(failure) }),
								}),
							),
						),
			ToggledOutside: ({ connection, to }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							SetBringsOutside.make({ id: connection, was: !to, to }).pipe(
								Command.match({
									onSuccess: () => ConnectionsMessage.SettledOutside({ error: null }),
									onFailure: (failure: typeof Failure.Type) =>
										ConnectionsMessage.SettledOutside({ error: failureText(failure) }),
								}),
							),
						),
			SettledOutside: ({ error }) => $.evolve({ asked: ended(error) }),
			ClickedReconnect: ({ connection }) =>
				$.evolve({ asked: BUSY }).run(
					ReconnectTool.make({ id: connection }).pipe(
						Command.match({
							onSuccess: () => ConnectionsMessage.SucceededReconnectTool(),
							onFailure: (failure: typeof Failure.Type) =>
								ConnectionsMessage.FailedReconnectTool({ error: failureText(failure) }),
						}),
					),
				),
			ClickedDisconnect: ({ id, server }) =>
				$.evolve({ open: { _tag: "Disconnecting", id, server } }),
			// kept: back to its drawer
			CanceledDisconnect: () =>
				$.model.open?._tag === "Disconnecting"
					? $.evolve({ open: { _tag: "Drawer", id: $.model.open.id } })
					: $.model,
			ConfirmedDisconnect: () => {
				const open = $.model.open
				if (open?._tag !== "Disconnecting") {
					return $.model
				}
				const { id, server } = open
				return $.evolve({ asked: BUSY, open: null }).run(
					DisconnectTool.make({ id }).pipe(
						Command.match({
							onSuccess: () => ConnectionsMessage.SucceededDisconnectTool({ server }),
							onFailure: (failure: typeof Failure.Type) =>
								ConnectionsMessage.FailedDisconnectTool({ error: failureText(failure) }),
						}),
					),
				)
			},
			SucceededDisconnectTool: ({ server }) =>
				$.evolve({ asked: ended(null) }).send(
					ToastProvider,
					showToast({
						id: "bot-connections:disconnected",
						title: `Disconnected ${server}.`,
						variant: "success",
					}),
				),
			SucceededStartConnection: () => $.evolve({ asked: ended(null), open: null }),
			SucceededLabelConnection: () => $.evolve({ asked: ended(null) }),
			FailedLabelConnection: ({ error }) => $.evolve({ asked: ended(error) }),
			SucceededConfirmTools: () => $.evolve({ asked: ended(null) }),
			SucceededSetToolPolicy: () => $.evolve({ asked: ended(null) }),
			SucceededReconnectTool: () => $.evolve({ asked: ended(null) }),
			FailedStartConnection: ({ error }) => $.evolve({ asked: ended(error) }),
			FailedConfirmTools: ({ error }) => $.evolve({ asked: ended(error) }),
			FailedSetToolPolicy: ({ error }) => $.evolve({ asked: ended(error) }),
			FailedReconnectTool: ({ error }) => $.evolve({ asked: ended(error) }),
			FailedDisconnectTool: ({ error }) => $.evolve({ asked: ended(error) }),
		}),
	view: (h, model) => {
		const busy = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const me = Option.getOrUndefined(stillOpen(h.queries.me))
		const bots = Option.getOrElse(stillOpen(h.queries.bots), () => [])
		const mine = bots.filter((bot) => bot.owner === me?.email && bot.connected)
		const nameOfOwner = (owner: string) =>
			owner === WORKSPACE
				? "The workspace"
				: (bots.find((bot) => bot.id === owner)?.client ?? "A bot")
		// a disconnected one is gone, and its key with it: the list is what can still be used, first
		// the ones that want something of a person
		const connections = Option.getOrUndefined(stillOpen(h.queries.connections))
			?.filter((each) => each.state !== "disconnected")
			.toSorted((one, other) => Number(wants(other)) - Number(wants(one)))
		const people = peopleOf(h.queries.people)
		/** The account a connection runs under, as the wall's card says it. */
		const accountWords = (connection: Connection) =>
			connection.ownAccount === null
				? "Team account"
				: connection.ownAccount === me?.email
					? "Your account"
					: `${personName(connection.ownAccount)}'s account`
		const personName = (email: string) =>
			people.find((one) => one.email === email)?.name ?? "A teammate"
		const open = model.open
		const app = open?._tag === "App" ? open.id : ""
		const opened =
			open?._tag === "Drawer" || open?._tag === "Disconnecting"
				? connections?.find((each) => each.id === open.id)
				: undefined
		const drawer = open?._tag === "Drawer" ? opened : undefined
		const leaving = open?._tag === "Disconnecting" ? opened : undefined
		// the workspace's connections, and the ones a bot was given before: theirs to change here,
		// a teammate's to read
		const workspaceOnes = connections?.filter((each) => each.owner === WORKSPACE) ?? []
		const botsOwn = connections?.filter((each) => each.owner !== WORKSPACE) ?? []
		/** Whose a connection is, and whom it signed in as: what its drawer says under its name. */
		const whoseWords = (connection: Connection) => {
			const signedIn =
				connection.signedInBy === null ? "" : ` Connected as ${personName(connection.signedInBy)}.`
			const { owner, ownAccount } = connection
			if (ownAccount !== null) {
				return ownAccount === me?.email
					? `${connection.server} on your own account: only your bots use it.${signedIn}`
					: `${connection.server} on ${personName(ownAccount)}'s own account: only their bots use it.${signedIn}`
			}
			return owner === WORKSPACE
				? `${connection.server} on the team's account: a bot takes it on its own page.${signedIn}`
				: `${connection.server}, given to ${nameOfOwner(owner)} alone.${signedIn}`
		}

		// what the parts need: who is here, and the choices already made
		const ask = askAnAdmin(h.queries.me, h.queries.people)
		const view: View = {
			me,
			ask,
			admin: isAdmin(h.queries.me, h.queries.people),
			looking: lookingOf(h),
			bots,
			mine,
			busy,
			failed,
			model,
			accountWords,
			personName,
		}

		return Page(
			h,
			{
				trail: [{ label: "Connections" }],
			},
			PageColumn(
				h,
				{ style: part.body },
				h.p
					.attrs(sx(styles.lede))
					.children(
						"Let your bots use other apps. What is connected here is the workspace's: each bot takes the ones it uses on its page.",
					),
				// what stands open says it itself
				failed === null || open !== null
					? h.div.attrs({ hidden: "" })
					: InlineNotice(h, { tone: "danger", text: failed, comesIntoView: true }),
				h.h2.attrs(sx(styles.section)).children("Connected"),
				connections === undefined
					? loading(h, h.queries.connections)
					: h.div.attrs(sx(styles.body)).children(
							workspaceOnes.length === 0
								? h.p.attrs(sx(styles.note)).children("Nothing is connected yet.")
								: h.ul
										.attrs({ "aria-label": "Connected", ...sx(styles.cards) })
										.children(workspaceOnes.map((each) => connectionCard(h, view, each))),
							// a connection given to a bot from before is that bot's own: read here, with a
							// press that connects the same server for the workspace
							...(botsOwn.length > 0
								? [
										h.h3.key(":bots-own").attrs(sx(styles.section)).children("Bots' own"),
										h.ul
											.key(":bots-own-list")
											.attrs({ "aria-label": "Bots' own", ...sx(styles.cards) })
											.children(
												botsOwn.map((each) =>
													connectionCard(h, view, each, nameOfOwner(each.owner)),
												),
											),
									]
								: []),
						),
				h.h2.attrs(sx(styles.section, styles.nextSection)).children("Add an app"),
				ask !== null && h.p.attrs(sx(styles.note)).children(ask),
				// the wall: every app the service lists, and first the tile for a server by its
				// address, which stands however the list stands. With no agent service nothing connects
				hasAgentService(h.queries.keys) === false
					? h.p
							.key("no-host")
							.attrs({ role: "status", ...sx(styles.note) })
							.children(NO_HOST)
					: AppWall(h, {
							key: "connections-wall",
							onEmit: only({
								PickedApp: ({ id }) => ConnectionsMessage.PickedAppWall({ id }),
								ClickedCustom: () => ConnectionsMessage.ClickedCustomWall(),
							}),
						}),
			),
			Sheet(h, {
				key: "connect-custom",
				open: open?._tag === "Custom",
				side: "end",
				size: "sm",
				title: "Add a server by its address",
				description: "Its tools are checked first, and none is listed until you have read them.",
				onOpenChange: (on) =>
					on ? ConnectionsMessage.ClickedCustomWall() : ConnectionsMessage.ClosedSheet(),
				children: [
					open?._tag !== "Custom"
						? h.div.attrs({ hidden: "" })
						: CustomServerForm(h, {
								key: "custom-server",
								props: { me: me?.email ?? null },
								onEmit: only({
									Connected: () => ConnectionsMessage.ConnectedCustomServerForm(),
								}),
							}),
				],
			}),
			Sheet(h, {
				key: "connect-app",
				open: app !== "",
				side: "end",
				size: "sm",
				title: "Connect an app",
				description: "Its tools are checked first, and none is listed until you have read them.",
				onOpenChange: (on) =>
					on ? ConnectionsMessage.PickedAppWall({ id: app }) : ConnectionsMessage.ClosedSheet(),
				children: [
					app === ""
						? h.div.attrs({ hidden: "" })
						: ConnectForm(h, {
								key: app,
								props: { id: app, open: true },
								onEmit: only({ Connected: () => ConnectionsMessage.ConnectedConnectForm() }),
							}),
				],
			}),
			Sheet(h, {
				key: "connection-drawer",
				open: drawer !== undefined,
				side: "end",
				size: "md",
				title: drawer === undefined ? "" : appNameOf(drawer),
				description: drawer === undefined ? "" : whoseWords(drawer),
				onOpenChange: (on) =>
					on && drawer !== undefined
						? ConnectionsMessage.ClickedCard({ id: drawer.id })
						: ConnectionsMessage.ClosedSheet(),
				children: [
					drawer === undefined ? h.div.attrs({ hidden: "" }) : connectionDetail(h, view, drawer),
				],
			}),
			ConfirmDialog(h, {
				key: "disconnect-app",
				open: leaving !== undefined,
				title: `Disconnect ${leaving === undefined ? "this app" : withAccount(leaving.server, leaving.label)}?`,
				description: `${
					leaving === undefined || leaving.attached.length === 0
						? ""
						: `${plural(leaving.attached.length, "bot")} can't use it from then on. `
				}Its key or sign-in is gone with it: connect it again to use it.`,
				confirmLabel: "Disconnect",
				onCancel: ConnectionsMessage.CanceledDisconnect(),
				onConfirm: ConnectionsMessage.ConfirmedDisconnect(),
			}),
		)
	},
})
