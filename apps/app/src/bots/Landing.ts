import { Command, Router, UiSchema } from "effect/ui"
import { AsyncResult } from "effect/reactivity"
import { Effect, Option, Schema } from "effect"
import { Html } from "effect/ui/html"
import { FIRST_BOT } from "@kira/board/ReadyBots"
import type { HostedBotCopied } from "@kira/board/Api"
import { BotChatsMine, CopyBot, HostedBots, HostedBotsShared } from "../Kira.ts"
import { CodeModels } from "../CodeRun.ts"
import type { Failure } from "../kira/Client.ts"
import { ConversationsOpenedOf } from "../kira/HostedBots.ts"
import { AppRoute } from "../routes.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { SkeletonList } from "../ui/uicontext/components/Skeleton.ts"
import { part } from "./parts.ts"
import { GroupsOf } from "./GroupCalls.ts"
import { stillOpen } from "../StillOpen.ts"

// Where Bots opens: into a conversation, never a list. The one the person last had open, or
// wrote in, is theirs — a bot's answer or a task run in the background moves no conversation to
// the top here. With none they were in, the newest of their chats and groups, and with none of
// their own, the first bot they have. With none at all, a first bot is made
// for them where one can run, once: one who retired theirs, or has no model key, goes to Yours, which
// says how to make one.

interface Read {
	readonly id: string
	readonly updatedAt: number
	/** the lanes a group took, when this read is a group's: chat ids keyed to nothing else */
	readonly members?: ReadonlyArray<{ readonly chat: string | null }>
}

/** Where the landing sends a person. */
type Place =
	| { readonly _tag: "chat"; readonly id: string }
	| { readonly _tag: "group"; readonly id: string }
	| { readonly _tag: "bot"; readonly id: string }
	| { readonly _tag: "yours" }

/** The newer of two opened rows. */
const later = (
	last: { readonly conversation: string; readonly at: number } | undefined,
	each: { readonly conversation: string; readonly at: number },
) => (last === undefined || each.at > last.at ? each : last)

/**
 * Where the landing sends a person, once its reads are in: the conversation they last opened or
 * wrote in (`opened`, by id to when, chat or group alike), else the newest of their chats and
 * groups, else the first bot they have, else Yours, which says how to make one. Null while a read
 * is still on its way.
 */
export const whereTo = (
	chats: ReadonlyArray<Read> | undefined,
	groups: ReadonlyArray<Read> | undefined,
	bots: ReadonlyArray<{ readonly id: string }> | undefined,
	shared: ReadonlyArray<{ readonly id: string }> | undefined,
	opened: ReadonlyArray<{ readonly conversation: string; readonly at: number }> | undefined,
): Place | null => {
	if (
		bots === undefined ||
		shared === undefined ||
		chats === undefined ||
		groups === undefined ||
		opened === undefined
	) {
		return null
	}
	// a chat a group took as a member's own is that conversation's lane: the group is where
	// the person goes, never the lane on its own
	const taken = new Set(
		groups.flatMap((group) =>
			(group.members ?? []).flatMap((member) => (member.chat === null ? [] : [member.chat])),
		),
	)
	const own = chats.filter((chat) => !taken.has(chat.id))
	// where the person last was, before any clock a bot's background work moved
	const been = opened
		.filter(
			(each) =>
				own.some((chat) => chat.id === each.conversation) ||
				groups.some((group) => group.id === each.conversation),
		)
		.reduce<{ readonly conversation: string; readonly at: number } | undefined>(later, undefined)
	if (been !== undefined) {
		return groups.some((group) => group.id === been.conversation)
			? { _tag: "group", id: been.conversation }
			: { _tag: "chat", id: been.conversation }
	}
	const chat = own.reduce<Read | undefined>(
		(newest, each) => (newest === undefined || each.updatedAt > newest.updatedAt ? each : newest),
		undefined,
	)
	const group = groups.reduce<Read | undefined>(
		(newest, each) => (newest === undefined || each.updatedAt > newest.updatedAt ? each : newest),
		undefined,
	)
	if (group !== undefined && (chat === undefined || group.updatedAt > chat.updatedAt)) {
		return { _tag: "group", id: group.id }
	}
	if (chat !== undefined) {
		return { _tag: "chat", id: chat.id }
	}
	const first = bots[0] ?? shared[0]
	return first === undefined ? { _tag: "yours" } : { _tag: "bot", id: first.id }
}

