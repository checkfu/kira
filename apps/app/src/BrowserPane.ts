import type { Handoff } from "@kira/board/CodeFeed"
import { Effect, Option, Schema } from "effect"
import { Command, Query, UiSchema } from "effect/ui"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { AppCommand } from "./AppCommand.ts"
import { AnswerCodeAsk, call, readFrom, Unread } from "./CodeRun.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Textarea } from "./ui/uicontext/components/FormControls.ts"
import { SkeletonList } from "./ui/uicontext/components/Skeleton.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { stillOpen } from "./StillOpen.ts"

// The browser an agent drives, watched and handed over, built once for a code session and a bot's
// chat: the live view in a frame, and the agent's request for its person to take over. The link is a
// bearer credential (whoever holds it can act in that browser, which may be signed in as the
// person), so it is asked for afresh each time the frame opens, shown only to the person who may
// answer for the agent, and never kept or logged. Who holds the browser is one state, `Hand`.

/** What a browser is for: a code session's, or a bot's chat's. */
const BrowserKind = Schema.Literals(["code", "bot"])
type BrowserKind = typeof BrowserKind.Type

/**
 * Who has the browser:
 * - `Agent`: it drives it.
 * - `Asked`: it asked its person to take over, and waits.
 * - `Mine`: its person took over, and it waits until they give it back.
 */
export const Hand = Schema.Union([
	Schema.TaggedStruct("Agent", {}),
	Schema.TaggedStruct("Asked", { ask: Schema.String, instructions: Schema.String }),
	Schema.TaggedStruct("Mine", { ask: Schema.String, instructions: Schema.String }),
])
export type Hand = typeof Hand.Type

/**
 * Who has the browser, from what the feed says the agent asked and what its person did here: the
 * ask they took over, until they answered it. A take-over of an ask the agent no longer makes (it
 * was answered elsewhere, its turn went on) is gone with it.
 */
export const handOf = (asked: Handoff | null, holding: string | null): Hand =>
	asked === null
		? { _tag: "Agent" }
		: holding === asked.ask
			? { _tag: "Mine", ask: asked.ask, instructions: asked.instructions }
			: { _tag: "Asked", ask: asked.ask, instructions: asked.instructions }

/**
 * Whether a link is one to load in the frame: an address on https with no name or password in it.
 * It came from the agent service's own answer (kira's server asked it), and is still not drawn
 * unless it is that.
 */
export const isFramable = (url: string): boolean => {
	if (!URL.canParse(url)) {
		return false
	}
	const parsed = new URL(url)
	return parsed.protocol === "https:" && parsed.username === "" && parsed.password === ""
}

/**
 * What the frame may do: run its own scripts, keep its own storage and send its own forms, as the
 * live view needs. Not: open windows, navigate the page around it, download, or use its own
 * origin's powers over kira's (it is another origin, so it never has them).
 */
export const FRAME_SANDBOX = "allow-scripts allow-same-origin allow-forms"

/** What the frame says under itself: what a sign-in lasts. */
export const BROWSER_NOTE =
	"Sign-ins last while this browser stays open. It closes after ten idle minutes and forgets them."

/** What the card says to someone holding the browser, and what closing the panel does. */
export const HOLDING_NOTE =
	"It waits while you have the browser. Closing this panel or the page does not give it back: answer here when you are done, or it keeps waiting until it is stopped."

const LinkShown = Schema.Struct({ url: Schema.String, expiresAt: Schema.String })

/** A link to the browser the agent drives, asked for each time: never kept past its use. */
export class BrowserLink extends Query.Service<BrowserLink>()("kira/BrowserLink", {
	args: { kind: BrowserKind, id: Schema.String },
	success: LinkShown,
	error: Unread,
	// a link is a bearer credential with a short life: asked for again each time
	staleTime: "0 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ kind, id }) =>
					readFrom(
						http,
						HttpClientRequest.post(
							kind === "code" ? `/api/code/sessions/${id}/browser` : `/api/bots/chats/${id}/live`,
						),
						LinkShown,
					),
		),
	)
}

