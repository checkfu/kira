import { fullDay } from "./Dates.ts"
import { BotId } from "@kira/board/Bots"
import type { BotListed as Bot } from "@kira/board/Api"
import { docHref } from "./routes.ts"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
	Bots,
	DisconnectBot,
	GetMe,
	HostedBots,
	People,
	peopleOf,
	SetBot,
	nameOf,
	settledAs,
} from "./Kira.ts"
import { text } from "./text.stylex.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { Avatar } from "./ui/uicontext/components/Glyph.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { Switch } from "./ui/uicontext/components/Switch.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// The apps a person has connected as bots: each with who it acts for and when it was
// connected, and its person's choices about it. Pause refuses its calls and keeps its
// sign-in; disconnect ends it. Only its person changes any of them, and never a bot.

const ConnectedBotsMessage = UiSchema.TaggedEnum({
	ClickedDisconnect: { agentId: Schema.String },
	CanceledDisconnect: {},
	ConfirmedDisconnect: {},
	ClickedChoice: {
		agentId: Schema.String,
		choice: Schema.Literals(["paused", "mayWrite", "trusted", "mayStartCode"]),
		to: Schema.Boolean,
	},
	Settled: { reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 12 },
	card: {
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		backgroundColor: color.panel,
	},
	bot: {
		display: "flex",
		flexDirection: "column",
		gap: 10,
		boxSizing: "border-box",
		paddingBlock: 12,
		paddingInline: 14,
		borderBlockStartWidth: { default: 1, ":first-child": 0 },
		borderBlockStartStyle: "solid",
		borderBlockStartColor: color.line,
	},
	head: { display: "flex", alignItems: "center", gap: 12, minWidth: 0 },
	switches: { display: "flex", flexWrap: "wrap", columnGap: 24, rowGap: 6, paddingInlineStart: 36 },
	note: { fontSize: text.base, color: color.muted, paddingInlineStart: 36 },
	words: { flexGrow: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 },
	label: { fontSize: text.base, fontWeight: 500, color: color.fg },
	hint: {
		fontSize: text.base,
		color: color.muted,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	empty: { margin: 0, padding: 16, fontSize: text.base, color: color.muted, lineHeight: 1.5 },
})

/** A person's connected bots, with pause, write, trust and disconnect for each. */
export const ConnectedBots = Html.component({
	name: "ConnectedBots",
	reads: { locale: localeSource },
	model: Schema.Struct({
		/** the bot Disconnect was pressed for, until it is confirmed */
		disconnecting: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: ConnectedBotsMessage,
	queries: {
		bots: { query: Bots, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		hosted: { query: HostedBots, args: () => ({}) },
	},
}).make({
	init: () => ({ disconnecting: null, error: null }),
	update: ($, message) => {
		const settled = settledAs((reason) => ConnectedBotsMessage.Settled({ reason }))
		return ConnectedBotsMessage.match(message, {
			ClickedDisconnect: ({ agentId }) => $.evolve({ disconnecting: agentId, error: null }),
			CanceledDisconnect: () => $.evolve({ disconnecting: null }),
			ConfirmedDisconnect: () =>
				$.model.disconnecting === null
					? $.model
					: $.evolve({ disconnecting: null }).run(
							DisconnectBot.make({ id: $.model.disconnecting }).pipe(settled),
						),
			ClickedChoice: ({ agentId, choice, to }) =>
				$.evolve({ error: null }).run(
					SetBot.make({ id: BotId.make(agentId), choice, to }).pipe(settled),
				),
			Settled: ({ reason }) => $.evolve({ error: reason }),
		})
	},
	view: (h, model) => {
		const people = peopleOf(h.queries.people)
		const made = new Set(
			Option.getOrElse(AsyncResult.value(h.queries.hosted), () => []).map((bot) => bot.id),
		)
		const bots: ReadonlyArray<Bot> = Option.getOrElse(AsyncResult.value(h.queries.bots), () => [])
			// a bot made here is not an app that signed in: its choices are on its own page, and
			// disconnecting it here would leave it on the host with nothing able to reach it
			.filter((bot) => bot.connected && !made.has(bot.id))
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email
		const choice = (
			bot: Bot,
			which: "paused" | "mayWrite" | "trusted" | "mayStartCode",
			label: string,
		) =>
			Switch(h, {
				key: `${bot.id}:${which}`,
				size: "sm",
				checked: bot[which],
				label,
				onToggle: (to) =>
					ConnectedBotsMessage.ClickedChoice({ agentId: bot.id, choice: which, to }),
			})
		return h.div.attrs(sx(styles.root)).children(
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
			h.div.attrs(sx(styles.card)).children(
				bots.length === 0
					? h.p
							.attrs(sx(styles.empty))
							.children(
								"No apps connected yet. Add Kira's MCP server to your app (Settings has its address); its first call opens a page to sign in and allow it.",
							)
					: bots.map((bot) =>
							h.div
								.key(bot.id)
								.attrs({ role: "group", "aria-label": bot.client, ...sx(styles.bot) })
								.children(
									h.div.attrs(sx(styles.head)).children(
										Avatar(h, { id: bot.id, name: bot.client, agent: true }, 24),
										h.div
											.attrs(sx(styles.words))
											.children(
												h.span.attrs(sx(styles.label)).children(bot.client),
												h.span
													.attrs(sx(styles.hint))
													.children(
														`Acts for ${nameOf(people, bot.owner)} · connected ${fullDay(bot.connectedAt)}${bot.paused ? " · paused: its calls are refused" : ""}`,
													),
											),
										// what it keeps from one session to the next: its own doc, under it
										bot.memory !== null &&
											ButtonLink(h, docHref(bot.memory), { size: "sm", emphasis: "ghost" })
												.attrs({ "aria-label": `${bot.client}'s memory` })
												.children("Memory"),
										Button(h, { size: "sm", emphasis: "outline" })
											.on("click", ConnectedBotsMessage.ClickedDisconnect({ agentId: bot.id }))
											.children("Disconnect"),
									),
									h.div.attrs(sx(styles.switches)).children(
										choice(bot, "paused", "Pause"),
										choice(bot, "mayWrite", "Let it change things"),
										choice(bot, "trusted", "Trust"),
										// it starts your own coding tool on your machine: yours alone to allow
										bot.owner === me &&
											choice(bot, "mayStartCode", "Start coding sessions without asking"),
									),
									// a start still waits while the bot is untrusted: say so, or the switch looks broken
									bot.owner === me &&
										bot.mayStartCode &&
										!bot.trusted &&
										h.p
											.attrs(sx(styles.note))
											.children(
												"A start still waits for your yes while this bot isn't trusted, and past ten starts in a day.",
											),
								),
						),
			),
			ConfirmDialog(h, {
				key: "disconnect-bot",
				open: model.disconnecting !== null,
				title: `Disconnect ${bots.find((bot) => bot.id === model.disconnecting)?.client ?? "this bot"}?`,
				description:
					"It can't call Kira again until it is connected anew, and the issues delegated to it are left without a delegate. Each change can be put back from history.",
				confirmLabel: "Disconnect",
				onCancel: ConnectedBotsMessage.CanceledDisconnect(),
				onConfirm: ConnectedBotsMessage.ConfirmedDisconnect(),
			}),
		)
	},
})
