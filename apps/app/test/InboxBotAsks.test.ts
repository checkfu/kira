import { actorOf } from "@kira/board/Bots"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { ReadBotAsks } from "../src/bots/Asks.ts"
import { InboxCount } from "../src/InboxCount.ts"
import { InboxNotices } from "../src/InboxNotices.ts"
import { InboxPage } from "../src/InboxPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on live (cut 27): "Check helper" held a call for its person's yes; the rail's Bots icon said 1
// and its chat said Needs you, but the Inbox said "Nothing needs you". An ask is the one thing that
// truly needs a person: each conversation that waits on one is one row, saying what it wants first,
// opening the conversation, and gone once it is answered. Never one row for each call.

const TheInbox = Html.component({
	name: "TheInbox",
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () => InboxNotices(h, { key: "inbox", props: { open: null } }),
						}),
				}),
		}),
})

const CHECK = `agent_${"c".repeat(32)}`
const FIRST = `chat_${"1".repeat(32)}`
const SECOND = `chat_${"2".repeat(32)}`
const THIRD = `chat_${"3".repeat(32)}`

type Held = ReadonlyArray<{ readonly id: string; readonly tool: string; readonly input: string }>

/** Bea's bot "Check helper" with three conversations: the standings given, and the held calls each has. */
const seeded = (
	standings: Record<string, "waiting" | "working" | "idle">,
	held: Record<string, Held>,
) => {
	const { board, layer } = world((made) => {
		made.hosted.make(
			{ id: CHECK, name: "Check helper", emoji: "🦊", instructions: "" },
			person(BEA, 3),
			null,
		)
		made.hosted.made(CHECK, { agent: "host-agent", vault: "v", keyDigest: "d1" }, 4)
		made.hosted.startChat(
			{ id: FIRST, bot: CHECK, text: "Look at the docs", main: true },
			person(BEA, 5),
		)
		made.hosted.startChat({ id: SECOND, bot: CHECK, text: "Morning check" }, person(BEA, 6))
		made.hosted.startChat({ id: THIRD, bot: CHECK, text: "Plan my week" }, person(BEA, 7))
	})
	for (const [chat, standing] of Object.entries(standings)) {
		board.hosted.attach(chat, `run_${chat}`, 9)
		board.hosted.stood(chat, standing, 10)
	}
	const asked = ReadBotAsks.toLayer(
		Effect.succeed(({ id }: { readonly id: string }) => Effect.succeed({ asks: held[id] ?? [] })),
	)
	return { board, layer: Layer.provideMerge(asked, withOutside(layer)) }
}

const SEARCH = { id: "ask_1", tool: "Search Cloudflare docs", input: "{}" }