/** Its person's answer to one of the calls the host holds a bot's chat on. */
export class AnswerBotAsk extends AppCommand.Service<AnswerBotAsk>()("kira/AnswerBotAsk", {
	args: {
		id: Schema.String,
		ask: Schema.String,
		allow: Schema.Boolean,
		why: Schema.NullOr(Schema.String),
		/** said in a call with the bot: the server takes it only where the call may be answered so */
		spoken: Schema.optional(Schema.Boolean),
		/** with a yes: the words to send in place of the bot's, by field */
		changes: Schema.optional(Schema.Record(Schema.String, Schema.String)),
	},
	success: Schema.Void,
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, ask, allow, why, spoken, changes }) =>
					call(
						http,
						HttpClientRequest.post(`/api/bots/chats/${id}/asks/${encodeURIComponent(ask)}`).pipe(
							HttpClientRequest.bodyJsonUnsafe({
								allow,
								...(why === null ? {} : { why }),
								...(spoken === true ? { spoken } : {}),
								...(changes === undefined ? {} : { changes }),
							}),
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

const styles = stylex.create({
	frame: {
		display: "block",
		width: "100%",
		height: "min(60vh, 560px)",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
	},
	panel: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	card: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		padding: space.md,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
	},
	said: { margin: 0, fontSize: font.base, lineHeight: 1.45, overflowWrap: "anywhere" },
	actions: { display: "flex", gap: space.sm, flexWrap: "wrap", alignItems: "center" },
})

/**
 * The live view in a frame. Mounted only while it is shown, so each showing asks for a new link;
 * it says so while it asks, and in words when it cannot be had.
 */
export const LiveFrame = Html.component({
	name: "LiveFrame",
	props: Schema.Struct({ kind: BrowserKind, id: Schema.String, title: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		link: { query: BrowserLink, args: ({ props }) => ({ kind: props.kind, id: props.id }) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const link = Option.getOrUndefined(stillOpen(h.queries.link))
		return h.div.attrs(sx(styles.panel)).children(
			link === undefined
				? AsyncResult.isFailure(h.queries.link)
					? InlineNotice(h, {
							tone: "danger",
							text: "The browser can't be opened: it has none open yet, or the agent service did not answer.",
						})
					: SkeletonList(h, { label: "Opening the browser", shape: "block" })
				: !isFramable(link.url)
					? InlineNotice(h, {
							tone: "danger",
							text: "The browser's address is not one kira opens in a frame, so it is not shown.",
						})
					: h.iframe.attrs({
							src: link.url,
							title: h.props.title,
							sandbox: FRAME_SANDBOX,
							allow: "clipboard-read; clipboard-write",
							referrerpolicy: "no-referrer",
							...sx(styles.frame),
						}),
			h.p.attrs(sx(styles.note)).children(BROWSER_NOTE),
		)
	},
})

/** What the card tells the page: the person took the browser over, or answered the agent. */
const HandoffEvents = UiSchema.TaggedEnum({
	Took: { ask: Schema.String },
	Answered: { ask: Schema.String },
})

const CardMessage = UiSchema.TaggedEnum({
	ClickedTake: {},
	ClickedDone: {},
	ClickedCant: {},
	TypedWhy: { why: Schema.String },
	ClickedSendWhy: {},
	ClickedBack: {},
	Settled: { error: Schema.NullOr(Schema.String) },
})

/**
 * The agent's request for its person to take its browser over, and what they do with it: take
 * control, then I'm done (the agent goes on) or I can't do this (it is told why, in their words).
 */
export const HandoffCard = Html.component({
	name: "HandoffCard",
	props: Schema.Struct({
		kind: BrowserKind,
		id: Schema.String,
		/** who is asking: the bot's or the session's name */
		who: Schema.String,
		hand: Hand,
	}),
	model: Schema.Struct({
		/** the reason being written for a no */
		denying: Schema.Boolean,
		why: Schema.String,
		/** an answer is on its way */
		sending: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: CardMessage,
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({ ...model, sending: false }),
	events: HandoffEvents,
}).make({
	init: () => ({ denying: false, why: "", sending: false, error: null }),
	update: ($, message) => {
		const hand = $.props.hand
		if (hand._tag === "Agent") {
			return $.model
		}
		const settled = Command.match({
			onSuccess: () => CardMessage.Settled({ error: null }),
			onFailure: (error: string) => CardMessage.Settled({ error }),
		})
		const answer = (allow: boolean, why: string | null) =>
			$.evolve({ sending: true, error: null }).run(
				$.props.kind === "code"
					? AnswerCodeAsk.make({ id: $.props.id, ask: hand.ask, allow, why }).pipe(settled)
					: AnswerBotAsk.make({ id: $.props.id, ask: hand.ask, allow, why }).pipe(settled),
			)
		return CardMessage.match(message, {
			ClickedTake: () => $.set($.model).emit(HandoffEvents.Took({ ask: hand.ask })),
			ClickedDone: () => ($.model.sending ? $.model : answer(true, null)),
			ClickedCant: () => $.evolve({ denying: true }),
			ClickedBack: () => $.evolve({ denying: false, why: "" }),
			TypedWhy: ({ why }) => $.evolve({ why }),
			ClickedSendWhy: () =>
				$.model.sending
					? $.model
					: answer(false, $.model.why.trim() === "" ? null : $.model.why.trim()),
			Settled: ({ error }) =>
				error === null
					? $.set({ denying: false, why: "", sending: false, error: null }).emit(
							HandoffEvents.Answered({ ask: hand.ask }),
						)
					: $.evolve({ sending: false, error }),
		})
	},
	view: (h, model) => {
		const hand = h.props.hand
		if (hand._tag === "Agent") {
			return h.span.attrs({ hidden: "" })
		}
		const mine = hand._tag === "Mine"
		return h.section
			.attrs({
				"aria-label": mine ? "You have the browser" : `${h.props.who} needs you in its browser`,
				...sx(styles.card),
			})
			.children(
				h.p
					.attrs(sx(styles.said))
					.children(
						mine
							? `You have ${h.props.who}'s browser. ${hand.instructions}`
							: `${h.props.who} needs you in its browser: ${hand.instructions}`,
					),
				mine && h.p.attrs(sx(styles.note)).children(HOLDING_NOTE),
				model.denying
					? h.div.attrs(sx(styles.panel)).children(
							Textarea(h, { size: "sm" })
								.attrs({
									"aria-label": "Why you can't",
									placeholder: "What stopped you, for it to read (optional)",
									rows: "2",
								})
								.value(model.why)
								.on("input", ({ value }) => CardMessage.TypedWhy({ why: value })),
							h.div.attrs(sx(styles.actions)).children(
								Button(h, { size: "sm" })
									.attrs({ "aria-disabled": model.sending ? "true" : "false" })
									.on("click", CardMessage.ClickedSendWhy())
									.children("Tell it you can't"),
								Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", CardMessage.ClickedBack())
									.children("Back"),
							),
						)
					: h.div.attrs(sx(styles.actions)).children(
							mine
								? Button(h, { size: "sm" })
										.attrs({ "aria-disabled": model.sending ? "true" : "false" })
										.on("click", CardMessage.ClickedDone())
										.children("I'm done")
								: Button(h, { size: "sm" })
										.on("click", CardMessage.ClickedTake())
										.children("Take control"),
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", CardMessage.ClickedCant())
								.children(mine ? "I can't do this" : "I can't"),
						),
				model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
			)
	},
})
