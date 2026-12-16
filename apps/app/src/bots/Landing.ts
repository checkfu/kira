import { Router, Subscription } from "effect/ui"
import { AsyncResult } from "effect/reactivity"
import { Effect, Option, Schema, Stream } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, IDLE, isBusy } from "../Asked.ts"
import { BotChatsMine, HostedBots, HostedBotsShared } from "../Kira.ts"
import { EnsureDefaultHostedBot } from "../kira/HostedBots.ts"
import { isRefused } from "@kira/board/Refused"
import { AppRoute } from "../routes.ts"
import { ButtonLink } from "../ui/uicontext/components/Button.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { part } from "./parts.ts"
import { GroupsOf } from "./GroupCalls.ts"

// Where Bots opens: into a conversation, never a list. The newest of the person's chats and
// groups is theirs; with none of their own, the first bot they have, or one made for them —
// Kira, once, so retiring it keeps it retired. Where there is no agent service to make it on,
// the page says so instead of asking again and again.

interface Read {
	readonly id: string
	readonly updatedAt: number
}

/**
 * Where the landing sends a person, once its reads are in: the newest of their chats and groups,
 * else the first bot they have, else Kira asked for. Null while a read is still on its way.
 */
export const whereTo = (
	chats: ReadonlyArray<Read> | undefined,
	groups: ReadonlyArray<Read> | undefined,
	bots: ReadonlyArray<{ readonly id: string }> | undefined,
	shared: ReadonlyArray<{ readonly id: string }> | undefined,
):
	| { readonly _tag: "chat"; readonly id: string }
	| { readonly _tag: "group"; readonly id: string }
	| { readonly _tag: "bot"; readonly id: string }
	| { readonly _tag: "ask" }
	| null => {
	if (bots === undefined || shared === undefined || chats === undefined || groups === undefined) {
		return null
	}
	// a page may meet an older server with no groups: none, then, and the chats decide
	const chat = chats.reduce<Read | undefined>(
		(newest, each) => (newest === undefined || each.updatedAt > newest.updatedAt ? each : newest),
		undefined,
	)
	const group = groups.reduce<Read | undefined>(
		(newest, each) => (newest === undefined || each.updatedAt > newest.updatedAt ? each : newest),
		undefined,
	)
	if (chat !== undefined || group !== undefined) {
		const chatAt = chat === undefined ? 0 : chat.updatedAt
		const groupAt = group === undefined ? 0 : group.updatedAt
		return chat !== undefined && chatAt >= groupAt
			? { _tag: "chat", id: chat.id }
			: { _tag: "group", id: group!.id }
	}
	const first = bots[0] ?? shared[0]
	return first === undefined ? { _tag: "ask" } : { _tag: "bot", id: first.id }
}

const LandingMessage = UiSchema.TaggedEnum({
	/** the reads are in: where to go is decided, or Kira is asked for */
	Decide: {},
	/** a conversation's address replaces this page's, so Back does not bounce here */
	Opened: {
		at: Schema.Union([
			Schema.TaggedStruct("chat", { id: Schema.String }),
			Schema.TaggedStruct("group", { id: Schema.String }),
			Schema.TaggedStruct("bot", { id: Schema.String }),
			Schema.TaggedStruct("yours", {}),
		]),
	},
	/** Kira was asked for: its page, or why not */
	Made: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
})