export const LandingMessage = UiSchema.TaggedEnum({
	/** a read finished, with an answer or a failure */
	SettledRead: {},
	/** a first bot was made, or was there already; null when none could be */
	MadeFirst: { id: Schema.NullOr(Schema.String) },
})

/** Whether a read has an answer or a failure: its result is no longer on its way. */
const settledOf = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
	AsyncResult.isSuccess(result) || AsyncResult.isFailure(result)

/**
 * What a settled read gave: its answer, or none where it failed. A failed read must not keep the
 * page waiting for good: the others decide, and Yours says how to make a bot.
 */
const settledOr = <A>(result: AsyncResult.AsyncResult<A, unknown>, none: A): A | undefined =>
	AsyncResult.isFailure(result) ? none : Option.getOrUndefined(stillOpen(result))

/** What a read's change tells the page: that it finished, once it has. */
const whenSettled = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
	settledOf(result) ? LandingMessage.SettledRead() : undefined

export const Landing = Html.component({
	name: "BotsLanding",
	model: Schema.Struct({
		/** reading what decides, or sent on: the reads' answers decide once */
		stand: Schema.Union([
			Schema.TaggedStruct("Reading", {}),
			Schema.TaggedStruct("Going", {}),
		]).pipe(Schema.withDecodingDefaultKey(Effect.succeed({ _tag: "Reading" as const }))),
	}),
	message: LandingMessage,
	queries: {
		bots: { query: HostedBots, args: () => ({}), onChange: whenSettled },
		shared: { query: HostedBotsShared, args: () => ({}), onChange: whenSettled },
		chats: { query: BotChatsMine, args: () => ({}), onChange: whenSettled },
		// a page may meet an older server with no groups: none, then, and the chats decide
		groups: { query: GroupsOf, args: () => ({}), onChange: whenSettled },
		opened: { query: ConversationsOpenedOf, args: () => ({}), onChange: whenSettled },
		// what a first bot could run on: none where there is no model key, or no answer
		models: { query: CodeModels, args: () => ({}), onChange: whenSettled },
	},
}).make({
	init: () => ({ stand: { _tag: "Reading" } }),
	update: ($, message) =>
		LandingMessage.match(message, {
			SettledRead: () => {
				if ($.model.stand._tag === "Going") {
					return $.model
				}
				const at = whereTo(
					settledOr($.queries.chats, []),
					// an older server knows no groups, or no opened rows: none, then, and the chats decide
					AsyncResult.isFailure($.queries.groups)
						? []
						: Option.getOrUndefined(stillOpen($.queries.groups))?.groups,
					settledOr($.queries.bots, []),
					settledOr($.queries.shared, []),
					settledOr($.queries.opened, []),
				)
				const models = settledOr($.queries.models, [])
				if (at === null || (at._tag === "yours" && models === undefined)) {
					return $.model
				}
				return at._tag === "yours" && models !== undefined && models.length > 0
					? $.evolve({ stand: { _tag: "Going" } }).run(
							CopyBot.make({ from: FIRST_BOT, first: true }).pipe(
								Command.match({
									onSuccess: ({ bot }: HostedBotCopied) => LandingMessage.MadeFirst({ id: bot.id }),
									onFailure: (_: typeof Failure.Type) => LandingMessage.MadeFirst({ id: null }),
								}),
							),
						)
					: $.evolve({ stand: { _tag: "Going" } }).run(
							Router.replace(AppRoute, placeOf(at)).pipe(Command.asNoop),
						)
			},
			MadeFirst: ({ id }) =>
				$.evolve({}).run(
					Router.replace(
						AppRoute,
						placeOf(id === null ? { _tag: "yours" } : { _tag: "bot", id }),
					).pipe(Command.asNoop),
				),
		}),
	view: (h) =>
		Page(
			h,
			{ trail: [{ label: "Bots" }] },
			PageColumn(
				h,
				{ style: part.body },
				SkeletonList(h, { label: "Opening your last conversation", count: 4 }),
			),
		),
})

/** A decided place, as its route. */
const placeOf = (at: Place): typeof AppRoute.Type =>
	at._tag === "chat"
		? AppRoute.BotChat({ params: { id: at.id } })
		: at._tag === "group"
			? AppRoute.BotGroup({ params: { id: at.id } })
			: at._tag === "bot"
				? AppRoute.HostedBot({ params: { id: at.id } })
				: AppRoute.BotsYours()
