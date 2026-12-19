import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { DocPage } from "../src/DocPage.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { AttachEditor } from "../src/ui/uicontext/components/EditorMount.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// What `@` offers in a doc's text: people, issues and docs, by name.

/** The doc's page as the shell draws it: under the words, the clock and the toasts. */
const TheDoc = Html.component({
	name: "TheDoc",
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
								DocPage(h, { key: "page", props: { id: "doc_a", site: "https://kira.test" } }),
						}),
				}),
		}),
})

/** A channel's thread as the shell draws it, beside what listens for the pulse. */
const TheChannel = Html.component({
	name: "TheChannel",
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

/** The issues `@` offers are asked for a moment after the typing stops. */
const asked = Effect.gen(function* () {
	yield* TestHost.settle
	yield* TestClock.adjust("1 second")
	yield* TestHost.settle
})

/** "@" typed in the doc's text, then `query`. */
const typedAt = (query: string) => ({
	_tag: "Triggered" as const,
	trigger: { kind: "mention" as const, block: "b1", from: 0, query },
})

/** A member who joined when invited. */
const joined = (board: Board, email: string, name: string, at: number) => {
	board.people.invite(email, person(BEA, at))
	board.people.join(email, name, person(email, at + 1))
}

describe("the @ menu in a doc", () => {
	// SEEN: every person in the menu had their full address under their name
	it("offers people by name, and an address only to tell two of one name apart", async () => {
		const { layer } = world((board) => {
			joined(board, "cy@example.com", "Cy", 2)
			joined(board, "dee@example.com", "Dee", 4)
			joined(board, "dee@elsewhere.example", "Dee", 6)
			board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 8), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("Words.")).toExist()
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* page.mounted(AttachEditor, typedAt(""))
			yield* page.expect(Locator.text("Cy")).toExist()
			yield* page.expect(Locator.text("cy@example.com")).toBeAbsent()
			yield* page.expect(Locator.text(BEA)).toBeAbsent()
			// two called Dee: each is told apart by their address
			yield* page.expect(Locator.text("dee@example.com")).toExist()
			yield* page.expect(Locator.text("dee@elsewhere.example")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("a project in the @ menu", () => {
	it("is offered by its name, and an archived one is not", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Liftoff" }, person(BEA, 2), "p1")
			board.projects.create({ id: "p2", title: "Liftoff of old" }, person(BEA, 3), "p2")
			board.projects.edit("p2", "archived", false, true, person(BEA, 4), "p2a")
			board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 8), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("Words.")).toExist()
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* page.mounted(AttachEditor, typedAt("lift"))
			yield* asked
			yield* page.expect(HtmlLocator.role("option", { name: /Liftoff/u })).toHaveCount(1)
			yield* page.expect(Locator.text("Liftoff of old")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})

describe("an archived issue in the @ menu", () => {
	// SEEN: "@KIR-236" of an archived issue said "No results", and nothing said why
	it("is offered by its key and its words, marked archived", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "i1", title: "Old export bug" }, person(BEA, 2), "k0")
			board.issues.file({ id: "i2", title: "New export bug" }, person(BEA, 3), "k1")
			board.issues.edit("i1", "archived", false, true, person(BEA, 4), "k2")
			board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 5), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("Words.")).toExist()
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* page.mounted(AttachEditor, typedAt("KIR-1"))
			// asked for, not yet answered: the menu says so, not "No results"
			yield* page.expect(Locator.text("Searching…")).toExist()
			yield* page.expect(Locator.text("No results")).toBeAbsent()
			yield* asked
			yield* page.expect(Locator.text("KIR-1 Old export bug")).toExist()
			yield* page.expect(Locator.text("Archived issue")).toExist()
			// by its words, beside one that is not archived
			yield* page.mounted(AttachEditor, typedAt("export"))
			yield* asked
			yield* page.expect(Locator.text("KIR-2 New export bug")).toExist()
			yield* page.expect(Locator.text("KIR-1 Old export bug")).toExist()
			yield* page.expect(Locator.text("Archived issue")).toHaveCount(1)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})

describe("the @ menu in a message", () => {
	// SEEN: one person's app, connected four times, was offered four times: "… 2", "… 3", "… 4"
	it("offers a person's app once, however many times they connected it", async () => {
		const { layer } = world((board) => {
			board.bots.connect(`agent_${"a".repeat(32)}`, "Claude Code", person(BEA, 2))
			board.bots.connect(`agent_${"b".repeat(32)}`, "Claude Code", person(BEA, 3))
			board.bots.connect(`agent_${"c".repeat(32)}`, "Claude Code", person(BEA, 4))
			board.bots.connect(`agent_${"d".repeat(32)}`, "Codex", person(BEA, 5))
			board.channels.create({ id: "c1", title: "general" }, person(BEA, 6), "c1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			const box = HtmlLocator.role("combobox", { name: "Message the channel" })
			yield* page.type(box, "@")
			// the reader's own apps are named by the app alone (KIR-861)
			yield* page.expect(Locator.text("Codex")).toExist()
			yield* page.expect(Locator.text("Claude Code")).toHaveCount(1)
			yield* page.expect(Locator.text("Claude Code 2")).toBeAbsent()
			yield* page.expect(Locator.text("Claude Code 3")).toBeAbsent()
			yield* page.expect(Locator.text("Claude Code · Bea's")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
	it("offers issues, docs and projects too, and with #; an issue goes in as its key", async () => {
		const { layer } = world((board) => {
			board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
			board.issues.file({ id: "i1", title: "Launch checklist" }, person(BEA, 3), "k1")
			board.docs.create({ id: "doc_a", title: "Launch plan", text: "" }, person(BEA, 4), "k2")
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 5), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			const box = HtmlLocator.role("combobox", { name: "Message the channel" })
			yield* page.type(box, "See @laun")
			yield* asked
			yield* page.expect(HtmlLocator.role("option")).toHaveCount(3)
			yield* page.click(HtmlLocator.role("option", { name: "KIR-1 Launch checklist" }))
			yield* page.expect(box).toHaveValue("See KIR-1 ")
			yield* page.type(box, "See #plan")
			yield* asked
			yield* page.focus(box)
			yield* page.press("Enter")
			yield* page.expect(box).toHaveValue("See [Launch plan](/doc/doc_a) ")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})
