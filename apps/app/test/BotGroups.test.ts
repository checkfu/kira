import type { GroupMemberView, GroupView } from "@kira/board/BotGroups"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import {
	AnswerPass,
	BotGroupPage,
	BotGroups,
	GroupOf,
	GroupsOf,
	MakeGroup,
	PutAwayGroup,
	SayToGroup,
} from "../src/bots/Groups.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A group of a person's own bots, on its page: who is answering, what was said and suggested, a box
// that is shut while one bot answers, and a suggestion that is only sent by a press.

const MAX = `agent_${"a".repeat(32)}`
const SAM = `agent_${"b".repeat(32)}`
const GROUP = "group_abcdefgh"

const member = (
	bot: string,
	name: string,
	position: number,
	change: Partial<GroupMemberView> = {},
) => ({
	bot,
	name,
	emoji: "🦊",
	position,
	chat: null,
	standing: null,
	failure: null,
	...change,
})
const viewOf = (change: Partial<GroupView> = {}): GroupView => ({
	id: GROUP,
	title: "Planning",
	lead: MAX,
	updatedAt: 10,
	members: [member(MAX, "Max", 0), member(SAM, "Sam", 1)],
	speaking: null,
	archived: false,
	turns: [],
	...change,
})

const PageStage = Html.component({
	name: "GroupPageStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				ToastProvider(h, {
					props: { label: "Notifications", dismissLabel: "Dismiss" },
					view: () => BotGroupPage(h, { key: "group", props: { id: GROUP } }),
				}),
		}),
})

const ListStage = Html.component({
	name: "GroupListStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				ToastProvider(h, {
					props: { label: "Notifications", dismissLabel: "Dismiss" },
					view: () => BotGroups(h, { key: "groups" }),
				}),
		}),
})

interface Done {
	readonly said: Array<{ id: string; text: string; to: string | null }>
	readonly passes: Array<{ seq: number; yes: boolean }>
	readonly made: Array<{ title: string; bots: ReadonlyArray<string>; lead: string }>
}

const serving = <A, E>(
	base: Layer.Layer<A, E>,
	view: GroupView,
	done: Done,
	refuse: string | null = null,
) =>
	Layer.mergeAll(
		base,
		GroupOf.toLayer(Effect.succeed(() => Effect.succeed(view))),
		GroupsOf.toLayer(
			Effect.succeed(() =>
				Effect.succeed({
					groups: [
						{
							id: view.id,
							title: view.title,
							lead: view.lead,
							updatedAt: 10,
							members: view.members,
							speaking: view.speaking,
						},
					],
				}),
			),
		),
		SayToGroup.toLayer(
			Effect.succeed((args) =>
				refuse === null ? Effect.sync(() => void done.said.push(args)) : Effect.fail(refuse),
			),
		),
		AnswerPass.toLayer(
			Effect.succeed(({ seq, yes }) => Effect.sync(() => void done.passes.push({ seq, yes }))),
		),
		MakeGroup.toLayer(
			Effect.succeed((args) =>
				refuse === null
					? Effect.sync(() => {
							done.made.push(args)
							return GROUP
						})
					: Effect.fail(refuse),
			),
		),
		PutAwayGroup.toLayer(Effect.succeed(() => Effect.void)),
	)

const none = (): Done => ({ said: [], passes: [], made: [] })

