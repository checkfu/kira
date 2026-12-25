import type { BotChat, HostedBot } from "@kira/board/HostedBots"
import { Router } from "effect/ui"
import type { Component } from "effect/ui"
import { Story } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Effect } from "effect"
import type { Scope } from "effect"
import { BotsSidebar, SidebarMessage } from "../src/bots/Sidebar.ts"
import { MakeGroup } from "../src/bots/GroupCalls.ts"
import { BUSY, failureOf, IDLE } from "../src/Asked.ts"
import { AppRoute } from "../src/routes.ts"
import { BEA } from "./world.ts"

// The New conversation picker, one message at a time: what each press does to what is chosen, and
// which command it runs. What a person sees is the Plays' (BotsSidebar.test.ts); here every path
// `update` takes is reached, with the reads given.

const MAX = `agent_${"d".repeat(32)}`
const OWL = `agent_${"e".repeat(32)}`
const SAM = `agent_${"f".repeat(32)}`
const MAIN = `chat_${"1".repeat(32)}`
const ADA = "ada@example.com"

const bot = (id: string, name: string, owner: string = BEA, shared = false): HostedBot => ({
	id,
	name,
	emoji: "🦊",
	instructions: "",
	model: null,
	owner,
	mayWrite: true,
	state: "ready",
	offered: false,
	failure: null,
	behind: false,
	createdAt: 1,
	paused: false,
	shared,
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

const chat = (id: string, by: string): BotChat => ({
	id,
	bot: by,
	asideOf: null,
	person: BEA,
	title: "A chat",
	createdAt: 1,
	updatedAt: 2,
	main: true,
	run: "run_1",
	failure: null,
	standing: null,
	unreadAt: null,
	tokens: 0,
})

const PROPS = { bot: null, chat: null, group: null, page: null } as const
/** Max is Bea's, with a conversation already; Owl is hers with none; Sam is Ada's, shared. */
const READS = {
	pins: [],
	bots: [bot(MAX, "Max"), bot(OWL, "Owl")],
	shared: [bot(SAM, "Sam", ADA, true)],
	chats: [chat(MAIN, MAX)],
	people: [],
	muted: [],
	places: { sections: [], places: [] },
	groups: { groups: [] },
}

type Model = Component.Model<typeof BotsSidebar>

/** The picker, open, as a press on New conversation leaves it, with a choice made or not. */
const opened = (chosen: ReadonlyArray<string> = [], title = ""): Model => ({
	open: true,
	title,
	chosen: [...chosen],
	lead: null,
	asked: IDLE,
})

const blank: Model = { open: false, title: "", chosen: [], lead: null, asked: IDLE }

/** One Story, its scope closed when the test ends, as `it.effect` would hold it. */
const story = (name: string, run: () => Effect.Effect<void, never, Scope.Scope>) =>
	it(name, () => run().pipe(Effect.scoped, Effect.runPromise))

describe("the New conversation picker", () => {
	story("opens a bot's own conversation with one bot chosen, and keeps nothing", () =>
		Effect.gen(function* () {
			const s = yield* Story.make(BotsSidebar, PROPS)
			s.given(opened([MAX]), READS)
				.send(SidebarMessage.ClickedBegin())
				.expectExact(Router.push(AppRoute, AppRoute.BotChat({ params: { id: MAIN } })))
			assert.deepStrictEqual(s.model, blank)
			s.resolve(Router.Push, "navigated").expectNone()
			// a bot with no conversation yet: its page, where the first words begin one
			s.given(opened([OWL]), READS)
				.send(SidebarMessage.ClickedBegin())
				.expectExact(Router.push(AppRoute, AppRoute.HostedBot({ params: { id: OWL } })))
			s.resolve(Router.Push, "navigated").expectNone()
		}),
	)

	story(
		"makes a conversation of two or more, led by the first chosen unless another was picked",
		() =>
			Effect.gen(function* () {
				const s = yield* Story.make(BotsSidebar, PROPS)
				s.given(opened([MAX, OWL], "Planning"), READS)
					.send(SidebarMessage.ClickedBegin())
					.expectExact(MakeGroup)
				assert.deepStrictEqual(s.pending[0]?.command.args, {
					title: "Planning",
					bots: [MAX, OWL],
					lead: MAX,
				})
				assert.deepStrictEqual(s.model.asked, BUSY)
				// made: it opens, and the picker keeps nothing
				s.resolve(MakeGroup, "group_made0001").expectExact(
					Router.push(AppRoute, AppRoute.BotGroup({ params: { id: "group_made0001" } })),
				)
				assert.deepStrictEqual(s.model, blank)
				s.resolve(Router.Push, "navigated").expectNone()
				// a lead picked stays the lead
				s.given(opened([MAX, OWL], "Planning"), READS)
					.send(SidebarMessage.PickedLead({ value: OWL }))
					.send(SidebarMessage.ClickedBegin())
					.expectExact(MakeGroup)
				assert.deepStrictEqual(s.pending[0]?.command.args, {
					title: "Planning",
					bots: [MAX, OWL],
					lead: OWL,
				})
				s.resolve(MakeGroup, "group_made0001")
				s.resolve(Router.Push, "navigated").expectNone()
			}),
	)

	story("says why a conversation was not made, and keeps what was chosen for another try", () =>
		Effect.gen(function* () {
			const s = yield* Story.make(BotsSidebar, PROPS)
			s.given(opened([MAX, OWL], "Planning"), READS).send(SidebarMessage.ClickedBegin())
			s.fail(MakeGroup, "You keep 20 groups at most. Put one away first.").expectNone()
			assert.deepStrictEqual(
				[s.model.chosen, s.model.title, s.model.open, failureOf(s.model.asked)],
				[[MAX, OWL], "Planning", true, "You keep 20 groups at most. Put one away first."],
			)
		}),
	)

	story("names the conversation after its bots when none is typed", () =>
		Effect.gen(function* () {
			const s = yield* Story.make(BotsSidebar, PROPS)
			s.given(opened([MAX, OWL]), READS)
				.send(SidebarMessage.ClickedBegin())
				.expectExact(MakeGroup)
			assert.deepStrictEqual(s.pending[0]?.command.args, {
				title: "Max, Owl",
				bots: [MAX, OWL],
				lead: MAX,
			})
			s.resolve(MakeGroup, "group_made0001")
			s.resolve(Router.Push, "navigated").expectNone()
		}),
	)

	story("offers a teammate's shared bot alone, and says why not beside others", () =>
		Effect.gen(function* () {
			const s = yield* Story.make(BotsSidebar, PROPS)
			// beside another: refused in place, and nothing is asked of the server
			s.given(opened([MAX, SAM], "Planning"), READS)
				.send(SidebarMessage.ClickedBegin())
				.expectNone()
			assert.strictEqual(
				failureOf(s.model.asked),
				"A teammate's bot can only be talked to on its own.",
			)
			// alone: its own page, where a conversation with it begins
			s.given(opened([SAM]), READS)
				.send(SidebarMessage.ClickedBegin())
				.expectExact(Router.push(AppRoute, AppRoute.HostedBot({ params: { id: SAM } })))
			s.resolve(Router.Push, "navigated").expectNone()
		}),
	)

	story("takes a bot out of the chosen, and with it any lead it was", () =>
		Effect.gen(function* () {
			const s = yield* Story.make(BotsSidebar, PROPS)
			const both: Model = { ...opened([MAX, OWL]), lead: MAX }
			s.given(both, READS).send(SidebarMessage.ToggledBot({ bot: MAX, on: false }))
			assert.deepStrictEqual([s.model.chosen, s.model.lead], [[OWL], null])
			// the lead that stays, stays
			s.given(both, READS).send(SidebarMessage.ToggledBot({ bot: OWL, on: false }))
			assert.deepStrictEqual([s.model.chosen, s.model.lead], [[MAX], MAX])
			// chosen again, a bot goes to the end
			s.send(SidebarMessage.ToggledBot({ bot: OWL, on: true }))
			assert.deepStrictEqual(s.model.chosen, [MAX, OWL])
		}),
	)

	story("shut, keeps nothing, but not while a conversation is being made", () =>
		Effect.gen(function* () {
			const s = yield* Story.make(BotsSidebar, PROPS)
			s.given(opened([MAX, OWL], "Planning"), READS).send(
				SidebarMessage.ChangedOpen({ open: false }),
			)
			assert.deepStrictEqual(s.model, blank)
			s.given(opened([MAX, OWL], "Planning"), READS).send(SidebarMessage.ClickedBegin())
			s.keepPending(MakeGroup).send(SidebarMessage.ChangedOpen({ open: false }))
			assert.isTrue(s.model.open)
			s.resolve(MakeGroup, "group_made0001")
			s.resolve(Router.Push, "navigated").expectNone()
		}),
	)
})
