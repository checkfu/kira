import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { setAside } from "../src/thread/Said.ts"
import type { HomeType } from "@kira/board/Messages"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A message reads as it was written: its lists, bold, code and links drawn, a mention as the
// person's name, line breaks as typed. Nothing anyone writes, an outside agent's words too, becomes
// markup, a link that runs script or leaves for elsewhere, or a picture that loads from elsewhere.

/** A thread as the shell draws it, beside what listens for the pulse. */
const stage = (homeType: HomeType, home: string) =>
	Html.component({
		name: "Stage",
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
									h.div.children(
										LiveIssues(h, { key: "live" }),
										ThreadPanel(h, { key: "thread", props: { homeType, home, archived: false } }),
									),
							}),
					}),
			}),
	})

const FORMATTED = [
	"Launch checklist for @bea@example.com:",
	"- copy **review**",
	"- the `pricing` page, ask `@bea@example.com`",
	"",
	"See [the error](/error/e1) and KIR-1.",
	"second line",
].join("\n")

const HOSTILE = [
	"[run me](javascript:alert(1)) <img src=x onerror=alert(2)> <b>bold?</b>",
	"![tracker](https://elsewhere.example/p.png) [far](//elsewhere.example) [data](data:text/html,hi)",
].join("\n")

describe("a message drawn as written", () => {
	it("sets each mention aside from the words Markdown reads", () => {
		const { text, mentions } = setAside("Hi @bea@example.com and @nobody@example.com", [
			{ email: BEA, name: "Bea" },
		])
		assert.strictEqual(text, "Hi \uE0000\uE001 and @nobody@example.com")
		assert.deepStrictEqual(
			mentions.map((mention) => mention.name),
			["Bea"],
		)
	})

	it("draws a bot's face beside its name, as it is doing, and none for an app", async () => {
		const bot = `agent_${"d".repeat(32)}`
		const app = `agent_${"a".repeat(32)}`
		const chat = `chat_${"1".repeat(32)}`
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			board.hosted.make({ id: bot, name: "Max", emoji: "drop-blue", instructions: "" }, bea, null)
			board.hosted.made(bot, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 3)
			board.hosted.startChat({ id: chat, bot, text: "Go" }, person(BEA, 4))
			board.hosted.attach(chat, "run_1", 5)
			board.channels.create({ id: "c1", title: "general" }, bea, "c1")
			const body = `Ask @${bot} or @${app}`
			board.messages.post({ id: "m1", homeType: "channel", home: "c1", body }, bea, "m1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("channel", "c1"), {})
			const message = HtmlLocator.role("article", { name: /message/ })
			yield* page.expect(Locator.inside(message, Locator.attr("title", bot))).toHaveText(/@Max/u)
			yield* page
				.expect(Locator.inside(message, Locator.attr("data-state", "working")))
				.toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("draws lists, bold, code, links and mentions, and keeps a line break", async () => {
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			board.channels.create({ id: "c1", title: "general" }, bea, "c1")
			board.issues.file({ id: "i1", title: "First" }, bea, "i1")
			board.messages.post({ id: "m1", homeType: "channel", home: "c1", body: FORMATTED }, bea, "m1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("channel", "c1"), {})
			const message = HtmlLocator.role("article", { name: /message/ })
			yield* page.expect(Locator.inside(message, HtmlLocator.role("list"))).toExist()
			yield* page.expect(Locator.inside(message, HtmlLocator.role("listitem"))).toExist()
			yield* page.expect(Locator.inside(message, Locator.tag("strong"))).toExist()
			yield* page.expect(Locator.inside(message, Locator.tag("code"))).toExist()
			// a mention is the person's name; code keeps what was typed
			yield* page.expect(Locator.text("Launch checklist for @Bea:")).toExist()
			yield* page
				.expect(Locator.and(Locator.tag("code"), Locator.text("@bea@example.com")))
				.toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "the error" }))
				.toHaveAttribute("href", "/error/e1")
			yield* page.expect(HtmlLocator.role("link", { name: "KIR-1" })).toExist()
			yield* page.expect(Locator.text("**")).toBeAbsent()
			yield* page.expect(Locator.text("KIR-1.\nsecond line")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("makes no markup, no unsafe link and no outside picture of anyone's words, an outside agent's too", async () => {
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			board.channels.create({ id: "c1", title: "general" }, bea, "c1")
			board.messages.post({ id: "m1", homeType: "channel", home: "c1", body: HOSTILE }, bea, "m1")
			board.messages.post(
				{ id: "m2", homeType: "channel", home: "c1", body: HOSTILE },
				{ ...person(BEA, 3), outside: true },
				"m2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("channel", "c1"), {})
			yield* page.expect(Locator.text("run me")).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "run me" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("link", { name: "far" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("link", { name: "data" })).toBeAbsent()
			yield* page.expect(Locator.tag("img")).toBeAbsent()
			yield* page.expect(Locator.tag("b")).toBeAbsent()
			yield* page.expect(Locator.attr("href", /^(?:javascript|data):|^\/\//iu)).toBeAbsent()
			// the raw HTML reads as the text it is
			yield* page.expect(Locator.text("<b>bold?</b>")).toExist()
			// a picture is a link to it, in its words, and a button that shows it: none is loaded here
			yield* page
				.expect(HtmlLocator.role("button", { name: "Show picture from elsewhere.example" }))
				.toHaveCount(2)
			yield* page.expect(Locator.text("!tracker")).toBeAbsent()
			yield* page
				.expect(
					Locator.and(
						HtmlLocator.role("link", { name: "tracker" }),
						Locator.attr("href", "https://elsewhere.example/p.png"),
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
