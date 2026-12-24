import { Router } from "effect/ui"
import type { Component } from "effect/ui"
import { Story } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Effect } from "effect"
import type { Scope } from "effect"
import { BotGroupPage, PageMessage } from "../src/bots/GroupPage.ts"
import { AddGroupMember, GroupAfterRemoval, RemoveGroupMember } from "../src/bots/GroupCalls.ts"
import { BUSY, failureOf, IDLE } from "../src/Asked.ts"
import { NOT_SENT } from "../src/bots/Send.ts"
import { AppRoute } from "../src/routes.ts"

// A conversation's roster, one message at a time: a bot asked to join, and one taken out, with
// what each answer from the server does to the page. Where the person goes after a removal is
// read from that answer alone (GroupRemove.scene.test.ts shows it); here every path `update`
// takes is reached.

const MAX = `agent_${"a".repeat(32)}`
const REX = `agent_${"c".repeat(32)}`
const GROUP = `group_${"1".repeat(24)}`
const LANE = `chat_${"1".repeat(32)}`

type Model = Component.Model<typeof BotGroupPage>

/** The page with its picker open, as a press on Add a bot leaves it. */
const picking = (): Model => ({
	send: NOT_SENT,
	to: null,
	given: null,
	sends: 0,
	asked: IDLE,
	adding: true,
	narrow: false,
	settings: false,
})

/** One Story, its scope closed when the test ends. */
const story = (name: string, run: () => Effect.Effect<void, never, Scope.Scope>) =>
	it(name, () => run().pipe(Effect.scoped, Effect.runPromise))

const after = (archived: boolean, bot: string, chat: string | null) =>
	GroupAfterRemoval.make({ archived, members: [{ bot, chat }] })

describe("a bot of the conversation's roster", () => {
	story("asked to join is kept as the roster's change; joined, the picker closes", () =>
		Effect.gen(function* () {
			const s = yield* Story.make(BotGroupPage, { id: GROUP })
			// the page's reads are the view's: nothing here waits on them
			s.given(picking())
				.keepPending("group")
				.keepPending("bots")
				.keepPending("me")
				.send(PageMessage.ClickedAddBot({ bot: REX }))
			s.expectExact(AddGroupMember)
			assert.deepStrictEqual(s.pending[0]?.command.args, { id: GROUP, bot: REX })
			assert.deepStrictEqual([s.model.adding, s.model.asked], [true, BUSY])
			s.resolve(AddGroupMember, undefined).expectNone()
			assert.deepStrictEqual([s.model.adding, s.model.asked], [false, IDLE])
			// refused: the picker stays open, and why is said
			s.send(PageMessage.OpenedAddBot({ open: true }))
				.send(PageMessage.ClickedAddBot({ bot: REX }))
				.expectExact(AddGroupMember)
			assert.deepStrictEqual(s.pending[0]?.command.args, { id: GROUP, bot: REX })
			s.fail(AddGroupMember, "A group is 2 to 6 bots.").expectNone()
			assert.deepStrictEqual(
				[s.model.adding, failureOf(s.model.asked)],
				[true, "A group is 2 to 6 bots."],
			)
		}),
	)

	story("taken out sends the person where the server says: to the bot left, or nowhere", () =>
		Effect.gen(function* () {
			const s = yield* Story.make(BotGroupPage, { id: GROUP })
			s.keepPending("group").keepPending("bots").keepPending("me")
			// one bot left, the group put away, and that bot's conversation is a chat: to it
			s.send(PageMessage.ClickedRemoveBot({ bot: REX })).expectExact(RemoveGroupMember)
			assert.deepStrictEqual(s.pending[0]?.command.args, { id: GROUP, bot: REX })
			s.resolve(RemoveGroupMember, after(true, MAX, LANE)).expectExact(
				Router.replace(AppRoute, AppRoute.BotChat({ params: { id: LANE } })),
			)
			s.resolve(Router.Replace, "navigated").expectNone()
			// the bot left has no chat yet: its own page, where the first words begin one
			s.send(PageMessage.ClickedRemoveBot({ bot: REX })).expectExact(RemoveGroupMember)
			assert.deepStrictEqual(s.pending[0]?.command.args, { id: GROUP, bot: REX })
			s.resolve(RemoveGroupMember, after(true, MAX, null)).expectExact(
				Router.replace(AppRoute, AppRoute.HostedBot({ params: { id: MAX } })),
			)
			s.resolve(Router.Replace, "navigated").expectNone()
			// more than one left: the group goes on, and the page stays, at rest
			s.send(PageMessage.ClickedRemoveBot({ bot: REX })).expectExact(RemoveGroupMember)
			assert.deepStrictEqual(s.pending[0]?.command.args, { id: GROUP, bot: REX })
			s.resolve(RemoveGroupMember, after(false, MAX, null)).expectNone()
			assert.deepStrictEqual(s.model.asked, IDLE)
			// refused: why is said, and the page stays
			s.send(PageMessage.ClickedRemoveBot({ bot: REX })).expectExact(RemoveGroupMember)
			assert.deepStrictEqual(s.pending[0]?.command.args, { id: GROUP, bot: REX })
			s.fail(RemoveGroupMember, "That bot is not in the group.").expectNone()
			assert.strictEqual(failureOf(s.model.asked), "That bot is not in the group.")
		}),
	)

	story(
		"turned phone-wide, takes the roster's buttons into its menu, and back when wide again",
		() =>
			Effect.gen(function* () {
				const s = yield* Story.make(BotGroupPage, { id: GROUP })
				s.given(picking())
					.keepPending("group")
					.keepPending("bots")
					.keepPending("me")
					.send(PageMessage.ChangedWidth({ narrow: true }))
				assert.isTrue(s.model.narrow)
				s.send(PageMessage.ChangedWidth({ narrow: false }))
				assert.isFalse(s.model.narrow)
			}),
	)
})
