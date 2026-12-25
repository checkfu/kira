import type { BotChat, HostedBot } from "@kira/board/HostedBots"
import type { GroupListed } from "@kira/board/BotGroups"
import { refusal } from "@kira/board/Refused"
import { CodeNotFound } from "@kira/wire/CodeApi"
import { Router } from "effect/ui"
import type { Steps } from "effect/ui/testing"
import { Story } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Effect } from "effect"
import { Landing, LandingMessage } from "../src/bots/Landing.ts"
import { AppRoute } from "../src/routes.ts"
import { BEA } from "./world.ts"

// Where Bots opens, in every order its five reads can come back in. `Story.explore` keeps queries
// unloaded (its own doc says so), so the orders are searched here by running a Story for each of
// the 120 orders of the five reads, with `opened` answering and with an older server refusing it:
// nothing is decided until every read stands, then one place is gone to, once, whatever comes
// after. Which conversation, and why, is `whereTo`'s, read straight in BotsLanding.test.ts, where
// the whole landing is a Play too.

const MAX = `agent_${"d".repeat(32)}`
const SAM = `agent_${"e".repeat(32)}`
const C1 = `chat_${"1".repeat(32)}`
const C2 = `chat_${"2".repeat(32)}`
const G1 = `group_${"1".repeat(24)}`

const bot = (id: string, name: string): HostedBot => ({
	id,
	name,
	emoji: "🦊",
	instructions: "",
	model: null,
	owner: BEA,
	mayWrite: true,
	state: "ready",
	offered: false,
	failure: null,
	behind: false,
	createdAt: 1,
	paused: false,
	shared: false,
	people: [],
	remadeAt: null,
	purpose: "",
	draft: null,
	effort: null,
	mode: "free",
	toolsOff: [],
	sites: [],
	pictures: false,
	mayManage: false,
	engine: null,
	machineFolders: [],
	backups: [],
	skills: [],
})

const chat = (id: string, updatedAt: number): BotChat => ({
	id,
	bot: MAX,
	asideOf: null,
	person: BEA,
	title: "A chat",
	createdAt: 1,
	updatedAt,
	main: true,
	run: "run_1",
	failure: null,
	standing: null,
	unreadAt: null,
	tokens: 0,
})

type LandingSteps = Steps.Steps<typeof Landing>
type Read = "bots" | "shared" | "chats" | "groups" | "opened"

/** What each of the landing's five reads answers. */
interface Reads {
	readonly bots: ReadonlyArray<HostedBot>
	readonly shared: ReadonlyArray<HostedBot>
	readonly chats: ReadonlyArray<BotChat>
	readonly groups: { readonly groups: ReadonlyArray<GroupListed> }
	readonly opened: ReadonlyArray<{ readonly conversation: string; readonly at: number }>
}

/** A world's five answers, and where its landing must go. */
interface World {
	readonly reads: Reads
	readonly place: typeof AppRoute.Type
	/** where it goes when an older server refuses `opened`; the same place when left out */
	readonly placeWithoutOpened?: typeof AppRoute.Type
}

const WORLDS: ReadonlyArray<readonly [name: string, world: World]> = [
	[
		"the conversation they last opened, whichever clock a bot's work moved",
		{
			reads: {
				bots: [bot(MAX, "Max")],
				shared: [],
				chats: [chat(C1, 5), chat(C2, 9)],
				groups: { groups: [] },
				opened: [{ conversation: C1, at: 7 }],
			},
			place: AppRoute.BotChat({ params: { id: C1 } }),
			placeWithoutOpened: AppRoute.BotChat({ params: { id: C2 } }),
		},
	],
	[
		"the group whose lane the newest chat is, never the lane alone",
		{
			reads: {
				bots: [bot(MAX, "Max"), bot(SAM, "Sam")],
				shared: [],
				chats: [chat(C1, 5), chat(C2, 9)],
				groups: {
					groups: [
						{
							id: G1,
							title: "Planning",
							lead: MAX,
							updatedAt: 9,
							speaking: null,
							said: null,
							members: [
								{
									bot: MAX,
									name: "Max",
									emoji: "🦊",
									position: 0,
									chat: C2,
									standing: null,
									failure: null,
									unreadAt: null,
								},
								{
									bot: SAM,
									name: "Sam",
									emoji: "🦉",
									position: 1,
									chat: null,
									standing: null,
									failure: null,
									unreadAt: null,
								},
							],
						},
					],
				},
				opened: [],
			},
			place: AppRoute.BotGroup({ params: { id: G1 } }),
		},
	],
	[
		"the first bot they have, where no conversation has begun",
		{
			reads: { bots: [bot(MAX, "Max")], shared: [], chats: [], groups: { groups: [] }, opened: [] },
			place: AppRoute.HostedBot({ params: { id: MAX } }),
		},
	],
]

