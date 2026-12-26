import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { keysFor, theirKeys, whyNotKey } from "../src/KeysList.ts"
import { PreferencesOf } from "../src/Kira.ts"
import { KeysSheet } from "../src/KeysSheet.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { originalKey, ownPresses, writtenKey } from "../src/ui/uicontext/components/OwnKeys.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({}),
	message: StageMessage,
	props: Schema.Struct({ layout: Schema.Literals(["list", "board"]) }),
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
									h.a.attrs({ href: "/issues" }).children("Issues"),
									KeysSheet(h, { key: "keys", props: { page: "issues" } }),
									IssuesPage(h, {
										key: "page",
										props: { project: null, list: "all", layout: h.props.layout },
									}),
								),
						}),
				}),
		}),
})

const seeded = (keys: Readonly<Record<string, string>> = {}) =>
	world((board) => {
		board.issues.file(
			{ id: "issue_a", title: "Fix the login", status: "todo" },
			person(BEA, 2),
			"k1",
		)
		board.issues.file(
			{ id: "issue_b", title: "Mend the logout", status: "todo" },
			person(BEA, 3),
			"k2",
		)
		board.preferences.set({ keys }, person(BEA, 4))
	})

const link = HtmlLocator.role("link", { name: "Issues" })
const cellWith = (words: string) =>
	Locator.make(`the list's cell that starts "${words}"`, (root) =>
		Locator.elements(root).filter(
			(node) => node.attrs?.["role"] === "gridcell" && Locator.textOf(node).startsWith(words),
		),
	)
const newIssue = HtmlLocator.role("dialog", { name: "New issue" })
const sheet = HtmlLocator.role("dialog", { name: "Keyboard shortcuts" })
const picker = HtmlLocator.placeholder("Set status…")
const changes = (does: string, spoken: string) =>
	HtmlLocator.role("button", { name: `Change the key for: ${does} (${spoken})` })

