import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestClock } from "effect/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Refused } from "@kira/board/Refused"
import { CodePromptSearch, Everything } from "../src/Kira.ts"
import { NewIssueKey } from "../src/NewIssueKey.ts"
import { Search } from "../src/Search.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The search palette on a real board in memory.

const onIssue = (issue: number | null) =>
	Html.component({
		name: "OnIssue",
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
						props: {},
						view: () => Search(h, { key: "search", props: { issue } }),
					}),
			}),
	})

const ThePalette = Html.component({
	name: "ThePalette",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				ToastProvider(h, { props: {}, view: () => Search(h, { key: "search", props: {} }) }),
		}),
})

/** Search beside C's New issue, as the shell mounts them. */
const BesideNewIssue = Html.component({
	name: "BesideNewIssue",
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
					props: {},
					view: () =>
						h.div.children(
							Search(h, { key: "search", props: {} }),
							NewIssueKey(h, { key: "new-issue-key", props: { project: null } }),
						),
				}),
		}),
})

const option = (title: string) => HtmlLocator.role("option", { name: new RegExp(title) })

describe("search", () => {
	it("distinguishes bots with the same name before opening one", async () => {
		const { layer } = world((board) => {
			for (const [letter, name] of [
				["a", "Max"],
				["b", "Max"],
				["c", "Maxwell"],
			] as const) {
				board.hosted.make(
					{ id: "agent_" + letter.repeat(32), name, emoji: "🦊", instructions: "" },
					person(BEA, 3),
					null,
				)
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), "Max")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			for (const letter of ["a", "b"]) {
				yield* page
					.expect(option("Max.*" + letter.repeat(6)))
					.toHaveAttribute("href", "/bots/yours/agent_" + letter.repeat(32))
			}
			yield* page.expect(option("^Maxwell$")).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("finds a doc and a design file of one title, and says which is the design", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "d", title: "Launch plan" }, person(BEA, 2), "k1")
			board.docs.create({ id: "f", kind: "design", title: "Launch plan" }, person(BEA, 3), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), "launch")
			// one read once the typing pauses
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.role("option", { name: /^Launch plan$/ }))
				.toHaveAttribute("href", "/doc/d")
			// the design file says so, and opens on its own page
			yield* page
				.expect(HtmlLocator.role("option", { name: /^Launch plan\s*Design$/ }))
				.toHaveAttribute("href", "/design/f")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("finds a table's row by a word in any cell, and shows the cell", async () => {
		const { layer } = world((board) => {
			board.tables.create({ id: "t1", title: "Customers" }, person(BEA, 2), "k1")
			for (const [id, name, kind] of [
				["f_name", "Name", "text"],
				["f_plan", "Plan", "number"],
				["f_mail", "Contact", "email"],
			] as const) {
				board.tables.addField("t1", { id, name, kind }, person(BEA, 3), id)
			}
			board.tables.addRow(
				{ id: "r1", table: "t1", cells: { f_name: "Grace", f_mail: "grace@shop.example" } },
				person(BEA, 4),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), "shop.example")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page
				.expect(option("Grace.*Contact: grace@shop.example.*in Customers"))
				.toHaveAttribute("href", "/row/r1")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1155): a doc's line showed its markdown ("**heavy words**", "[link](…)")
	it("shows a doc's line in plain words, as a message's", async () => {
		const { layer } = world((board) => {
			board.docs.create(
				{
					id: "d",
					title: "Plan",
					text: "Some **heavy** room and a [link](/issue/KIR-6) with `code`",
				},
				person(BEA, 2),
				"k1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), "room")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.role("option", { name: /^Plan/ }))
				.toHaveText(/^Plan\s*Some heavy room and a link with code$/u)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("shows the line of a doc that holds the words under its title, the words marked", async () => {
		const { layer } = world((board) => {
			board.docs.create(
				{ id: "d", title: "Plan", text: "Intro\n\n- Book the room for the Launch" },
				person(BEA, 2),
				"k1",
			)
			// found by its title alone: no line under it
			board.docs.create(
				{ id: "t", title: "Launch room notes", text: "Nothing" },
				person(BEA, 3),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), "launch room")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			const hit = HtmlLocator.role("option", { name: /^Plan/ })
			yield* page.expect(hit).toHaveText(/^Plan\s*Book the room for the Launch$/u)
			// the words asked are the marked parts, in the line's own letters
			for (const word of ["room", "Launch"]) {
				yield* page
					.expect(Locator.inside(hit, Locator.and(Locator.tag("mark"), Locator.text(word))))
					.toExist()
			}
			// "Book" is not one of them
			yield* page
				.expect(Locator.inside(hit, Locator.and(Locator.tag("mark"), Locator.text("Book"))))
				.toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("option", { name: /^Launch room notes$/ }))
				.toHaveAttribute("href", "/doc/t")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// an issue is found by its key, by its title and by its description, and something else may carry
	// its words: an automation named after it, a comment that quotes it. Its own row is there once,
	// and so is what Enter opens
	it("shows an issue once, however many ways the words find it", async () => {
		const { layer } = world((board) => {
			const title = "Fix 1: the export stops"
			board.issues.file({ id: "i1", title, description: `${title} halfway` }, person(BEA, 2), "k1")
			board.automations.create({ id: "a1", title: `Repeat: ${title}` }, person(BEA, 3), "k2")
			board.messages.post(
				{ id: "m1", homeType: "issue", home: "i1", body: title },
				person(BEA, 4),
				"k3",
			)
		})
		const rows = HtmlLocator.role("option")
		const own = Locator.make("the issue's own rows", (root) =>
			Locator.all(root, rows).filter((node) =>
				/^\/issue\/KIR-1(\/[^#]*)?$/u.test(String(node.attrs?.["href"])),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			for (const words of ["Fix 1: the export stops", "KIR-1", "1"]) {
				yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), words)
				yield* TestClock.adjust("200 millis")
				yield* TestHost.settle
				yield* page.expect(own).toHaveCount(1)
			}
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// SEEN: the field asked to search issues, projects, docs and messages, while it finds rows and
	// automations too
	it("asks to search everything, as it does", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* page
				.expect(HtmlLocator.role("combobox", { name: "Search" }))
				.toHaveAttribute("placeholder", "Search everything…")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("finds a conversation by what was said in it, opening at the turn, and a bot chat with its bot", async () => {
		const MAX = `agent_${"a".repeat(32)}`
		const SAM = `agent_${"b".repeat(32)}`
		let chat = ""
		const { layer } = world((board) => {
			board.code.host(
				{ id: "s1", title: "Fix the cart", prompt: "Fix it", model: "m" },
				person(BEA, 2),
				"k-s1",
			)
			board.code.attach("s1", "run_1", person(BEA, 3), "k-a1")
			board.code.stood("s1", "idle", 4)
			board.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 2),
				"https://door.example",
			)
			board.hosted.made(MAX, { agent: "agent_1", vault: "vlt_1", keyDigest: "d1" }, 3)
			board.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Hi" }, person(BEA, 4))
			board.hosted.attach("chat_00000001", "run_2", 5)
			board.hosted.stood("chat_00000001", "idle", 6)
			board.hosted.make(
				{ id: SAM, name: "Sam", emoji: "🦉", instructions: "" },
				person(BEA, 7),
				null,
			)
			board.hosted.made(SAM, { agent: "agent_2", vault: "vlt_2", keyDigest: "d2" }, 8)
			const id = "group_abcdefgh"
			board.botGroups.create(
				{ id, title: "Planning", bots: [MAX, SAM], lead: SAM },
				person(BEA, 9),
				"group",
			)
			const sent = board.botGroups.say(id, "Go", person(BEA, 10), SAM)
			assert.equal(sent._tag, "Start")
			if (sent._tag === "Start") {
				chat = sent.chat
				board.hosted.attach(chat, "run_3", 11)
				board.hosted.stood(chat, "idle", 12)
			}
			const said = (seq: number, type: string, text: string) => ({
				seq,
				id: `e${seq}`,
				type,
				at: "2026-12-24T00:00:00Z",
				text,
				tool: null,
				toolId: null,
				kind: null,
				isError: false,
				tokens: 0,
			})
			for (const due of board.said.due(5)) {
				board.said.keep(due, [
					said(1, "user.message", "Go"),
					said(2, "agent.message", "The tangerine helper rounds twice."),
				])
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), "tangerine helper")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.role("option", { name: /^Fix the cart.*rounds twice/ }))
				.toHaveAttribute("href", "/code/s1?turn=e1")
			yield* page
				.expect(HtmlLocator.role("option", { name: /with Max/ }))
				.toHaveAttribute("href", "/bots/chats/chat_00000001?turn=e1")
			yield* page
				.expect(HtmlLocator.role("option", { name: /with Sam/ }))
				.toHaveAttribute("href", `/bots/groups/group_abcdefgh?turn=${chat}-e1`)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// SEEN: "walk row" said Nothing matches for a table's row of that name, and an automation's
	// name found nothing either
	it("finds a table's row and an automation by their names, each opening its own page", async () => {
		const { layer } = world((board) => {
			board.tables.create({ id: "t1", title: "Chores" }, person(BEA, 2), "k-t1")
			board.tables.addField(
				"t1",
				{ id: "f_name", name: "Name", kind: "text" },
				person(BEA, 3),
				"k-f1",
			)
			board.tables.addRow(
				{ id: "r1", table: "t1", cells: { f_name: "Walk row" } },
				person(BEA, 4),
				"k-r1",
			)
			board.automations.create({ id: "a1", title: "Walk row reminder" }, person(BEA, 5), "k-a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), "walk row")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			// the row says which table it is in
			yield* page
				.expect(HtmlLocator.role("option", { name: /^Walk row\s*in Chores$/ }))
				.toHaveAttribute("href", "/row/r1")
			yield* page
				.expect(HtmlLocator.role("option", { name: /^Walk row reminder$/ }))
				.toHaveAttribute("href", "/automation/a1")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// SEEN on the stage: a table's name and a channel's name found nothing ("Nothing matches"),
	// though each has its own page and the palette says it searches everything.
	it("finds a table and a channel by their names, each opening its own page", async () => {
		const { layer } = world((board) => {
			board.tables.create({ id: "t1", title: "Crew roster" }, person(BEA, 2), "k-t1")
			board.channels.create({ id: "c1", title: "crew-chat" }, person(BEA, 3), "k-c1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), "crew")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.role("option", { name: /^Crew roster$/ }))
				.toHaveAttribute("href", "/table/t1")
			yield* page
				.expect(HtmlLocator.role("option", { name: /^# crew-chat$/ }))
				.toHaveAttribute("href", "/chat/c1")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1319): a saved issue view and a dashboard were found by no name, though
	// the palette says it searches everything and each has a page
	for (const [name, words, title, href] of [
		["a saved view", "done ones", "Done ones", "/view/v1"],
		["a dashboard", "driver numbers", "Driver numbers", "/dashboard/dash_1"],
		["an archived dashboard", "mercury launch", "Mercury launch.*Archived", "/dashboard/dash_2"],
	] as const) {
		it(`finds ${name} by its name, opening its own page`, async () => {
			const { layer } = world((board) => {
				board.views.save(
					{
						id: "v1",
						name: "Done ones",
						home: "all",
						tab: "all",
						chosen: {
							status: ["done"],
							priority: [],
							assignee: [],
							delegate: [],
							project: [],
							archived: [],
							parent: [],
							outside: [],
							labels: [],
							creator: [],
							member: [],
							milestone: [],
							cycle: [],
							due: [],
							created: [],
							updated: [],
							title: [],
							not: [],
						},
						layout: "list",
					},
					person(BEA, 2),
				)
				board.dashboards.create({ id: "dash_1", title: "Driver numbers" }, person(BEA, 3), "d1")
				board.dashboards.create({ id: "dash_2", title: "Mercury launch" }, person(BEA, 4), "d2")
				board.dashboards.edit("dash_2", "archived", false, true, person(BEA, 5), "a2")
			})
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(ThePalette, {})
				yield* page.press("k", { meta: true })
				yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), words)
				yield* TestClock.adjust("200 millis")
				yield* TestHost.settle
				yield* page
					.expect(HtmlLocator.role("option", { name: new RegExp(`^${title}$`, "u") }))
					.toHaveAttribute("href", href)
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
		})
	}

	// SEEN 2026-12-19 (KIR-1230): a table made inside a doc was never found by its name
	it("finds a table made inside a doc by its name, under Tables", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "d1", title: "Plan", text: "Money." }, person(BEA, 2), "k-d1")
			board.tables.create({ id: "t1", title: "Budget lines", doc: "d1" }, person(BEA, 3), "k-t1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), "budget")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.role("option", { name: /^Budget lines$/ }))
				.toHaveAttribute("href", "/table/t1")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("opens a matching canvas comment on its design or whiteboard at the comment", async () => {
		const { layer } = world((board) => {
			for (const kind of ["design", "whiteboard"] as const) {
				board.docs.create({ id: kind, title: "Plan", kind }, person(BEA, 2), kind)
				board.messages.post(
					{ id: "m-" + kind, homeType: "doc", home: kind, body: "Rollout on " + kind },
					person(BEA, 3),
					"m-" + kind,
				)
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), "rollout")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			for (const kind of ["design", "whiteboard"]) {
				yield* page
					.expect(option("Rollout on " + kind))
					.toHaveAttribute("href", "/" + kind + "/" + kind + "#message-m-" + kind)
			}
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// SEEN on the stage: a comment found on an issue opened the issue at its top, not at the comment,
	// though an inbox notice of the same comment lands on it.
	it("opens a comment found on an issue at the comment, by its link and by Enter", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "i1", title: "Fix the login" }, person(BEA, 2), "k1")
			board.messages.post(
				{ id: "m1", homeType: "issue", home: "i1", body: "the rollout plan is here" },
				person(BEA, 3),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			const box = HtmlLocator.role("combobox", { name: "Search" })
			yield* page.press("k", { meta: true })
			yield* page.type(box, "rollout plan")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page
				.expect(option("the rollout plan is here"))
				.toHaveAttribute("href", "/issue/KIR-1/fix-the-login#message-m1")
			yield* page.submit(box)
			const router = yield* Effect.service(Router.Router)
			assert.strictEqual(router.location().hash, "#message-m1")
			assert.deepStrictEqual(
				yield* Router.currentRoute(AppRoute),
				AppRoute.Issue({ params: { key: "KIR-1", slug: "fix-the-login" } }),
			)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	const ledgers = () =>
		world((board) => {
			board.docs.create({ id: "violet", title: "Violet ledger" }, person(BEA, 2), "k1")
			board.docs.create({ id: "orange", title: "Orange ledger" }, person(BEA, 3), "k2")
		})

	it("opens the newly typed document on Enter before the typing pause", async () => {
		const { layer } = ledgers()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			const field = HtmlLocator.role("combobox", { name: "Search" })
			yield* page.press("k", { meta: true })
			yield* page.type(field, "Violet")
			yield* TestClock.adjust("200 millis")
			yield* page.expect(option("Violet ledger")).toExist()
			yield* page.type(field, "Orange")
			yield* page.submit(field)
			assert.deepStrictEqual(
				yield* Router.currentRoute(AppRoute),
				AppRoute.Doc({ params: { id: "orange" } }),
			)
		}).pipe(Effect.scoped, Effect.provide([layer, TestClock.layer()]), Effect.runPromise)
	})

	it("removes old matches as the words change and stays open when none match", async () => {
		const { layer } = ledgers()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			const field = HtmlLocator.role("combobox", { name: "Search" })
			yield* page.press("k", { meta: true })
			yield* page.type(field, "Violet")
			yield* TestClock.adjust("200 millis")
			yield* page.expect(option("Violet ledger")).toExist()
			yield* page.type(field, "Teal")
			yield* page.expect(option("Violet ledger")).toBeAbsent()
			yield* page.keydown(field, "Enter", { meta: true })
			yield* page.expect(Locator.text("Nothing matches.")).toExist()
			yield* page.type(field, "Orange")
			yield* TestClock.adjust("200 millis")
			yield* page.expect(option("Orange ledger")).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, TestClock.layer()]), Effect.runPromise)
	})

	for (const next of ["wait", "type"] as const) {
		it(`honors Enter only while the same lookup is submitted (${next})`, async () => {
			const { board, layer } = ledgers()
			const held = Deferred.makeUnsafe<void>()
			const slow = Everything.toLayer(
				Effect.succeed(({ text, take }) =>
					Effect.as(
						text === "Orange" ? Deferred.await(held) : Effect.void,
						board.search(text, take, BEA),
					),
				),
			)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(ThePalette, {})
				const field = HtmlLocator.role("combobox", { name: "Search" })
				const here = yield* Router.currentRoute(AppRoute)
				yield* page.press("k", { meta: true })
				yield* page.type(field, "Orange")
				yield* TestClock.adjust("200 millis")
				yield* page.submit(field)
				yield* page.expect(field).toExist()
				if (next === "type") {
					yield* page.type(field, "Violet")
				}
				yield* Deferred.succeed(held, undefined)
				yield* TestClock.adjust("200 millis")
				yield* TestHost.settle
				assert.deepStrictEqual(
					yield* Router.currentRoute(AppRoute),
					next === "wait" ? AppRoute.Doc({ params: { id: "orange" } }) : here,
				)
				if (next === "type") {
					yield* page.expect(option("Violet ledger")).toExist()
				}
			}).pipe(Effect.scoped, Effect.provide([layer, slow, TestClock.layer()]), Effect.runPromise)
		})
	}

	// A key names one issue: Enter opens it, never another whose words hold its number, and never a
	// hit left from what was typed before the search caught up.
	it("opens the issue a key names on Enter, not a later one whose title holds the number", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "i1", title: "Fix the login" }, person(BEA, 2), "k1")
			board.issues.file({ id: "i2", title: "Ship the export" }, person(BEA, 3), "k2")
			board.issues.file(
				{ id: "i3", title: "Retry the 2 failed jobs from 1 run" },
				person(BEA, 4),
				"k3",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			const box = HtmlLocator.role("combobox", { name: "Search" })
			yield* page.press("k", { meta: true })
			yield* page.type(box, "KIR-2")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page.submit(box)
			const first = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual(
				first,
				AppRoute.Issue({ params: { key: "KIR-2", slug: "ship-the-export" } }),
			)
			// typed and sent before the search reads it: the hits still are for KIR-2's words
			yield* page.press("k", { meta: true })
			yield* page.type(box, "KIR-2")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page.type(box, "KIR-1")
			yield* page.submit(box)
			const second = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual(second, AppRoute.IssueByKey({ params: { key: "KIR-1" } }))
			// Cmd+Enter and Ctrl+Enter in the field open it too: the dialog's own keys are heard there
			for (const [held, key, slug] of [
				[{ meta: true }, "KIR-2", "ship-the-export"],
				[{ ctrl: true }, "KIR-1", "fix-the-login"],
			] as const) {
				yield* page.press("k", { meta: true })
				yield* page.type(box, key)
				yield* TestClock.adjust("200 millis")
				yield* TestHost.settle
				yield* page.keydown(box, "Enter", held)
				const opened = yield* Router.currentRoute(AppRoute)
				assert.deepStrictEqual(opened, AppRoute.Issue({ params: { key, slug } }))
			}
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// SEEN: with a table's row found and lit for "79630", Enter went to an issue that never was
	it("opens the row it lights for a number no issue has, and an issue by its number all the same", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "i1", title: "Fix the login" }, person(BEA, 2), "k1")
			board.tables.create({ id: "t1", title: "Orders" }, person(BEA, 2), "k2")
			board.tables.addField(
				"t1",
				{ id: "f_name", name: "Name", kind: "text" },
				person(BEA, 3),
				"k3",
			)
			board.tables.addRow(
				{ id: "r1", table: "t1", cells: { f_name: "Order 79631" } },
				person(BEA, 4),
				"k4",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			const box = HtmlLocator.role("combobox", { name: "Search" })
			const opened = (words: string) =>
				Effect.gen(function* () {
					yield* page.press("k", { meta: true })
					yield* page.type(box, words)
					yield* TestClock.adjust("200 millis")
					yield* TestHost.settle
					yield* page.submit(box)
					return yield* Router.currentRoute(AppRoute)
				})
			assert.deepStrictEqual(yield* opened("79631"), AppRoute.Row({ params: { id: "r1" } }))
			// both hold a 1: the issue it numbers comes first
			assert.deepStrictEqual(
				yield* opened("1"),
				AppRoute.Issue({ params: { key: "KIR-1", slug: "fix-the-login" } }),
			)
			// a key says it means an issue
			assert.deepStrictEqual(
				yield* opened("KIR-79631"),
				AppRoute.IssueByKey({ params: { key: "KIR-79631" } }),
			)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// The field keeps the focus; the arrows move one active row, which the field names and Enter opens.
	it("Down, Down and Enter open the third result; the active row is the one selected", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "i1", title: "Fix the login" }, person(BEA, 2), "k1")
			board.issues.file({ id: "i2", title: "Retry the login" }, person(BEA, 3), "k2")
			board.issues.file({ id: "i3", title: "Time the login" }, person(BEA, 4), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			const box = HtmlLocator.role("combobox", { name: "Search" })
			yield* page.press("k", { meta: true })
			yield* page.type(box, "login")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			// newest first: the third is the first filed
			const titles = page.root.all(HtmlLocator.role("option")).map((node) => Locator.textOf(node))
			assert.deepStrictEqual(
				titles.map((each) => each.replace(/KIR-\d+/u, "").trim()),
				["Time the login", "Retry the login", "Fix the login"],
			)
			yield* page.expect(option("Time the login")).toHaveAttribute("aria-selected", "true")
			yield* page.keydown(box, "ArrowDown")
			yield* page.keydown(box, "ArrowDown")
			yield* page.expect(option("Time the login")).toHaveAttribute("aria-selected", "false")
			yield* page.expect(option("Fix the login")).toHaveAttribute("aria-selected", "true")
			// the field names the active row for a screen reader
			const active = page.root.get(option("Fix the login")).attrs?.["id"]
			yield* page.expect(box).toHaveAttribute("aria-activedescendant", String(active))
			// Home and End go to the ends; Up from the first goes round to the last
			yield* page.keydown(box, "Home")
			yield* page.expect(option("Time the login")).toHaveAttribute("aria-selected", "true")
			yield* page.keydown(box, "ArrowUp")
			yield* page.expect(option("Fix the login")).toHaveAttribute("aria-selected", "true")
			yield* page.keydown(box, "End")
			yield* page.expect(option("Fix the login")).toHaveAttribute("aria-selected", "true")
			yield* page.submit(box)
			const opened = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual(
				opened,
				AppRoute.Issue({ params: { key: "KIR-1", slug: "fix-the-login" } }),
			)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// SEEN on live: "bash doc" put a message on an issue above the doc titled "Check: bash doc"
	it("puts a doc whose title holds every word above the messages, archived or not", async () => {
		for (const archived of [false, true]) {
			const { layer } = world((board) => {
				const bea = person(BEA, 2)
				board.issues.file({ id: "i1", title: "Main is red" }, bea, "i1")
				board.messages.post(
					{ id: "m1", homeType: "issue", home: "i1", body: "see the bash doc for this" },
					bea,
					"m1",
				)
				board.docs.create({ id: "d", title: "Check: bash doc" }, person(BEA, 1), "d")
				if (archived) {
					board.docs.edit("d", "archived", false, true, person(BEA, 4), "a1")
				}
			})
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(ThePalette, {})
				yield* page.press("k", { meta: true })
				yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), "bash doc")
				yield* TestClock.adjust("200 millis")
				yield* TestHost.settle
				const shown = page.root.all(HtmlLocator.role("option")).map((node) => Locator.textOf(node))
				const doc = shown.findIndex((each) => each.startsWith("Check: bash doc"))
				const said = shown.findIndex((each) => each.includes("see the bash doc"))
				assert.isAtLeast(doc, 0)
				assert.isBelow(doc, said, shown.join(" | "))
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
		}
	})

	// One order for every kind: a title that is the words first, then one that starts with them,
	// then what holds them elsewhere; archived things last, and said to be.
	it("puts a doc titled exactly as asked above issues that only hold the word, and archived ones last", async () => {
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			for (const n of [1, 2, 3, 4, 5]) {
				board.issues.file(
					{ id: `i${n}`, title: `Plan the roadmap, part ${n}` },
					person(BEA, 2 + n),
					`k${n}`,
				)
			}
			board.issues.file({ id: "gone", title: "Roadmap review" }, person(BEA, 9), "k7")
			board.issues.edit("gone", "archived", false, true, person(BEA, 10), "a7")
			board.docs.create({ id: "d", title: "Roadmap" }, person(BEA, 1), "d1")
			board.channels.create({ id: "c1", title: "general" }, bea, "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "the roadmap is out" },
				bea,
				"m1",
			)
			board.messages.post(
				{ id: "m2", homeType: "issue", home: "i2", body: "roadmap looks right" },
				bea,
				"m2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), "roadmap")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			const shown = page.root.all(HtmlLocator.role("option")).map((node) => Locator.textOf(node))
			// the doc whose title is the word, before every issue that only holds it
			assert.match(shown[0] ?? "", /^Roadmap/u)
			// an archived issue is found, below the live ones, and says it is archived
			const archived = shown.findIndex((each) => each.includes("Roadmap review"))
			const lastLive = shown.findLastIndex((each) => each.includes("Plan the roadmap"))
			assert.isAbove(archived, lastLive)
			assert.match(shown[archived] ?? "", /Archived$/u)
			// every message says where it was said
			assert.isTrue(shown.some((each) => /the roadmap is out\s*in # general/u.test(each)))
			assert.isTrue(shown.some((each) => /roadmap looks right\s*on KIR-2/u.test(each)))
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// archived things stay findable and say so: a message said in an archived channel is found, below
	// what stands, and is marked Archived as an archived issue or doc is
	it("finds a message said in an archived channel, below the rest, and says it is archived", async () => {
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			board.channels.create({ id: "c1", title: "launch" }, bea, "c1")
			board.channels.create({ id: "c2", title: "general" }, bea, "c2")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "roadmap is final" },
				bea,
				"m1",
			)
			board.messages.post(
				{ id: "m2", homeType: "channel", home: "c2", body: "roadmap is open" },
				bea,
				"m2",
			)
			board.channels.edit("c1", "archived", false, true, person(BEA, 5), "a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), "roadmap")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			const shown = page.root.all(HtmlLocator.role("option")).map((node) => Locator.textOf(node))
			const final = shown.findIndex((each) => each.includes("roadmap is final"))
			const open = shown.findIndex((each) => each.includes("roadmap is open"))
			assert.isAbove(final, open)
			assert.match(shown[final] ?? "", /Archived$/u)
			assert.notMatch(shown[open] ?? "", /Archived$/u)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// KIR: a tester searched "Check: board issue": a message and another issue came first and the
	// archived issue titled exactly that came second. An archived title that is the words is found
	// ahead of what only holds them; and an archived table is found by its name
	it("finds an archived issue and an archived table by an exact title, ahead of what only holds it", async () => {
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			board.issues.file({ id: "gone", title: "Check board issue" }, bea, "i1")
			board.issues.edit("gone", "archived", false, true, person(BEA, 3), "a1")
			board.issues.file(
				{ id: "mentions", title: "Main is red", description: "Check board issue first" },
				bea,
				"i2",
			)
			board.channels.create({ id: "c1", title: "general" }, bea, "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "please check board issue" },
				bea,
				"m1",
			)
			board.tables.create({ id: "t1", title: "Crew roster" }, bea, "t1")
			board.tables.edit("t1", "archived", false, true, person(BEA, 4), "a2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			const field = HtmlLocator.role("combobox", { name: "Search" })
			yield* page.type(field, "check board issue")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			const shown = page.root.all(HtmlLocator.role("option")).map((node) => Locator.textOf(node))
			assert.match(shown[0] ?? "", /^Check board issue/u)
			assert.match(shown[0] ?? "", /Archived$/u)
			yield* page.type(field, "crew roster")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			const tables = page.root.all(HtmlLocator.role("option")).map((node) => Locator.textOf(node))
			assert.isTrue(tables.some((each) => /^Crew roster.*Archived$/u.test(each)))
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("shows a message's mention by the person's name, not their address", async () => {
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			board.people.invite("ada@example.com", bea)
			board.people.join("ada@example.com", "Ada", person("ada@example.com", 2))
			board.channels.create({ id: "c1", title: "general" }, bea, "c1")
			board.messages.post(
				{
					id: "m1",
					homeType: "channel",
					home: "c1",
					body: "@ada@example.com the rollout is green",
				},
				bea,
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), "rollout")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.role("option", { name: /@Ada the rollout is green/ }))
				.toExist()
			yield* page.expect(HtmlLocator.role("option", { name: /ada@example\.com/ })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("on an issue's page, offers its commands first, and a step's choices change it", async () => {
		const { layer, board } = world((made) => {
			made.issues.file({ id: "i1", title: "Login fails" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(onIssue(1), {})
			yield* page.press("k", { meta: true })
			const commands = HtmlLocator.role("group", { name: "Commands for KIR-1" })
			yield* page
				.expect(Locator.inside(commands, HtmlLocator.role("option", { name: /Change status…/ })))
				.toExist()
			// picked by a click: the status step, then a status
			yield* page.click(HtmlLocator.role("option", { name: /Change status…/ }))
			yield* page.expect(HtmlLocator.role("combobox", { name: "Change status…" })).toExist()
			yield* page.click(HtmlLocator.role("option", { name: "In Progress" }))
			yield* page.expect(HtmlLocator.role("combobox")).toBeAbsent()
			// picked by words and Enter: the priority step, then High
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), "priority")
			yield* page.submit(HtmlLocator.role("combobox", { name: "Search" }))
			yield* page.type(HtmlLocator.role("combobox", { name: "Set priority…" }), "high")
			yield* page.submit(HtmlLocator.role("combobox", { name: "Set priority…" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
		const issue = board.issues.byNumber(1)
		assert.deepStrictEqual([issue?.status, issue?.priority], ["in_progress", "high"])
	})

	// Never a bare field: with nothing typed it says what it finds, in the words the board searches
	it("opened with nothing typed, says what it can find; typing replaces that with what it found", async () => {
		const { layer } = world((made) => {
			made.issues.file({ id: "i1", title: "Login fails" }, person(BEA, 2), "k1")
		})
		const hint = Locator.text(
			"Type words from a title, a doc or a message, or an issue's key like KIR-12.",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page.expect(hint).toExist()
			yield* page.type(HtmlLocator.role("combobox", { name: "Search" }), "login")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page.expect(hint).toBeAbsent()
			yield* page.expect(HtmlLocator.role("option", { name: /Login fails/ })).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// SEEN by a tester against the reference: ⌘K only searched. It also goes places: with nothing
	// typed the commands come first, and words that name one put it above what the search found,
	// in one list the same keys move through.
	it("goes to a section by a command, above what the search found, by Enter or a click", async () => {
		const { layer } = world((made) => {
			made.docs.create({ id: "d", title: "Inbox zero plan" }, person(BEA, 2), "k1")
		})
		const box = HtmlLocator.role("combobox", { name: "Search" })
		const seen = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			const router = yield* Effect.service(Router.Router)
			const titles = () =>
				page.root.all(HtmlLocator.role("option")).map((node) => Locator.textOf(node).trim())
			yield* page.press("k", { meta: true })
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			// nothing typed: the commands, the first lit
			const empty = titles()
			yield* page.expect(option("New issue")).toHaveAttribute("aria-selected", "true")
			// words naming a command: it first, the doc found below it, and Down reaches the doc
			yield* page.type(box, "inbox")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			const typed = titles()
			yield* page.expect(option("Go to Inbox")).toHaveAttribute("aria-selected", "true")
			yield* page.keydown(box, "ArrowDown")
			yield* page.expect(option("Inbox zero plan")).toHaveAttribute("aria-selected", "true")
			yield* page.keydown(box, "ArrowUp")
			yield* page.submit(box)
			yield* TestHost.settle
			const byEnter = router.location().url
			yield* page.expect(box).toBeAbsent()
			// a click does it too
			yield* page.press("k", { meta: true })
			yield* page.type(box, "settings")
			yield* page.click(option("Go to Settings"))
			yield* TestHost.settle
			return { empty, typed, byEnter, byClick: router.location().url }
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
		// New issue shows its key, C, at its end
		assert.match(seen.empty[0] ?? "", /^New issue\s*C/u)
		assert.deepStrictEqual(seen.empty.slice(1), [
			"New doc",
			"New design",
			"New whiteboard",
			"New channel",
			"New coding session",
			"Go to Issues",
			"Go to All issues",
			"Go to Inbox",
			"Go to Docs",
			"Go to Designs",
			"Go to Whiteboards",
			"Go to Chat",
			"Go to Code",
			"Go to Automations",
			"Go to Bots",
			"Go to Usage",
			"Go to Settings",
		])
		assert.deepStrictEqual(seen.typed, ["Go to Inbox", "Inbox zero plan"])
		assert.match(seen.byEnter, /\/inbox$/u)
		assert.match(seen.byClick, /\/settings$/u)
	})

	// SEEN by a tester against the reference: nothing could be started from ⌘K. New doc makes one
	// and opens it, as the Docs sidebar's does; New channel asks its name in the field, then makes
	// it and opens it, as Chat's does.
	it("starts a new doc and a new channel, each opened as it is made", async () => {
		const { layer, board } = world()
		const box = HtmlLocator.role("combobox", { name: "Search" })
		const naming = HtmlLocator.role("searchbox", { name: "New channel's name" })
		const seen = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			const router = yield* Effect.service(Router.Router)
			yield* page.press("k", { meta: true })
			yield* page.type(box, "new doc")
			yield* page.submit(box)
			yield* TestHost.settle
			const doc = router.location().url
			// the name first: Backspace with none typed goes back to the commands
			yield* page.press("k", { meta: true })
			yield* page.type(box, "new channel")
			yield* page.submit(box)
			yield* page.keydown(naming, "Backspace")
			yield* page.expect(option("Go to Inbox")).toExist()
			yield* page.type(box, "new channel")
			yield* page.submit(box)
			// Enter with no name makes nothing
			yield* page.submit(naming)
			yield* page.expect(naming).toExist()
			yield* page.type(naming, "palette-room")
			yield* page.submit(naming)
			yield* page.expect(naming).toBeAbsent()
			return { doc, channel: router.location().url }
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
		const made = board.channels.list(BEA).find((each) => each.title === "palette-room")
		assert.isDefined(made)
		assert.match(seen.channel, new RegExp(`/chat/${made?.id}$`, "u"))
		const docId = /\/doc\/([^/?#]+)$/u.exec(seen.doc)?.[1]
		assert.strictEqual(board.docs.get(docId ?? "")?.title, "Untitled")
	})

	it("starts a new design and a new whiteboard, each opened as it is made", async () => {
		const { layer, board } = world()
		const box = HtmlLocator.role("combobox", { name: "Search" })
		const seen = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			const router = yield* Effect.service(Router.Router)
			yield* page.press("k", { meta: true })
			yield* page.type(box, "new design")
			yield* page.submit(box)
			yield* TestHost.settle
			const design = router.location().url
			yield* page.press("k", { meta: true })
			yield* page.type(box, "new whiteboard")
			yield* page.submit(box)
			yield* TestHost.settle
			return { design, whiteboard: router.location().url }
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
		const designId = /\/design\/([^/?#]+)$/u.exec(seen.design)?.[1]
		const whiteboardId = /\/whiteboard\/([^/?#]+)$/u.exec(seen.whiteboard)?.[1]
		assert.strictEqual(board.docs.get(designId ?? "")?.kind, "design")
		assert.strictEqual(board.docs.get(whiteboardId ?? "")?.kind, "whiteboard")
	})

	// SEEN by a tester against the reference: New issue was not in ⌘K. It opens the very New issue
	// C opens, and what is written there is filed.
	it("starts a new issue in the dialog C opens", async () => {
		const { layer, board } = world()
		const box = HtmlLocator.role("combobox", { name: "Search" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BesideNewIssue, {})
			yield* page.press("k", { meta: true })
			yield* page.type(box, "new issue")
			yield* page.submit(box)
			yield* page.expect(box).toBeAbsent()
			yield* page.type(HtmlLocator.label("Issue title"), "Palette filed")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
		assert.strictEqual(board.issues.byNumber(1)?.title, "Palette filed")
	})

	it("elsewhere, offers no issue's commands", async () => {
		const { layer } = world((made) => {
			made.issues.file({ id: "i1", title: "Login fails" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(onIssue(null), {})
			yield* page.press("k", { meta: true })
			yield* page.expect(HtmlLocator.role("option", { name: /Change status…/ })).toBeAbsent()
			yield* page.expect(Locator.text("No issues yet.")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("on an issue's page, puts a label on and takes it off, and archives it", async () => {
		const { layer, board } = world((made) => {
			made.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 1), "l1")
			made.issues.file({ id: "i1", title: "Login fails" }, person(BEA, 2), "k1")
		})
		const bug = HtmlLocator.role("option", { name: "Bug" })
		const labels = Effect.sync(() => board.issues.byNumber(1)?.labels)
		const seen = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(onIssue(1), {})
			yield* page.press("k", { meta: true })
			yield* page.click(HtmlLocator.role("option", { name: /^Add label…/ }))
			yield* page.expect(bug).toHaveAttribute("aria-checked", "false")
			yield* page.click(bug)
			const on = yield* labels
			// still open on the labels, the one picked now pressed: picking it again takes it off
			yield* page.expect(bug).toHaveAttribute("aria-checked", "true")
			yield* page.click(bug)
			const off = yield* labels
			// Backspace with nothing typed goes back to the commands
			yield* page.keydown(HtmlLocator.role("combobox", { name: "Add label…" }), "Backspace")
			yield* page.click(HtmlLocator.role("option", { name: /^Archive issue/ }))
			return { on, off }
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
		assert.deepStrictEqual(
			[seen.on, seen.off, board.issues.byNumber(1)?.archived],
			[["l_bug"], [], true],
		)
	})
})

it("ranks session names before original prompts and shows each session once", async () => {
	const { layer } = world((board) => {
		board.code.host(
			{ id: "s1", title: "Waterfall", prompt: "Review waterfall" },
			person(BEA, 3),
			"c1",
		)
		board.code.host(
			{ id: "s2", title: "Review login", prompt: "Review login\nFocus on waterfall" },
			person(BEA, 4),
			"c2",
		)
	})
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(ThePalette, {})
		yield* page.press("k", { meta: true })
		const field = HtmlLocator.role("combobox", { name: "Search" })
		yield* page.type(field, "waterfall")
		yield* TestClock.adjust("200 millis")
		yield* TestHost.settle
		const options = page.root.all(HtmlLocator.role("option")).map((node) => Locator.textOf(node))
		assert.strictEqual(options.length, 2)
		assert.match(options[0] ?? "", /^Waterfall/u)
		assert.match(options[1] ?? "", /Review login.*Original prompt.*Focus on waterfall/su)
		yield* page
			.expect(HtmlLocator.role("option", { name: /Review login/u }))
			.toHaveAttribute("href", "/code/s2")
		yield* page.type(field, "unrelated")
		yield* TestClock.adjust("200 millis")
		yield* TestHost.settle
		yield* page.expect(HtmlLocator.role("option", { name: /Review login/u })).toBeAbsent()
	}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
})

it("keeps session titles searchable on prompt failure and drops late prompt hits", async () => {
	const { layer } = world((board) => {
		board.code.host({ id: "s1", title: "Waterfall", prompt: "Review login" }, person(BEA, 3), "c1")
	})
	const held = Deferred.makeUnsafe<void>()
	const slow = CodePromptSearch.toLayer(
		Effect.succeed(({ text }) =>
			text === "waterfall"
				? Effect.fail(new Refused({ tag: "Unavailable", message: "Offline" }))
				: Effect.as(Deferred.await(held), {
						text,
						hits: [{ id: "s2", title: "Delayed", excerpt: "outdated" }],
					}),
		),
	)
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(ThePalette, {})
		yield* page.press("k", { meta: true })
		const field = HtmlLocator.role("combobox", { name: "Search" })
		yield* page.type(field, "outdated")
		yield* TestClock.adjust("200 millis")
		yield* TestHost.settle
		yield* page.type(field, "waterfall")
		yield* TestClock.adjust("200 millis")
		yield* TestHost.settle
		yield* Deferred.succeed(held, undefined)
		yield* TestHost.settle
		yield* page
			.expect(HtmlLocator.role("option", { name: /Waterfall/u }))
			.toHaveAttribute("href", "/code/s1")
		yield* page.expect(HtmlLocator.role("option", { name: /Delayed/u })).toBeAbsent()
	}).pipe(Effect.scoped, Effect.provide([layer, slow, TestClock.layer()]), Effect.runPromise)
})