describe("the inbox and what a bot waits on", () => {
	it("has one row for a conversation held on a call, saying what the bot wants first", async () => {
		const { layer } = seeded({ [FIRST]: "waiting" }, { [FIRST]: [SEARCH] })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			const row = HtmlLocator.role("link", {
				name: /Check helper wants to use Search Cloudflare docs/u,
			})
			yield* page.expect(row).toHaveCount(1)
			yield* page.expect(row).toHaveAttribute("href", `/bots/chats/${FIRST}`)
			yield* page.expect(Locator.text("Nothing is waiting on you")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says whose computer a bot on a machine would act on", async () => {
		const on = { machine: "Mini", kind: "execute", folder: null }
		const { layer } = seeded(
			{ [FIRST]: "waiting" },
			{ [FIRST]: [{ id: "ask_1", tool: "ls", input: "ls", on }] },
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: /Check helper wants to run a command on Mini/u }))
				.toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is one row for each conversation, never one for each call", async () => {
		const many: Held = [
			SEARCH,
			{ id: "ask_2", tool: "bash", input: "{}" },
			{ id: "ask_3", tool: "write", input: "{}" },
		]
		const { layer } = seeded(
			{ [FIRST]: "waiting", [SECOND]: "waiting" },
			{ [FIRST]: many, [SECOND]: [{ id: "ask_4", tool: "bash", input: "{}" }] },
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: /^Check helper wants to/u }))
				.toHaveCount(2)
			yield* page
				.expect(
					HtmlLocator.role("link", { name: /Check helper wants to use Search Cloudflare docs/u }),
				)
				.toHaveCount(1)
			yield* page
				.expect(HtmlLocator.role("link", { name: /Check helper wants to run a command/u }))
				.toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says only that it needs its person until what it wants is read", async () => {
		const { layer } = seeded({ [FIRST]: "waiting" }, {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: /Check helper needs you/u }))
				.toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is gone when the conversation no longer waits, and a conversation at work or at rest has none", async () => {
		const { board, layer } = seeded(
			{ [FIRST]: "waiting", [SECOND]: "working", [THIRD]: "idle" },
			{ [FIRST]: [SEARCH] },
		)
		await Effect.gen(function* () {
			const waiting = yield* HtmlPlay.make(TheInbox, {})
			yield* waiting.expect(HtmlLocator.role("link", { name: /^Check helper/u })).toHaveCount(1)
			// answered: it works again, and the row is worked out afresh from how it stands
			board.hosted.stood(FIRST, "working", 20)
			const after = yield* HtmlPlay.make(TheInbox, {})
			yield* after.expect(HtmlLocator.role("link", { name: /^Check helper/u })).toBeAbsent()
			yield* after.expect(Locator.text("Nothing is waiting on you")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("has a row for a conversation whose bot asked for a secret, though its turn is over, gone once declined", async () => {
		const { board, layer } = seeded({ [FIRST]: "idle" }, {})
		board.secretAsks.ask(
			{
				id: "ask_one1",
				secret: {
					name: "GITHUB_KEY",
					site: "https://api.github.com",
					header: "Authorization",
					before: "Bearer ",
				},
				why: "To read your pull requests",
			},
			CHECK,
			actorOf(BEA, CHECK, "mcp", 20),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			const row = HtmlLocator.role("link", { name: /Check helper needs you/u })
			yield* page.expect(row).toHaveCount(1)
			yield* page.expect(row).toHaveAttribute("href", `/bots/chats/${FIRST}`)
			board.secretAsks.declined("ask_one1", person(BEA, 21))
			const after = yield* HtmlPlay.make(TheInbox, {})
			yield* after.expect(HtmlLocator.role("link", { name: /^Check helper/u })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is in the one list of what waits for a yes", async () => {
		const { layer } = seeded({ [FIRST]: "waiting" }, { [FIRST]: [SEARCH] })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: /Check helper wants to use/u }))
				.toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is not the page's empty words, and is counted beside the rail's Inbox", async () => {
		const { layer } = seeded({ [FIRST]: "waiting" }, { [FIRST]: [SEARCH] })
		const Counted = Html.component({
			name: "TheCount",
			model: Schema.Struct({}),
			message: StageMessage,
		}).make({
			init: () => ({}),
			update: ($) => $.model,
			view: (h) => InboxCount(h, { key: "count", props: { which: "all" } }),
		})
		const Whole = Html.component({
			name: "ThePage",
			model: Schema.Struct({}),
			message: StageMessage,
		}).make({
			init: () => ({}),
			update: ($) => $.model,
			view: (h) =>
				LocaleProvider(h, {
					props: { locale: "en", labels: KIRA_WORDS },
					view: () =>
						NowProvider(h, {
							key: "now",
							view: () =>
								ToastProvider(h, {
									props: {},
									view: () =>
										InboxPage(h, {
											key: "page",
											props: { open: { _tag: "None" }, site: "" },
										}),
								}),
						}),
				}),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Whole, {})
			yield* page.expect(Locator.text("Nothing is waiting on you")).toBeAbsent()
			const count = yield* HtmlPlay.make(Counted, {})
			yield* count.expect(Locator.text("1")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is one row for a group holding a yes, naming the bot, opening the group's page", async () => {
		const { board, layer } = seeded({}, {})
		const SAM = `agent_${"d".repeat(32)}`
		const GROUP = `group_${"4".repeat(32)}`
		board.hosted.make({ id: SAM, name: "Sam", emoji: "🦉", instructions: "" }, person(BEA, 3), null)
		board.hosted.made(SAM, { agent: "host-sam", vault: "v", keyDigest: "d2" }, 4)
		board.botGroups.create(
			{ id: GROUP, title: "Check bot three", bots: [CHECK, SAM], lead: CHECK },
			person(BEA, 5),
			"made",
		)
		const sent = board.botGroups.say(GROUP, "Look at the docs", person(BEA, 20), CHECK)
		if (sent._tag === "Waits") {
			throw new Error("the group is busy")
		}
		board.hosted.attach(sent.chat, `run_${sent.chat}`, 21)
		board.hosted.stood(sent.chat, "waiting", 22)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			const row = HtmlLocator.role("link", { name: /^Check helper needs you/u })
			yield* page.expect(row).toHaveCount(1)
			yield* page.expect(row).toHaveAttribute("href", `/bots/groups/${GROUP}`)
			yield* page.expect(Locator.text("Nothing is waiting on you")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