describe("a key a person changed", () => {
	it("takes the saved shortcut from the moment issues appear, even when preferences arrive last", async () => {
		const { layer } = seeded()
		const held = Deferred.makeUnsafe<void>()
		const late = PreferencesOf.toLayer(
			Effect.succeed(() => Effect.as(Deferred.await(held), { keys: { "app.new-issue": "y" } })),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { layout: "list" })
			yield* page.expect(Locator.text("Fix the login")).toBeAbsent()
			yield* page.press("c")
			yield* page.expectIgnored()
			yield* Deferred.succeed(held, undefined)
			yield* TestHost.settle
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.expect(newIssue).toBeAbsent()
			yield* page.press("y")
			yield* page.expect(newIssue).toExist()
		}).pipe(Effect.scoped, Effect.provide(late.pipe(Layer.provideMerge(layer))), Effect.runPromise)
	})

	it("runs its action, and the old key does nothing", async () => {
		const { layer } = seeded({ "app.new-issue": "y" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { layout: "list" })
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.press("c")
			yield* page.expectIgnored()
			yield* page.expect(newIssue).toBeAbsent()
			yield* page.press("y")
			yield* page.expect(newIssue).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("works outside a list and inside it, for a move and for a field", async () => {
		// j is given to the status: it opens the status and no longer moves
		const { layer } = seeded({ "move.next": "n", "issue.status": "j" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { layout: "list" })
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.focus(link)
			yield* page.press("n")
			yield* page.expect(cellWith("Mend the logout")).toBeFocused()
			yield* page.press("n")
			yield* page.expect(cellWith("Fix the login")).toBeFocused()
			yield* page.press("s")
			yield* page.expectIgnored()
			yield* page.expect(picker).toBeAbsent()
			yield* page.press("j")
			yield* page.expect(picker).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is changed in the sheet, which names what has a key already and keeps nothing then", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { layout: "list" })
			yield* page.press("?")
			yield* page.click(changes("New issue; inside a project, in that project", "C"))
			yield* page.press("g", { ctrl: true })
			yield* page.expect(Locator.text("Press it without Ctrl or Command.")).toExist()
			yield* page.press("f")
			yield* page.expect(Locator.text("F is taken: “Filter the rows”, in a table.")).toExist()
			assert.deepStrictEqual(board.preferences.of(BEA), { keys: {} })
			yield* page.press("y")
			yield* TestHost.settle
			assert.deepStrictEqual(board.preferences.of(BEA), { keys: { "app.new-issue": "y" } })
			// shown at once, with a way back
			yield* page.expect(changes("New issue; inside a project, in that project", "Y")).toExist()
			yield* page.click(
				HtmlLocator.role("button", {
					name: "Reset the key for: New issue; inside a project, in that project",
				}),
			)
			yield* TestHost.settle
			assert.deepStrictEqual(board.preferences.of(BEA), { keys: {} })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("waits for a key until Escape, which leaves the sheet open", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { layout: "list" })
			yield* page.press("?")
			yield* page.click(changes("Filter the list", "F"))
			yield* page.press("Escape")
			yield* page.expect(Locator.text("Press a key…")).toBeAbsent()
			yield* page.expect(sheet).toExist()
			assert.deepStrictEqual(board.preferences.of(BEA), { keys: {} })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("works in the inbox", async () => {
		const InInbox = Html.component({
			name: "InInbox",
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
		const { layer } = world((board) => {
			board.issues.file(
				{ id: "issue_a", title: "Fix the login", status: "todo", assignee: BEA },
				person("ada@example.com", 2),
				"k1",
			)
			board.preferences.set({ keys: { "inbox.done": "d" } }, person(BEA, 4))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(InInbox, {})
			yield* page.expect(Locator.text("Fix the login")).toExist()
			// the first move brings the reader in, to the notice
			yield* page.press("j")
			yield* page.press("e")
			yield* page.expectIgnored()
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.press("d")
			yield* page.expect(Locator.text("Fix the login")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("which keys a shortcut can have", () => {
	it("is one nothing else answers where the shortcut works", () => {
		// a page's own key is up against its page and what works anywhere
		assert.include(whyNotKey(undefined, "issue.status", "c") ?? "", "New issue")
		assert.include(whyNotKey(undefined, "move.next", "n") ?? "", "New session")
		// a key that works anywhere is up against every page's
		assert.include(whyNotKey(undefined, "app.new-issue", "u") ?? "", "needs you")
		// a key moved away from is free, and the one moved to is taken
		const moved = { "issue.status": "q" }
		assert.isNull(whyNotKey(moved, "issue.priority", "s"))
		assert.include(whyNotKey(moved, "issue.priority", "q") ?? "", "status")
		// one of the other pages' alone is no trouble
		assert.isNull(whyNotKey(undefined, "code.new", "s"))
	})

	it("is held as the first was, and is not the browser's", () => {
		assert.include(whyNotKey(undefined, "app.search", "g") ?? "", "Hold")
		assert.include(whyNotKey(undefined, "issue.status", "mod+g") ?? "", "without")
		assert.include(whyNotKey(undefined, "issue.status", "shift+g") ?? "", "without Shift")
		assert.include(whyNotKey(undefined, "app.search", "mod+t") ?? "", "browser")
		assert.isNull(whyNotKey(undefined, "app.search", "mod+shift+p"))
		assert.include(whyNotKey(undefined, "app.search", "mod+i") ?? "", "Italic")
		assert.isNotNull(whyNotKey(undefined, "issue.status", null))
	})

	it("takes a letter, a number or a sign, as it is typed", () => {
		const press = { ctrl: false, meta: false, alt: false, shift: false }
		assert.strictEqual(writtenKey({ ...press, key: "j" }), "j")
		assert.strictEqual(writtenKey({ ...press, key: "J", shift: true }), "shift+j")
		assert.strictEqual(writtenKey({ ...press, key: "?", shift: true }), "?")
		assert.strictEqual(writtenKey({ ...press, key: "P", shift: true, meta: true }), "mod+shift+p")
		for (const key of ["Shift", "Enter", "ArrowDown", " "]) {
			assert.isNull(writtenKey({ ...press, key }))
		}
		assert.isNull(writtenKey({ ...press, key: "å", alt: true }))
	})
})

describe("a page's keys", () => {
	it("go to the person's own first when a new default of the app's meets it", () => {
		const rows = ownPresses({ mine: "j" }, [
			{ key: "j", shift: false, message: "the app's" },
			{ id: "mine", key: "x", shift: false, message: "theirs" },
		])
		assert.deepStrictEqual(rows, [{ key: "j", message: "theirs" }])
	})

	it("answer with Caps Lock on where the first did", () => {
		const rows = ownPresses({ search: "mod+p" }, [
			{ id: "search", key: "k", mod: true, whileTyping: true, message: "search" },
		])
		assert.deepStrictEqual(
			rows.map(({ key, mod, shift, whileTyping }) => ({ key, mod, shift, whileTyping })),
			["p", "P"].map((key) => ({ key, mod: true, shift: false, whileTyping: true })),
		)
	})

	it("keep the case of a letter that is a view's own", () => {
		const rows = [{ id: "move.next", key: "j" }]
		assert.strictEqual(originalKey({ "move.next": "n" }, rows, "N"), "J")
		assert.isNull(originalKey({ "move.next": "n" }, rows, "j"))
		assert.strictEqual(originalKey(undefined, rows, "Enter"), "Enter")
	})
})

describe("the keys sheet", () => {
	it("shows the person's keys, those held with Shift too", () => {
		const list = theirKeys({ "move.next": "n" }, keysFor("issues")).find(
			({ heading }) => heading === "In an issue list",
		)
		const keysOf = (does: string) => list?.entries.find((entry) => entry.does === does)?.keys
		assert.deepStrictEqual(keysOf("Next issue"), ["n", "↓"])
		assert.deepStrictEqual(keysOf("Extend the selection"), ["shift+n", "shift+k"])
	})
})
