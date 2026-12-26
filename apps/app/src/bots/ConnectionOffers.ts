import { asksList } from "../AsksRoom.ts"
import type { Connection } from "@kira/board/Connections"
import type { ConnectionOfferShown } from "@kira/board/ConnectionOffers"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import {
	ConfirmTools,
	ConnectionOffersOf,
	ConnectionsOf,
	DeclineOffered,
	failureText,
	GetMe,
	TakeOffered,
} from "../Kira.ts"
import { AppRoute } from "../routes.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { guarded, PressGuard } from "../ui/uicontext/components/PressGuard.ts"
import { Sheet } from "../ui/uicontext/components/Sheet.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { ConnectForm } from "./ConnectApp.ts"
import { ConnectionKey } from "./ConnectionKey.ts"
import { ConnectionSignIn } from "./ConnectionSignIn.ts"
import { CustomServerForm, foundTools } from "./ConnectionsParts.ts"
import { stillOpen } from "../StillOpen.ts"

// The apps a bot has offered to use, as cards in its chat: the app as the agent service names it,
// the bot's reason, and Connect or Not now. Connect opens the form every app is connected with, for
// this bot. A card stays until its tools are confirmed, so a person who signs in at the app's own
// page finds it here when they are back. The bot is told in the chat what became of it.

const styles = stylex.create({
	list: {
		display: "flex",
		flexDirection: "column-reverse",
		gap: space.sm,
		margin: 0,
		marginBlockEnd: space.sm,
		padding: 0,
		listStyle: "none",
	},
	card: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		padding: space.md,
		borderRadius: 8,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	title: { margin: 0, fontSize: font.base, fontWeight: 600 },
	note: { margin: 0, fontSize: font.sm, color: color.muted, overflowWrap: "anywhere" },
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	body: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
})

/** What the bot is told once an app's tools are confirmed for it. */
export const connectedWords = (name: string): string =>
	`I connected ${name} for you: its tools are yours from your next turn.`

/** What the bot is told once its person has said not now. */
export const notNowWords = (name: string): string =>
	`Not now: I won't connect ${name}. Go on without it.`

/** What is left to do for a connection that is begun. */
const leftWords = (connection: Connection | undefined, name: string): string =>
	connection === undefined
		? `Connecting ${name}…`
		: connection.state === "broken"
			? (connection.why ?? `${name} needs attention.`)
			: connection.foundDigest === null
				? "It is connected and lists no tools yet. If it needs its key or your sign-in, give it that."
				: "It listed its tools: read them, and say which are used."

const OfferMessage = UiSchema.TaggedEnum({
	ClickedConnect: { id: Schema.String },
	ClosedSheet: {},
	ClickedTake: { id: Schema.String },
	ClickedNotNow: { id: Schema.String },
	/** the form connected one: what is left of it shows in the same sheet */
	ConnectedForm: {},
	ToggledTool: { tool: Schema.String, on: Schema.Boolean },
	TypedFilter: { value: Schema.String },
	ClickedConfirm: { id: Schema.String },
	/** a press ended: what its bot is told, if anything, or why it did not happen */
	Settled: { error: Schema.NullOr(Schema.String), tell: Schema.NullOr(Schema.String) },
})

const OfferEvents = UiSchema.TaggedEnum({
	/** an offer was answered: what its bot should be told, for the chat to say to it */
	Answered: { tell: Schema.String },
})

