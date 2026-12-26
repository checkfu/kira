import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute, codeFromMessageHref } from "../src/routes.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { MESSAGE_MORE } from "../src/thread/MessageView.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A channel's thread on a real board in memory: a message that a Code session was
// asked for in shows that session under itself, as it stands now.

/** A channel's thread as the shell draws it, beside what listens for the pulse. */
const General = Html.component({
	name: "General",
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
									ThreadPanel(h, {
										key: "thread",
										props: { homeType: "channel", home: "c1", archived: false },
									}),
								),
						}),
				}),
		}),
})

const started = HtmlLocator.role("group", { name: "Sessions started here" })

describe("a thread", () => {
	it("shows under a message the session asked for in it, and how it stands as that changes", async () => {
		const { board, layer, pulse } = world((board) => {
			const bea = person(BEA, 2)
			board.channels.create({ id: "c1", title: "general" }, bea, "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Someone fix the login bug" },
				bea,
				"m1",
			)
			board.messages.post({ id: "m2", homeType: "channel", home: "c1", body: "Lunch?" }, bea, "m2")
			board.code.host(
				{ id: "s1", title: "Fix login", project: null, prompt: "Fix the login bug" },
				person(BEA, 3),
				"k1",
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* page.expect(Locator.text("Lunch?")).toExist()
			// one message was asked in, so one group: the other message has none
			yield* page.expect(started).toHaveCount(1)
			yield* page.expect(Locator.inside(started, Locator.text("Fix login"))).toExist()
			yield* page.expect(Locator.inside(started, Locator.text("starting"))).toExist()
			// the host gives it its run and its agent is at work: the chip follows on the pulse
			board.code.attach("s1", "run_s1", person(BEA, 4), "p1")
			board.code.stood("s1", "working", 5)
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* page.expect(Locator.inside(started, Locator.text("working"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// SEEN: "starting" there, and "Queued" on the same session's row and page
	it("says a session is queued while its person has all their runs going", async () => {
		const { layer } = world((board) => {
			board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Someone fix the login bug" },
				person(BEA, 2),
				"m1",
			)
			for (const id of ["s1", "s2", "s3"]) {
				board.code.host({ id, title: id, project: null, prompt: "Go" }, person(BEA, 3), id)
				board.code.attach(id, `run_${id}`, person(BEA, 4), `run_${id}`)
				board.code.stood(id, "working", 5)
			}
			board.code.host(
				{ id: "s4", title: "Fix login", project: null, prompt: "Fix the login bug" },
				person(BEA, 6),
				"s4",
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* page.expect(Locator.inside(started, Locator.text("queued"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers to start a session from a message that stands, by its address", async () => {
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			board.channels.create({ id: "c1", title: "general" }, bea, "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Someone fix the login bug" },
				bea,
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			// behind the message's own More: starting one spends model time, so it is not one slip away
			yield* page.click(HtmlLocator.role("button", { name: MESSAGE_MORE }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Start a session/u }))
			const at = yield* Router.currentRoute(AppRoute)
			assert.strictEqual(AppRoute.print(at), codeFromMessageHref("m1"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	describe("a reply under a session started there", () => {
		const ADA = "ada@example.com"
		/** A message in #general that a session on kira's host was started from, by this person. */
		const asked = (owner: string) =>
			world(
				(board) => {
					const bea = person(BEA, 2)
					board.people.invite(ADA, bea)
					board.people.join(ADA, "Ada", person(ADA, 2))
					board.channels.create({ id: "c1", title: "general" }, bea, "c1")
					board.projects.create({ id: "p1", title: "Web" }, bea, "p1")
					board.projects.edit("p1", "repo", null, "https://github.com/acme/web", bea, "p1r")
					board.messages.post(
						{ id: "m1", homeType: "channel", home: "c1", body: "Someone fix the login bug" },
						bea,
						"m1",
					)
					board.code.host(
						{ id: "code_s1", title: "Fix login", project: "p1", prompt: "Fix it" },
						person(owner, 3),
						"h1",
						"m1",
					)
					board.code.attach("code_s1", "run_1", person(owner, 4), "a1")
					board.pullRequests.seen(
						{
							repo: "acme/web",
							number: 12,
							title: "Fix login",
							url: "https://github.com/acme/web/pull/12",
							state: "open",
							body: "",
							branch: "kira/code_s1",
						},
						5,
					)
				},
				["sonnet"],
			)
		const mode = HtmlLocator.role("combobox", { name: "Mode" })

		it("shows the pull request its branch opened, out to GitHub", async () => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(General, {})
				yield* page
					.expect(
						Locator.inside(started, HtmlLocator.role("link", { name: "Pull request #12, open" })),
					)
					.toHaveAttribute("href", "https://github.com/acme/web/pull/12")
			}).pipe(Effect.scoped, Effect.provide(asked(BEA).layer), Effect.runPromise)
		})

		it("can also tell its agent, for its own person: the reply stays in the thread either way", async () => {
			const { board, layer } = asked(BEA)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(General, {})
				// a new message in the channel goes nowhere else
				yield* page.expect(mode).toBeAbsent()
				yield* page.click(HtmlLocator.role("button", { name: "Reply" }))
				// the modes come with the reply, after the composer: the first is the one in force
				yield* page.expect(mode).toHaveValue("reply")
				// the reply's own field: the composer around it carries the same name
				const box = Locator.inside(HtmlLocator.label("Write a reply"), Locator.tag("textarea"))
				// Reply goes straight to it: on a phone, no second tap to start typing
				// (the host records mounts instead of running them: the field's is asked to focus)
				const { host } = yield* TestHost.TestHost
				assert.deepStrictEqual(
					host
						.mounts()
						.filter((m) => m.mount.name === "Composer.FocusDraft")
						.map((m) => m.mount.args),
					// the channel's own composer stays, unasked; the open thread's reply is focused
					[{ focus: false }, { focus: true }],
				)
				yield* page.change(mode, "agent")
				yield* page.type(box, "Use the new session cookie")
				yield* page.keydown(box, "Enter")
				// no host answers here: it says the agent didn't get it, and the reply is posted
				yield* page
					.expect(HtmlLocator.role("alert"))
					.toHaveText(/^The reply is in the thread, but the agent didn't get it/u)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			const replies = board.messages
				.thread("channel", "c1")
				.filter((message) => message.parent === "m1")
			assert.deepStrictEqual(
				replies.map((message) => message.body),
				["Use the new session cookie"],
			)
		})

		it("offers nothing more to anyone but the session's person", async () => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(General, {})
				yield* page.click(HtmlLocator.role("button", { name: "Reply" }))
				// the thread opens beside the channel, its first message at the top
				yield* page
					.expect(HtmlLocator.role("complementary", { name: "Thread" }))
					.toHaveText(/Someone fix the login bug/u)
				yield* page.expect(HtmlLocator.label("Write a reply")).toExist()
				yield* page.expect(mode).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(asked(ADA).layer), Effect.runPromise)
		})
	})
})