export const Landing = Html.component({
	name: "BotsLanding",
	model: Schema.Struct({
		/** where the page is sending them, so the reads' answers decide once */
		going: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** Kira could not be made: this workspace has no agent service to make a bot on */
		noHost: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		asked: Asked,
	}),
	message: LandingMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		bots: { query: HostedBots, args: () => ({}) },
		shared: { query: HostedBotsShared, args: () => ({}) },
		chats: { query: BotChatsMine, args: () => ({}) },
		// a page may meet an older server with no groups: none, then, and the chats decide
		groups: { query: GroupsOf, args: () => ({}) },
	},
}).make({
	init: () => ({ going: false, noHost: false, asked: IDLE }),
	update: ($, message) =>
		LandingMessage.match(message, {
			Decide: () => {
				const at = whereTo(
					Option.getOrUndefined(AsyncResult.value($.queries.chats)),
					Option.getOrUndefined(AsyncResult.value($.queries.groups))?.groups,
					Option.getOrUndefined(AsyncResult.value($.queries.bots)),
					Option.getOrUndefined(AsyncResult.value($.queries.shared)),
				)
				if (at === null || isBusy($.model.asked)) {
					return $.model
				}
				if (at._tag !== "ask") {
					return $.evolve({ going: true }).run(
						Router.replace(AppRoute, placeOf(at)).pipe(Command.asNoop),
					)
				}
				return $.evolve({ asked: BUSY }).run(
					EnsureDefaultHostedBot.make({}).pipe(
						Command.match({
							onSuccess: (made) => LandingMessage.Made({ id: made.id, error: null }),
							onFailure: (failure) =>
								LandingMessage.Made({
									id: null,
									// an older server may not know the ask: anything else is theirs to manage
									error:
										isRefused(failure) && failure.tag === "Unavailable" ? "unavailable" : "yours",
								}),
						}),
					),
				)
			},
			Opened: ({ at }) =>
				$.evolve({ going: true }).run(Router.replace(AppRoute, placeOf(at)).pipe(Command.asNoop)),
			Made: ({ id, error }) => {
				if (id !== null) {
					return $.evolve({ going: true }).run(
						Router.replace(AppRoute, AppRoute.HostedBot({ params: { id } })).pipe(Command.asNoop),
					)
				}
				if (error === "unavailable") {
					// no host to make a bot on: said on the page, and never asked for again while it is open
					return $.evolve({ noHost: true, asked: ended(null) })
				}
				return $.evolve({ going: true, asked: ended(null) }).run(
					Router.replace(AppRoute, AppRoute.BotsYours()).pipe(Command.asNoop),
				)
			},
		}),
	subscriptions: ($) => {
		// decided once, whatever the reads say after: the page is on its way out
		if ($.model.going || $.model.noHost || isBusy($.model.asked)) {
			return []
		}
		const reads = [
			AsyncResult.isSuccess($.queries.bots) || AsyncResult.isFailure($.queries.bots),
			AsyncResult.isSuccess($.queries.shared) || AsyncResult.isFailure($.queries.shared),
			AsyncResult.isSuccess($.queries.chats) || AsyncResult.isFailure($.queries.chats),
			AsyncResult.isSuccess($.queries.groups) || AsyncResult.isFailure($.queries.groups),
		].every(Boolean)
		return reads ? [Subscription.make("decide", Stream.make(LandingMessage.Decide()))] : []
	},
	view: (h, model) =>
		Page(
			h,
			{ trail: [{ label: "Bots" }] },
			PageColumn(
				h,
				{ style: part.body },
				model.noHost
					? h.div
							.attrs({ role: "status" })
							.children(
								h.p
									.attrs(sx(part.lede))
									.children(
										"Bots need the agent service, which this workspace doesn't have. Everything else in Kira works.",
									),
								h.p.children(
									ButtonLink(
										h,
										"https://github.com/checkfu/kira#agent-service-hosted-sessions-and-bots",
										{ size: "sm" },
									).children("How to set it up"),
								),
							)
					: h.p.attrs({ role: "status", ...sx(part.lede) }).children("Opening…"),
			),
		),
})

/** A decided place, as its route. */
const placeOf = (
	at:
		| { readonly _tag: "chat"; readonly id: string }
		| { readonly _tag: "group"; readonly id: string }
		| { readonly _tag: "bot"; readonly id: string }
		| { readonly _tag: "yours" },
): typeof AppRoute.Type =>
	at._tag === "chat"
		? AppRoute.BotChat({ params: { id: at.id } })
		: at._tag === "group"
			? AppRoute.BotGroup({ params: { id: at.id } })
			: at._tag === "bot"
				? AppRoute.HostedBot({ params: { id: at.id } })
				: AppRoute.BotsYours()