/** The five reads, in every order. */
const ordersOf = (left: ReadonlyArray<Read>): ReadonlyArray<ReadonlyArray<Read>> =>
	left.length === 0
		? [[]]
		: left.flatMap((each, at) =>
				ordersOf([...left.slice(0, at), ...left.slice(at + 1)]).map((rest) => [each, ...rest]),
			)
const ORDERS = ordersOf(["bots", "shared", "chats", "groups", "opened"])

/** One read's answer loaded into the Story, each by its own name. */
const load = (s: LandingSteps, reads: Reads, read: Read) => {
	switch (read) {
		case "bots": {
			return s.loaded("bots", reads.bots)
		}
		case "shared": {
			return s.loaded("shared", reads.shared)
		}
		case "chats": {
			return s.loaded("chats", reads.chats)
		}
		case "groups": {
			return s.loaded("groups", reads.groups)
		}
		case "opened": {
			return s.loaded("opened", reads.opened)
		}
	}
}

/** One landing's reads arriving in `order`, `opened` answering or an older server refusing it. */
const landedIn = (world: World, order: ReadonlyArray<Read>, openedRefused: boolean) =>
	Effect.gen(function* () {
		const s = yield* Story.make(Landing, {})
		s.loaded("models", [])
		order.forEach((read, at) => {
			if (at > 0) {
				// a read before the last decides nothing
				s.expectNone()
				assert.deepStrictEqual(s.model.stand, { _tag: "Reading" })
			}
			if (read === "opened" && openedRefused) {
				s.loadFailed("opened", refusal("NotFound"))
			} else {
				load(s, world.reads, read)
			}
			if (at < order.length - 1) {
				assert.deepStrictEqual(s.model.stand, { _tag: "Reading" })
			}
		})
		// every read stands: one place, gone to once
		assert.deepStrictEqual(s.model.stand, { _tag: "Going" })
		s.expectExact(
			Router.replace(
				AppRoute,
				openedRefused ? (world.placeWithoutOpened ?? world.place) : world.place,
			),
		)
		s.resolve(Router.Replace, "navigated").expectNone()
		// and nothing that comes after moves the person again
		s.send(LandingMessage.SettledRead()).expectNone()
		assert.deepStrictEqual(s.model.stand, { _tag: "Going" })
	})

describe("the Bots landing's read order", () => {
	assert.strictEqual(ORDERS.length, 120)
	for (const [name, world] of WORLDS) {
		for (const openedRefused of [false, true]) {
			it(`lands in ${name}, in every order of its reads, opened ${openedRefused ? "refused by an older server" : "answered"}`, async () => {
				for (const order of ORDERS) {
					await landedIn(world, order, openedRefused).pipe(Effect.scoped, Effect.runPromise)
				}
			})
		}
	}
})

describe("the Bots landing when a read fails", () => {
	it("is not stuck on Opening: an older server's refused groups mean none, and the chats decide", async () => {
		await Effect.gen(function* () {
			const s = yield* Story.make(Landing, {})
			s.loaded("models", [])
			s.loaded("bots", [bot(MAX, "Max")])
				.loaded("shared", [])
				.loaded("chats", [chat(C1, 5)])
				.loaded("opened", [])
				.loadFailed("groups", new CodeNotFound({ error: "No groups here." }))
			assert.deepStrictEqual(s.model.stand, { _tag: "Going" })
			s.expectExact(Router.replace(AppRoute, AppRoute.BotChat({ params: { id: C1 } })))
			s.resolve(Router.Replace, "navigated").expectNone()
		}).pipe(Effect.scoped, Effect.runPromise)
	})

	it("goes to Yours, which says how to make a bot, when the bots' own read fails", async () => {
		await Effect.gen(function* () {
			const s = yield* Story.make(Landing, {})
			s.loaded("models", [])
			s.loaded("shared", [])
				.loaded("chats", [])
				.loaded("groups", { groups: [] })
				.loaded("opened", [])
				.loadFailed("bots", refusal("NotFound"))
			assert.deepStrictEqual(s.model.stand, { _tag: "Going" })
			s.expectExact(Router.replace(AppRoute, AppRoute.BotsYours()))
			s.resolve(Router.Replace, "navigated").expectNone()
		}).pipe(Effect.scoped, Effect.runPromise)
	})
})