export const ConnectionOfferCards = Html.component({
	name: "ConnectionOfferCards",
	props: Schema.Struct({ bot: Schema.String, name: Schema.String }),
	model: Schema.Struct({
		/** the offer whose sheet is open */
		open: Schema.NullOr(Schema.String),
		/** the found tools switched off in it, and what narrows their list */
		out: Schema.Array(Schema.String),
		filter: Schema.String,
		/** the offer last pressed, and what came of the press */
		on: Schema.NullOr(Schema.String),
		asked: Asked,
	}),
	message: OfferMessage,
	events: OfferEvents,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		offers: { query: ConnectionOffersOf, args: ({ props }) => ({ bot: props.bot }) },
		connections: { query: ConnectionsOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ open: null, out: [], filter: "", on: null, asked: IDLE }),
	update: ($, message) => {
		const offerOf = (id: string) =>
			Option.getOrElse(
				stillOpen($.queries.offers),
				(): ReadonlyArray<ConnectionOfferShown> => [],
			).find((each) => each.id === id)
		const failed = (failure: Parameters<typeof failureText>[0]) =>
			OfferMessage.Settled({ error: failureText(failure), tell: null })
		return OfferMessage.match(message, {
			ClickedConnect: ({ id }) => $.evolve({ open: id, out: [], filter: "", on: id, asked: IDLE }),
			ClosedSheet: () => $.evolve({ open: null }),
			ConnectedForm: () => $.model,
			ToggledTool: ({ tool, on }) => {
				const rest = $.model.out.filter((each) => each !== tool)
				return $.evolve({ out: on ? rest : [...rest, tool] })
			},
			TypedFilter: ({ value }) => $.evolve({ filter: value }),
			ClickedTake: ({ id }) => {
				const offer = offerOf(id)
				return offer === undefined || isBusy($.model.asked)
					? $.model
					: $.evolve({ on: id, asked: BUSY }).run(
							TakeOffered.make({ id }).pipe(
								Command.match({
									onSuccess: ({ working }: { readonly working: boolean }) =>
										OfferMessage.Settled({
											error: null,
											tell: working ? connectedWords(offer.name) : null,
										}),
									onFailure: failed,
								}),
							),
						)
			},
			ClickedNotNow: ({ id }) => {
				const offer = offerOf(id)
				return offer === undefined || isBusy($.model.asked)
					? $.model
					: $.evolve({ on: id, asked: BUSY }).run(
							DeclineOffered.make({ id }).pipe(
								Command.match({
									onSuccess: () =>
										OfferMessage.Settled({ error: null, tell: notNowWords(offer.name) }),
									onFailure: failed,
								}),
							),
						)
			},
			ClickedConfirm: ({ id }) => {
				const offer = offerOf(id)
				const connection = Option.getOrUndefined(stillOpen($.queries.connections))?.find(
					(each) => each.id === offer?.connection,
				)
				const was = connection?.foundDigest ?? null
				if (
					offer === undefined ||
					connection === undefined ||
					was === null ||
					isBusy($.model.asked)
				) {
					return $.model
				}
				const out = new Set($.model.out)
				return $.evolve({ on: id, asked: BUSY }).run(
					ConfirmTools.make({
						id: connection.id,
						was,
						tools: connection.found.flatMap((tool) => (out.has(tool.name) ? [] : [tool.name])),
					}).pipe(
						Command.match({
							onSuccess: () =>
								OfferMessage.Settled({ error: null, tell: connectedWords(offer.name) }),
							onFailure: failed,
						}),
					),
				)
			},
			Settled: ({ error, tell }) => {
				const next = $.evolve({
					asked: ended(error),
					open: tell === null ? $.model.open : null,
				})
				return tell === null ? next : next.emit(OfferEvents.Answered({ tell }))
			},
		})
	},
	view: (h, model) => {
		const offers = Option.getOrElse(
			stillOpen(h.queries.offers),
			(): ReadonlyArray<ConnectionOfferShown> => [],
		)
		if (offers.length === 0) {
			return h.div
		}
		const { name } = h.props
		const connections = Option.getOrUndefined(stillOpen(h.queries.connections))
		const me = Option.getOrNull(stillOpen(h.queries.me))?.email ?? null
		const busy = isBusy(model.asked)
		const failure = failureOf(model.asked)
		const open = offers.find((each) => each.id === model.open)
		const begunFor = (offer: ConnectionOfferShown) =>
			offer.connection === null
				? undefined
				: connections?.find((each) => each.id === offer.connection)
		const pressed = (label: string, message: typeof OfferMessage.Type, quiet = false) =>
			Button(h, { size: "sm", ...(quiet ? { emphasis: "ghost" as const } : {}) })
				.attrs({ disabled: busy ? "" : undefined })
				.on("click", message)
				.children(label)

		/** What is left of a connection that is begun: its key or sign-in, then the tools it listed. */
		const finish = (offer: ConnectionOfferShown) => {
			const connection = begunFor(offer)
			return h.div.attrs(sx(styles.body)).children(
				h.p
					.attrs({ role: "status", ...sx(styles.note) })
					.children(leftWords(connection, offer.name)),
				failure !== null && InlineNotice(h, { tone: "danger", text: failure }),
				connection !== undefined &&
					connection.foundDigest === null &&
					h.div.children(
						ConnectionKey(h, { key: `key:${connection.id}`, props: { id: connection.id } }),
						ConnectionSignIn(h, {
							key: `signin:${connection.id}`,
							props: { id: connection.id, broken: connection.state === "broken" },
						}),
					),
				connection !== undefined &&
					connection.foundDigest !== null &&
					foundTools(h, {
						connection,
						out: new Set(model.out),
						filter: model.filter,
						busy,
						confirm: OfferMessage.ClickedConfirm({ id: offer.id }),
						typed: (value) => OfferMessage.TypedFilter({ value }),
						toggled: (tool, on) => OfferMessage.ToggledTool({ tool, on }),
					}),
				h.div.attrs(sx(styles.row)).children(
					ButtonLink(h, AppRoute.BotsConnections.href(), {
						size: "sm",
						emphasis: "ghost",
					}).children("See it with the other connections"),
				),
			)
		}

		return h.div.children(
			h.ul.attrs({ "aria-label": "Apps offered", ...asksList, ...sx(styles.list) }).children(
				offers.map((offer) =>
					h.li
						.key(offer.id)
						.attrs(sx(styles.card))
						.children(
							h.p.attrs(sx(styles.title)).children(`${name} asks to use ${offer.name}`),
							h.p.attrs(sx(styles.note)).children(`${name} says: ${offer.why}`),
							// kira's own words for what it is: from the service's list, or the address itself
							h.p
								.attrs(sx(styles.note))
								.children(
									offer.connection !== null
										? leftWords(begunFor(offer), offer.name)
										: offer.app === null
											? `It is a server outside kira, at ${offer.address}.`
											: `${offer.address}, from the agent service's list of apps.`,
								),
							offer.have !== null &&
								h.p
									.attrs(sx(styles.note))
									.children(`The workspace has it connected already: ${name} can take that one.`),
							offer.outside &&
								InlineNotice(h, {
									tone: "warning",
									text: `${name} read words from outside before asking. Connect it only if you know the app.`,
								}),
							model.on === offer.id &&
								model.open === null &&
								failure !== null &&
								InlineNotice(h, { tone: "danger", text: failure }),
							h.div
								.attrs(sx(styles.row, guarded))
								.children(
									offer.connection !== null
										? pressed("Finish connecting", OfferMessage.ClickedConnect({ id: offer.id }))
										: offer.have !== null
											? pressed(`Let ${name} use it`, OfferMessage.ClickedTake({ id: offer.id }))
											: pressed("Connect", OfferMessage.ClickedConnect({ id: offer.id })),
									pressed("Not now", OfferMessage.ClickedNotNow({ id: offer.id }), true),
									PressGuard(h, offers.map(({ id }) => id).join(" ")),
								),
						),
				),
			),
			Sheet(h, {
				key: `offer:${h.props.bot}`,
				open: open !== undefined,
				side: "end",
				size: "sm",
				title: open === undefined ? "" : `Connect ${open.name} for ${name}`,
				description: "Its tools are checked first, and none is used until you have read them.",
				onOpenChange: (on) =>
					on && open !== undefined
						? OfferMessage.ClickedConnect({ id: open.id })
						: OfferMessage.ClosedSheet(),
				children: [
					open === undefined
						? h.div.attrs({ hidden: "" })
						: open.connection !== null
							? finish(open)
							: open.app !== null
								? ConnectForm(h, {
										key: `app:${open.id}`,
										props: { id: open.app, open: true, offer: open.id },
										onEmit: () => OfferMessage.ConnectedForm(),
									})
								: CustomServerForm(h, {
										key: `server:${open.id}`,
										props: { me, server: open.address, offer: open.id },
										onEmit: () => OfferMessage.ConnectedForm(),
									}),
				],
			}),
		)
	},
})
