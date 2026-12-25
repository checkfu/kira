import { BotId } from "@kira/board/Bots"
import type { BotListed as Bot } from "@kira/board/Api"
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
import { Button } from "./ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { Avatar } from "./ui/uicontext/components/Glyph.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { Switch } from "./ui/uicontext/components/Switch.ts"
import { Memory } from "./bots/Memory.ts"
import { CHOICE_HINTS, sinceText } from "./bots/parts.ts"
import { part as settings } from "./settings/parts.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"

// The apps a person has connected as bots, the newest connection first: each with who it acts
// for and when it was connected, and its person's choices about it. kira keeps no time of an
// app's last call, so one app connected several times is told apart by when: the newest is
// marked latest. Pause refuses its calls and keeps its
// sign-in; disconnect ends it. Only its person changes any of them, and never a bot.

const ConnectedBotsMessage = UiSchema.TaggedEnum({
	ClickedDisconnect: { agentId: Schema.String },
	/** Memory: its notes are shown under it, or put away again */
	ClickedMemory: { agentId: Schema.String },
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
	switches: { display: "flex", flexDirection: "column", gap: 8, paddingInlineStart: 36 },
	choice: { display: "flex", alignItems: "center", gap: 12 },
	// what the list says of itself, above it: at its edge, not under a row's avatar
	note: { margin: 0, fontSize: font.base, color: color.muted },
	words: { flexGrow: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 },
	label: { fontSize: font.base, fontWeight: 500, color: color.fg },
	hint: {
		fontSize: font.base,
		color: color.muted,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	empty: { margin: 0, padding: 16, fontSize: font.base, color: color.muted, lineHeight: 1.5 },
})

/**
 * The newest connection of each app connected more than once, by its id: the list comes newest
 * first. An app connected once has none: there is nothing to tell it from.
 */
const latestOf = (bots: ReadonlyArray<Bot>): ReadonlySet<string> => {
	const seen = new Map<string, { readonly first: string; readonly count: number }>()
	for (const bot of bots) {
		const was = seen.get(bot.client)
		seen.set(bot.client, { first: was?.first ?? bot.id, count: (was?.count ?? 0) + 1 })
	}
	return new Set([...seen.values()].flatMap((each) => (each.count > 1 ? [each.first] : [])))
}

/** A person's connected bots, with pause, write, trust and disconnect for each. */
export const ConnectedBots = Html.component({
	name: "ConnectedBots",
	reads: { locale: localeSource },
	model: Schema.Struct({
		/** the bot Disconnect was pressed for, until it is confirmed */
		disconnecting: Schema.NullOr(Schema.String),
		/** the bot whose notes are shown */
		remembering: Schema.NullOr(Schema.String),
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
	init: () => ({ disconnecting: null, remembering: null, error: null }),
	update: ($, message) => {
		const settled = settledAs((reason) => ConnectedBotsMessage.Settled({ reason }))
		return ConnectedBotsMessage.match(message, {
			ClickedDisconnect: ({ agentId }) => $.evolve({ disconnecting: agentId, error: null }),
			ClickedMemory: ({ agentId }) =>
				$.evolve({ remembering: $.model.remembering === agentId ? null : agentId }),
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
			.toSorted((a, b) => b.connectedAt - a.connectedAt)
		// an app connected more than once: its newest connection is the latest, the rest likely stale
		const latest = latestOf(bots)
		const repeated = latest.size > 0
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email
		// a row as Settings draws one: what it is, with what it does under it, and its switch at the end
		const choice = (
			bot: Bot,
			which: "paused" | "mayWrite" | "trusted" | "mayStartCode",
			label: string,
			says: string,
		) =>
			h.div
				.key(which)
				.attrs(sx(styles.choice))
				.children(
					h.div
						.attrs(sx(settings.rowText))
						.children(
							h.span.attrs(sx(settings.label)).children(label),
							h.span.attrs(sx(settings.hint, settings.hintWrap)).children(says),
						),
					Switch(h, {
						key: `${bot.id}:${which}`,
						checked: bot[which],
						ariaLabel: label,
						onToggle: (to) =>
							ConnectedBotsMessage.ClickedChoice({ agentId: bot.id, choice: which, to }),
					}),
				)
		return h.div.attrs(sx(styles.root)).children(
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
			repeated &&
				h.p
					.attrs(sx(styles.note))
					.children(
						"Some apps are connected more than once. kira doesn't keep when each last called, so each says when it connected, newest first: disconnect the ones you no longer use.",
					),
			h.div.attrs(sx(styles.card)).children(
				bots.length === 0
					? h.p
							.attrs(sx(styles.empty))
							.children(
								"No apps connected yet. Add kira to your app (Settings, Connect an AI app, has its address); its first call opens a page to sign in and allow it.",
							)
					: bots.map((bot) =>
							h.div
								.key(bot.id)
								.attrs({
									role: "group",
									"aria-label": `${bot.client}, connected ${sinceText(bot.connectedAt)}`,
									...sx(styles.bot),
								})
								.children(
									h.div.attrs(sx(styles.head)).children(
										Avatar(h, { id: bot.id, name: bot.client, agent: true }, 24),
										h.div.attrs(sx(styles.words)).children(
											h.span.attrs(sx(styles.label)).children(bot.client),
											h.span.attrs(sx(styles.hint)).children(
												[
													`Acts for ${nameOf(people, bot.owner)}`,
													`${bot.script === true ? "key made" : "connected"} ${sinceText(bot.connectedAt)}`,
													// the newest of an app connected more than once
													latest.has(bot.id) ? "latest" : null,
													bot.paused ? "paused: its calls are refused" : null,
												]
													.filter((each) => each !== null)
													.join(" · "),
											),
										),
										// what it keeps from one session to the next: its notes, under it
										bot.memory !== null &&
											Button(h, { size: "sm", emphasis: "ghost" })
												.attrs({
													"aria-label": `${bot.client}'s memory`,
													"aria-expanded": model.remembering === bot.id ? "true" : "false",
												})
												.on("click", ConnectedBotsMessage.ClickedMemory({ agentId: bot.id }))
												.children("Memory"),
										Button(h, { size: "sm", emphasis: "outline" })
											.on("click", ConnectedBotsMessage.ClickedDisconnect({ agentId: bot.id }))
											.children("Disconnect"),
									),
									model.remembering === bot.id &&
										Memory(h, {
											key: `memory:${bot.id}`,
											props: { bot: bot.id, name: bot.client },
										}),
									h.div.attrs(sx(styles.switches)).children(
										choice(bot, "paused", "Pause", CHOICE_HINTS.pausedConnected),
										choice(bot, "mayWrite", "Let it change things", CHOICE_HINTS.mayWrite),
										choice(bot, "trusted", "Trust", CHOICE_HINTS.trusted),
										// it starts your own coding tool on your machine: yours alone to allow; its
										// line says a start still waits while untrusted, or the switch looks broken
										bot.owner === me &&
											choice(
												bot,
												"mayStartCode",
												"Start coding sessions without asking",
												CHOICE_HINTS.mayStartCode,
											),
									),
								),
						),
			),
			ConfirmDialog(h, {
				key: "disconnect-bot",
				open: model.disconnecting !== null,
				title: `Disconnect ${bots.find((bot) => bot.id === model.disconnecting)?.client ?? "this bot"}?`,
				description:
					"It can't call kira again until it is connected anew, or given a new key, and the issues delegated to it are left without a delegate. Each change can be put back from history.",
				confirmLabel: "Disconnect",
				onCancel: ConnectedBotsMessage.CanceledDisconnect(),
				onConfirm: ConnectedBotsMessage.ConfirmedDisconnect(),
			}),
		)
	},
})