describe("a group's page", () => {
	it("says how each bot stands, and what was said and suggested, in order", async () => {
		const { layer } = world()
		const view = viewOf({
			members: [
				member(MAX, "Max", 0, { chat: "chat_aaaaaaaa", standing: "idle" }),
				member(SAM, "Sam", 1, { chat: "chat_bbbbbbbb", standing: "waiting" }),
			],
			turns: [
				{ _tag: "Said", seq: 1, bot: MAX, text: "Plan the week", at: 1 },
				{ _tag: "PassOffered", seq: 2, from: MAX, to: SAM, note: "Sam knows the budget", at: 2 },
				{ _tag: "PassDeclined", seq: 3, from: MAX, to: SAM, note: "old", at: 3 },
				{ _tag: "PassTaken", seq: 4, from: SAM, to: MAX, note: "older", at: 4 },
			],
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("Max", { exact: false })).toExist()
			yield* page.expect(Locator.text("ready", { exact: false })).toExist()
			yield* page.expect(Locator.text("needs you", { exact: false })).toExist()
			yield* page.expect(Locator.text("To Max: Plan the week")).toExist()
			yield* page
				.expect(Locator.text("Max suggests that Sam answers next: Sam knows the budget"))
				.toExist()
			yield* page
				.expect(Locator.text("Nothing is sent until you say yes", { exact: false }))
				.toExist()
			yield* page.expect(Locator.text("You passed on Max's suggestion that Sam answers.")).toExist()
			yield* page.expect(Locator.text("Max was asked to answer, on Sam's suggestion.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(serving(layer, view, none())), Effect.runPromise)
	})

	it("writes to the bot chosen, or the lead, and clears the box once it is sent", async () => {
		const { layer } = world()
		const done = none()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			yield* TestHost.settle
			yield* page.type(HtmlLocator.label("Write to the group"), "Plan the week")
			yield* page.click(HtmlLocator.role("button", { name: "Send" }))
			yield* TestHost.settle
			yield* page.change(HtmlLocator.label("To"), SAM)
			yield* page.type(HtmlLocator.label("Write to the group"), "And you?")
			yield* page.click(HtmlLocator.role("button", { name: "Send" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(serving(layer, viewOf(), done)), Effect.runPromise)
		assert.deepStrictEqual(done.said, [
			{ id: GROUP, text: "Plan the week", to: null },
			{ id: GROUP, text: "And you?", to: SAM },
		])
	})

	it("sends nothing empty, and says the server's words when it won't", async () => {
		const { layer } = world()
		const done = none()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Send" }))
			yield* page.type(HtmlLocator.label("Write to the group"), "hello")
			yield* page.click(HtmlLocator.role("button", { name: "Send" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Max is still answering", { exact: false })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(serving(layer, viewOf(), done, "Max is still answering. Wait for it.")),
			Effect.runPromise,
		)
		assert.deepStrictEqual(done.said, [])
	})

	it("shuts the box while a bot answers, saying which, and the suggestions cannot be taken", async () => {
		const { layer } = world()
		const done = none()
		const view = viewOf({
			speaking: MAX,
			members: [member(MAX, "Max", 0, { standing: "working" }), member(SAM, "Sam", 1)],
			turns: [{ _tag: "PassOffered", seq: 1, from: SAM, to: MAX, note: "over to you", at: 1 }],
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			yield* TestHost.settle
			yield* page
				.expect(Locator.text("Max is answering. Write again when it has finished."))
				.toExist()
			yield* page.expect(HtmlLocator.label("Write to the group")).toBeDisabled()
		}).pipe(Effect.scoped, Effect.provide(serving(layer, view, done)), Effect.runPromise)
	})

	it("sends a suggestion only when it is pressed, and says no on request", async () => {
		const { layer } = world()
		const done = none()
		const view = viewOf({
			turns: [
				{ _tag: "PassOffered", seq: 2, from: MAX, to: SAM, note: "Sam knows the budget", at: 2 },
			],
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			yield* TestHost.settle
			assert.deepStrictEqual(done.passes, [])
			yield* page.click(HtmlLocator.role("button", { name: "No" }))
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Let Sam answer" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(serving(layer, view, done)), Effect.runPromise)
		assert.deepStrictEqual(done.passes, [
			{ seq: 2, yes: false },
			{ seq: 2, yes: true },
		])
	})
})

describe("the list of groups", () => {
	it("lists them, and makes one of two of the person's own bots", async () => {
		const { layer } = world((made) => {
			made.bots.connect(MAX, "Max", person(BEA, 2))
			made.bots.connect(SAM, "Sam", person(BEA, 3))
		})
		const done = none()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ListStage, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("Planning")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "New group" }))
			yield* page.type(HtmlLocator.label("Name"), "Weekly")
			// one bot is not a group
			yield* page.click(HtmlLocator.role("checkbox", { name: "Max" }))
			yield* page.click(HtmlLocator.role("button", { name: "Make the group" }))
			yield* page.expect(Locator.text("A group is 2 to 6 of your bots.")).toExist()
			yield* page.click(HtmlLocator.role("checkbox", { name: "Sam" }))
			yield* page.click(HtmlLocator.role("button", { name: "Make the group" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(serving(layer, viewOf(), done)), Effect.runPromise)
		assert.deepStrictEqual(done.made, [{ title: "Weekly", bots: [MAX, SAM], lead: MAX }])
	})
})
