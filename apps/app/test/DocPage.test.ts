import { person } from "@kira/board/Values"
import type { NewView } from "@kira/board/Views"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay, TestFiles } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ReadDetailsOpen } from "../src/doc/DetailsOpen.ts"
import { DocPage } from "../src/DocPage.ts"
import { nothingChosen } from "../src/FilterBar.ts"
import { EditDocBody } from "../src/Kira.ts"
import { NowProvider } from "../src/Now.ts"
import { TablePage } from "../src/TablePage.ts"
import { AttachEditor } from "../src/ui/uicontext/components/EditorMount.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

const CY = "cy@example.com"

// A doc's page on a real board in memory. A doc is a page: its comments are there once it
// has some, or when asked for.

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

const comments = HtmlLocator.role("heading", { name: "Comments" })
const more = HtmlLocator.role("button", { name: "More" })

describe("opening a doc with text", () => {
	it("waits for the editable paragraphs before showing a writer where to type", async () => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "doc_a", title: "Plan", text: "First words.\n" }, person(BEA, 2), "k1")
		})
		const slow = EditDocBody.toLayer(
			Effect.succeed(({ id, since, ops }) =>
				Effect.delay(
					Effect.sync(() => board.docs.editBody(id, since, ops, person(BEA, 60), "read")),
					"1 second",
				),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(HtmlLocator.label("Title")).toHaveValue("Plan")
			yield* page.expect(Locator.text("First words.")).toBeAbsent()
			yield* page.expect(Locator.text("Loading doc text…")).toExist()
			yield* TestClock.adjust("1 second")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("textbox", { name: "Doc text" })).toExist()
			yield* page.expect(Locator.text("First words.")).toExist()
			yield* page.expect(Locator.text("Loading doc text…")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), slow]),
			Effect.runPromise,
		)
	})
})

describe("a doc someone else is writing in", () => {
	it("shows their words when the workspace nudges it, before any pulse", async () => {
		const { board, layer, nudge, seated } = world((made) => {
			made.docs.create({ id: "doc_a", title: "Plan", text: "First words.\n" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("First words.")).toExist()
			// the page sits on the doc, so the workspace knows to nudge it
			assert.include(seated, "doc_a")
			const before = board.docs.get("doc_a")
			board.docs.save("doc_a", before?.body ?? "", "Words by Cy.\n", person(CY, 60_000), "k2")
			// a nudge for another doc reads nothing here
			yield* nudge("doc_b")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Words by Cy.")).toBeAbsent()
			// no pulse and no time passing: the nudge alone brings them
			yield* nudge("doc_a")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Words by Cy.")).toExist()
			yield* page.expect(Locator.text("First words.")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})

// KIR-1053: a key typed bare in a doc links to its issue, and the doc's text is not rewritten by it
describe("an issue's key typed bare in a doc", () => {
	it("is drawn as a link to the issue, and the doc's text stays as typed", async () => {
		const { board, layer } = world((made) => {
			made.docs.create(
				{ id: "doc_a", title: "Plan", text: "Blocked by KIR-1 for now.\n" },
				person(BEA, 2),
				"k1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: "KIR-1" }))
				.toHaveAttribute("href", "/issue/KIR-1")
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.strictEqual(board.docs.get("doc_a")?.text, "Blocked by KIR-1 for now.\n")
	})
})

describe("a doc's page layout", () => {
	it("is set from More, which the menu then shows as set", async () => {
		const { layer, board } = world((made) => {
			made.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
		})
		const toggle = (name: string) => HtmlLocator.role("menuitemcheckbox", { name })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("Words.")).toExist()
			yield* page.click(more)
			yield* page.click(toggle("Full width"))
			assert.deepStrictEqual(board.docs.get("doc_a")?.layout, { wide: true, small: false })
			// a check box leaves the menu open for the next
			yield* page.click(toggle("Small text"))
			assert.deepStrictEqual(board.docs.get("doc_a")?.layout, { wide: true, small: true })
			// turned off again, the page is as it was
			yield* page.click(toggle("Full width"))
			yield* page.click(toggle("Small text"))
			assert.deepStrictEqual(board.docs.get("doc_a")?.layout, { wide: false, small: false })
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("a doc reverted while it is open", () => {
	it("shows the revert at the nudge, though its text is one the page had: typing then edits what is there", async () => {
		const { board, layer, nudge } = world((made) => {
			made.docs.create({ id: "doc_a", title: "Plan", text: "First words.\n" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("First words.")).toExist()
			// someone else's edit arrives live
			const before = board.docs.get("doc_a")
			board.docs.save(
				"doc_a",
				before?.body ?? "",
				"First words.\n\nA section by Cy.\n",
				person(CY, 60_000),
				"k2",
			)
			yield* nudge("doc_a")
			yield* TestHost.settle
			yield* page.expect(Locator.text("A section by Cy.")).toExist()
			// the reader reverts it: the text, and its digest, are the ones the page opened with
			const [line] = board.docs.edits("doc_a")
			board.undo(line?.seq ?? 0, person(BEA, 120_000), "k3")
			assert.strictEqual(board.docs.get("doc_a")?.body, before?.body)
			yield* nudge("doc_a")
			yield* TestHost.settle
			yield* page.expect(Locator.text("A section by Cy.")).toBeAbsent()
			yield* page.expect(Locator.text("First words.")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})

describe("a doc a bot made", () => {
	it("says who made it as its edit line says who changed it: the person, via the bot", async () => {
		const BOT = `agent_${"c".repeat(32)}`
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Rex", person(BEA, 2))
			made.docs.create(
				{ id: "doc_a", title: "Plan", text: "Words by Rex.\n" },
				{ by: BOT, kind: "agent", for: BEA, door: "mcp", at: 3 },
				"k1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("Words by Rex.")).toExist()
			yield* page.expect(Locator.text("By Bea via Rex")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})

/** What a composer's field is asked to bring into view, read from its mount's arguments. */
const revealOf = (args: unknown): string | undefined =>
	typeof args === "object" && args !== null && "reveal" in args && typeof args.reveal === "string"
		? args.reveal
		: undefined

/** What the editor was told to select, and take the caret for. */
const selectOf = Schema.decodeUnknownSync(Schema.Struct({ select: Schema.NullOr(Schema.Unknown) }))

describe("a doc's page", () => {
	it("shows no comments part until asked, then a place to write one", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Two lines.\n" }, person(BEA, 2), "k1")
		})
		const services = withOutside(layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(HtmlLocator.label("Title")).toHaveValue("Plan")
			yield* page.expect(comments).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Comments" }))
			yield* page.expect(comments).toExist()
			yield* page.expect(HtmlLocator.label("Leave a comment")).toExist()
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	// SEEN on a phone: on a long doc, Comments at the top showed nothing. The field it opens is far
	// below, and nothing brought it into view. With comments already there, the press did nothing.
	it("puts the cursor in the comment field, in view, each time Comments is pressed", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Two lines.\n" }, person(BEA, 2), "k1")
			board.messages.post(
				{ id: "m1", homeType: "doc", home: "doc_a", body: "Looks right" },
				person(BEA, 3),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			// what the field's mount is asked to bring into view, as each press changes it: the bar's
			// ask, then how often a press in the list gave the caret back (none here)
			const revealed = Effect.gen(function* () {
				yield* TestHost.settle
				const host = (yield* TestHost.TestHost).host
				return host
					.mounts()
					.filter((m) => m.mount.name === "Composer.FocusDraft")
					.map((m) => revealOf(m.mount.args))
					.at(-1)
			})
			yield* page.expect(HtmlLocator.label("Leave a comment")).toExist()
			// the doc has a comment, so the part is there; nobody asked yet, and nothing is taken
			assert.isUndefined(yield* revealed)
			yield* page.click(HtmlLocator.role("button", { name: "Comments" }))
			assert.strictEqual(yield* revealed, "asked:1|0")
			yield* page.click(HtmlLocator.role("button", { name: "Comments" }))
			assert.strictEqual(yield* revealed, "asked:2|0")
			yield* page.expect(HtmlLocator.label("Leave a comment")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN: "Comment" on a chosen block put the block's words back under the caret, so the comment typed
	// next was written over them
	it("asks for a comment on a chosen block without the caret going back to the text", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Two lines.\n" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			const caret = { block: "one", offset: 0 }
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* page.mounted(AttachEditor, {
				_tag: "Edited",
				blocks: [{ id: "one", type: "paragraph", content: [{ text: "Two lines, or three." }] }],
				selection: { anchor: caret, focus: caret },
				change: undefined,
			})
			yield* page.mounted(AttachEditor, { _tag: "SelectedBlocks", blocks: ["one"] })
			yield* page.mounted(AttachEditor, { _tag: "PressedShortcut", shortcut: "comment" })
			yield* TestHost.settle
			const cancel = HtmlLocator.role("button", { name: "Cancel" })
			yield* page.expect(cancel).toExist()
			const { host } = yield* TestHost.TestHost
			assert.deepStrictEqual(
				host
					.mounts()
					.filter((each) => each.mount.name === "Editor.Attach")
					.map((each) => selectOf(each.mount.args).select),
				[null],
			)
			// let go of, as when it is sent: the box stays, though the doc has no comment to show yet
			yield* page.click(cancel)
			yield* page.expect(HtmlLocator.label("Leave a comment")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("shows the comments a doc has", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Two lines.\n" }, person(BEA, 2), "k1")
			board.messages.post(
				{ id: "m1", homeType: "doc", home: "doc_a", body: "Looks right" },
				person(BEA, 3),
				"k2",
			)
		})
		const services = withOutside(layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("Looks right")).toExist()
			yield* page.expect(comments).toExist()
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it("brings the text before an edit back as a line of its own, and compares an edit with now", async () => {
		const { board, layer } = world((board) => {
			board.docs.create(
				{ id: "doc_a", title: "Plan", text: "First words.\n" },
				person(BEA, 2),
				"k1",
			)
			const made = board.docs.get("doc_a")
			board.docs.save("doc_a", made?.body ?? "", "Second words.\n", person(BEA, 3), "k2")
		})
		const services = withOutside(layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("Second words.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "History" }))
			yield* page.expect(HtmlLocator.label("Edits")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: /· Bea$/u }))
			yield* page.expect(Locator.text("It added 1 and took out 1.")).toExist()
			yield* page.click(HtmlLocator.role("radio", { name: "Against now" }))
			yield* page.expect(Locator.text("Its version is the same as the text now.")).toExist()
			yield* page.click(HtmlLocator.role("radio", { name: "This edit" }))
			yield* page.click(HtmlLocator.role("button", { name: "Bring back the text before it" }))
			yield* page.expect(Locator.text("Second words.")).toBeAbsent()
			assert.strictEqual(board.docs.get("doc_a")?.text, "First words.\n")
			// its own line: the words it replaced are still kept, to bring back in turn
			const bodies = board.history("doc", "doc_a").filter((line) => line.field === "body")
			assert.lengthOf(bodies, 2)
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it("reverts an edit from the doc's history", async () => {
		const { board, layer } = world((board) => {
			board.docs.create(
				{ id: "doc_a", title: "Plan", text: "One.\n\nTwo.\n" },
				person(BEA, 2),
				"k1",
			)
			const made = board.docs.get("doc_a")
			board.docs.save("doc_a", made?.body ?? "", "One.\n\nTwo, changed.\n", person(BEA, 3), "k2")
		})
		const services = withOutside(layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "History" }))
			yield* page.click(HtmlLocator.role("button", { name: /^Revert the edit by Bea/u }))
			yield* page.expect(Locator.text("Reverted an edit")).toExist()
			assert.strictEqual(board.docs.get("doc_a")?.text, "One.\n\nTwo.\n")
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	// SEEN at 390 wide: the bar's last buttons, Download and Archive, were off the screen's edge.
	// The bar keeps four buttons; the rest wait behind More
	it("keeps the bar to four buttons, and the rest in More", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Copy doc link" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Comments" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Archive doc" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "New doc inside" })).toBeAbsent()
			yield* page.click(more)
			for (const name of ["New doc inside", "Download as markdown", "Duplicate", "Archive doc"]) {
				yield* page.expect(HtmlLocator.role("menuitem", { name })).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN in a look audit: a doc's bar was four bare icons, where the design and whiteboard pages
	// say their menus in words ("File", "Comments"). Comments opens a part of the page, so it says
	// so in words. SEEN later at desktop width: Copy link in words was the one record bar that said
	// it so; an issue's, a project's, a table's and a channel's bars have the round link icon. One
	// look for a record's bar: the star, Copy link and More are icons. The names are as they were
	it("says Comments in words, with the star, Copy doc link, More and the details as icons", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
		})
		/** a node's words, leaving out what is hidden from sight and from assistive tech */
		const seen = (node: Locator.Node): string =>
			node.attrs?.["aria-hidden"] === "true"
				? ""
				: (node.text ?? "") + (node.children ?? []).map(seen).join("")
		/** each button of the doc's bar: its name, and the words it shows */
		const shown: Array<{ readonly name: string; readonly words: string }> = []
		const bar = Locator.make("the doc's bar buttons", (root) => {
			const all = Locator.all(
				root,
				Locator.make("buttons in the doc's toolbar", (inner) =>
					Locator.elements(inner).filter(
						(node) =>
							node.attrs?.["role"] === "toolbar" &&
							["Doc", "Doc view"].includes(String(node.attrs["aria-label"])),
					),
				),
			)
			shown.length = 0
			for (const toolbar of all) {
				for (const node of Locator.elements(toolbar)) {
					if (node.tag === "button") {
						// what it shows, not what it keeps hidden (Copy link's "Copied"); a glyph such
						// as More's "⋯" is no word
						const text = seen(node).trim()
						const words = /\p{L}/u.test(text) ? text : ""
						shown.push({ name: String(node.attrs?.["aria-label"] ?? words), words })
					}
				}
			}
			return all
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Copy doc link" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Comments" })).toExist()
			// the star and the "…" beside the breadcrumb, the link and Comments at the end of the bar
			yield* page.expect(bar).toHaveCount(2)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.deepStrictEqual(
			shown.map(({ name, words }) => [name, words]),
			[
				["Star", ""],
				["More", ""],
				["Copy doc link", ""],
				["Comments", "Comments"],
				["Show details", ""],
			],
		)
	}, 30_000)

	// SEEN at desktop width: a doc's Copy link was a word button, where a table's bar beside it in
	// the same app has the round 28px link icon. Same component, same props, so the same classes
	it("draws Copy doc link as a table's bar draws Copy table link: the same classes", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
			board.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
		})
		/** table t1's page, as the shell draws it */
		const TheTable = Html.component({
			name: "TheTable",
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
										TablePage(h, {
											key: "table",
											props: { id: "t1", layout: null },
										}),
								}),
						}),
				}),
		})
		/** each bar button's name, and its classes */
		const classes = new Map<string, string>()
		const copies = Locator.make("the bar's copy button", (root) => {
			const found = Locator.elements(root).filter(
				(node) =>
					node.tag === "button" &&
					/^Copy (doc|table) link$/u.test(String(node.attrs?.["aria-label"] ?? "")),
			)
			for (const node of found) {
				classes.set(String(node.attrs?.["aria-label"]), String(node.attrs?.["class"] ?? ""))
			}
			return found
		})
		// one page at a time, as the app shows them: each names the tab
		for (const make of [() => HtmlPlay.make(TheDoc, {}), () => HtmlPlay.make(TheTable, {})]) {
			await Effect.gen(function* () {
				const page = yield* make()
				yield* TestHost.settle
				yield* page.expect(copies).toHaveCount(1)
			}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		}
		assert.notEqual(classes.get("Copy table link") ?? "", "")
		assert.strictEqual(classes.get("Copy doc link"), classes.get("Copy table link"))
	}, 30_000)

	// SEEN on live: archiving threw the reader to the docs' list, with no word and no way back
	it("archives the doc from More and stays on it, read-only, until Restore", async () => {
		const { board, layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
		})
		const services = withOutside(layer)
		const body = HtmlLocator.role("textbox", { name: "Doc text" })
		const title = HtmlLocator.role("textbox", { name: "Title" })
		const [before, after] = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			const router = yield* Router.Router
			const before = router.location().url
			yield* TestHost.settle
			yield* page.expect(body).toExist()
			yield* page.click(more)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive doc" }))
			assert.isTrue(board.docs.get("doc_a")?.archived)
			// the page stays, says so, and takes no typing
			yield* page.expect(Locator.text("This doc is archived.")).toExist()
			// its words are shown, with no field to type them in
			yield* page.expect(Locator.text("Words.")).toExist()
			yield* page.expect(body).toBeAbsent()
			yield* page.expect(title).toHaveAttribute("readonly", "")
			const after = router.location().url
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			assert.isFalse(board.docs.get("doc_a")?.archived)
			yield* page.expect(Locator.text("This doc is archived.")).toBeAbsent()
			yield* page.expect(body).toExist()
			return [before, after] as const
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
		assert.strictEqual(after, before)
	})

	it("an archived doc says so, takes no typing, and comes back with Restore", async () => {
		const { board, layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
			board.docs.edit("doc_a", "archived", false, true, person(BEA, 3), "k2")
		})
		const services = withOutside(layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("This doc is archived.")).toExist()
			// an archived doc can only be downloaded from More, until it is restored
			yield* page.click(more)
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Download as markdown" })).toExist()
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Archive doc" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			assert.isFalse(board.docs.get("doc_a")?.archived)
			yield* page.expect(Locator.text("This doc is archived.")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	// KIR-1147: ⌘. ("Show or hide the side panel") shows and hides the details, as their button does
	it("shows its details at ⌘., and puts them away at the next", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
		})
		const details = HtmlLocator.role("complementary", { name: "Details" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Show details" })).toExist()
			yield* page.expect(details).toBeAbsent()
			yield* page.press(".", { meta: true })
			yield* page.expect(details).toExist()
			yield* page.press(".", { meta: true })
			yield* page.expect(details).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("sets the doc's project from its details", async () => {
		const { board, layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 1), "k0")
			board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
		})
		const services = withOutside(layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.click(HtmlLocator.role("button", { name: "Show details" }))
			yield* page.click(HtmlLocator.role("button", { name: "No project" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Launch" }))
			assert.strictEqual(board.docs.get("doc_a")?.project, "p1")
			yield* page.expect(HtmlLocator.role("button", { name: "Project: Launch" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	// KIR-1040: it read "No project", the board keeping no project of its own on a doc under an issue
	it("names the project of the issue it is on in its details", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 1), "k0")
			board.issues.file({ id: "issue_a", title: "Ship it", project: "p1" }, person(BEA, 2), "k1")
			board.docs.create(
				{ id: "doc_a", title: "Plan", text: "Words.\n", home: "issue:issue_a" },
				person(BEA, 3),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.click(HtmlLocator.role("button", { name: "Show details" }))
			yield* page.expect(HtmlLocator.role("link", { name: "Launch" })).toExist()
			yield* page.expect(Locator.text("No project")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1373): a doc made on an issue named it nowhere on its page with its details
	// shut, so a reader come from search had no way back to the issue
	it("names the issue it is on under its title, as a link to the issue", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 1), "k0")
			board.issues.file({ id: "issue_a", title: "Ship it", project: "p1" }, person(BEA, 2), "k1")
			board.docs.create(
				{ id: "doc_a", title: "Plan", text: "Words.\n", home: "issue:issue_a" },
				person(BEA, 3),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Show details" })).toExist()
			const back = HtmlLocator.role("link", { name: /^KIR-\d+ Ship it$/u })
			yield* page.expect(back).toExist()
			yield* page.expect(back).toHaveAttribute("href", /^\/issue\/KIR-\d+\//u)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("moves the doc under another from its details, and back to the top level", async () => {
		const { board, layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
			board.docs.create({ id: "doc_b", title: "Roadmap", text: "" }, person(BEA, 3), "k2")
			board.docs.create(
				{ id: "doc_c", title: "Plan notes", text: "", home: "doc:doc_a" },
				person(BEA, 4),
				"k3",
			)
		})
		const services = withOutside(layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.click(HtmlLocator.role("button", { name: "Show details" }))
			yield* page.click(HtmlLocator.role("button", { name: "No parent" }))
			// a doc inside it can't hold it: only the doc beside it is offered
			// a row names its doc, then when it last changed: matched by the title it starts with
			yield* page.expect(HtmlLocator.role("menuitem", { name: /^Plan notes/u })).toBeAbsent()
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Roadmap/u }))
			assert.strictEqual(board.docs.get("doc_a")?.home, "doc:doc_b")
			yield* page.click(HtmlLocator.role("button", { name: "Parent: Roadmap" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "No parent" }))
			assert.strictEqual(board.docs.get("doc_a")?.home, null)
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it("says the board's reason when a move would nest docs too deep", async () => {
		const { board, layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
			// five levels already: nothing more goes under the deepest
			board.docs.create({ id: "d1", title: "One", text: "" }, person(BEA, 3), "k2")
			board.docs.create({ id: "d2", title: "Two", text: "", home: "doc:d1" }, person(BEA, 4), "k3")
			board.docs.create(
				{ id: "d3", title: "Three", text: "", home: "doc:d2" },
				person(BEA, 5),
				"k4",
			)
			board.docs.create({ id: "d4", title: "Four", text: "", home: "doc:d3" }, person(BEA, 6), "k5")
			board.docs.create({ id: "d5", title: "Five", text: "", home: "doc:d4" }, person(BEA, 7), "k6")
		})
		const services = withOutside(layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.click(HtmlLocator.role("button", { name: "Show details" }))
			yield* page.click(HtmlLocator.role("button", { name: "No parent" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Five/u }))
			yield* page.expect(Locator.text("Docs nest 5 levels at most.")).toExist()
			assert.strictEqual(board.docs.get("doc_a")?.home, null)
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it.each([
		["a doc at the top", {}],
		["a table row's doc", { home: "row:r" }],
	])("downloads %s as one markdown file, with the docs inside it", async (_, home) => {
		const { layer } = world((board) => {
			board.tables.create({ id: "t", title: "Leads" }, person(BEA, 1), "t")
			board.tables.addRow({ id: "r", table: "t", cells: {} }, person(BEA, 1), "r")
			board.docs.create(
				{ id: "doc_a", title: "Plan", text: "<u>Ship on Wednesday</u>\n", ...home },
				person(BEA, 2),
				"k1",
			)
			board.docs.create(
				{ id: "doc_b", title: "Notes", text: "<u>Ship on Wednesday</u>\n", home: "doc:doc_a" },
				person(BEA, 3),
				"k2",
			)
		})
		const services = Layer.merge(withOutside(layer), TestFiles.layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.click(more)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Download as markdown" }))
			const files = yield* TestFiles.downloads
			assert.lengthOf(files, 1)
			const file = files[0]
			assert.strictEqual(file?.name, "Plan.md")
			const text = file === undefined ? "" : yield* Effect.promise(() => file.text())
			assert.strictEqual(
				text,
				"<u>Ship on Wednesday</u>\n\n---\n\n# Notes\n\n<u>Ship on Wednesday</u>\n",
			)
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it("a comment follows its block: found by its words, told when they changed, gone with the block", async () => {
		const { board, layer } = world((board) => {
			board.docs.create(
				{
					id: "doc_a",
					title: "Plan",
					text: "Ship the list.\n\nThen the board.\n\nLast, the docs.\n",
				},
				person(BEA, 2),
				"k1",
			)
		})
		// the doc's blocks have names on the board: each comment is made on one
		const items = board.docs.editBody("doc_a", 0, [], person(BEA, 3), "read").items
		const comment = (id: string, at: number, quote: string) =>
			board.messages.post(
				{
					id,
					homeType: "doc",
					home: "doc_a",
					body: `About ${quote}`,
					spot: { quote, at, item: items[at]?.id ?? "" },
				},
				person(BEA, 4 + at),
				`c${at}`,
			)
		comment("m0", 0, "the list")
		comment("m1", 1, "the board")
		comment("m2", 2, "the docs")
		// since then: the second block was reworded and the third deleted
		const doc = board.docs.get("doc_a")
		board.docs.save(
			"doc_a",
			doc?.body ?? "",
			"Ship the list.\n\nThen the cards.\n",
			person(BEA, 9),
			"k2",
		)
		const services = withOutside(layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(HtmlLocator.role("button", { name: "the list" })).toExist()
			yield* page
				.expect(HtmlLocator.role("button", { name: "The words changed · the board" }))
				.toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Moved or gone · the docs" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it.each([
		{ source: "the editor", mine: `file_${"a".repeat(32)}` },
		{ source: "MCP", mine: `attachment_01${"a".repeat(24)}` },
	])(
		"draws the doc's own picture from $source, and an external one only on a press",
		async ({ mine }) => {
			const { board, layer } = world((board) => {
				board.docs.create(
					{
						id: "doc_a",
						title: "Plan",
						text: `Before.\n\n![The screen](/api/files/${mine})\n\n![Elsewhere](https://example.com/x.png)\n`,
					},
					person(BEA, 2),
					"k1",
				)
				board.files.begin(
					{ id: mine, name: "screen.png", kind: "image/png", size: 10, digest: "a".repeat(64) },
					"blob-a",
					person(BEA, 3),
				)
				board.files.attach(mine, "doc", "doc_a", person(BEA, 4), "k2")
			})
			const services = withOutside(layer)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheDoc, {})
				yield* page.expect(HtmlLocator.role("img", { name: "The screen" })).toExist()
				yield* page.expect(HtmlLocator.role("img", { name: "Elsewhere" })).toBeAbsent()
				yield* page
					.expect(HtmlLocator.role("button", { name: "Show picture from example.com" }))
					.toExist()
				// read that way, the text is as it was
				assert.include(board.docs.get("doc_a")?.text, "![Elsewhere](https://example.com/x.png)")
			}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
		},
	)

	it("draws a line that is only a row's link as the row's card, with its table and status", async () => {
		const { layer } = world((board) => {
			board.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
			board.tables.addField(
				"t1",
				{ id: "f_name", name: "Name", kind: "text" },
				person(BEA, 3),
				"k-f1",
			)
			board.tables.addField(
				"t1",
				{
					id: "f_state",
					name: "State",
					kind: "status",
					choices: [{ name: "On it", group: "doing" }],
				},
				person(BEA, 4),
				"k-f2",
			)
			board.tables.addRow(
				{ id: "r1", table: "t1", cells: { f_name: "Write the post", f_state: "On it" } },
				person(BEA, 5),
				"k-r1",
			)
			board.docs.create(
				{ id: "doc_a", title: "Plan", text: "Before.\n\n[the row](/row/r1)\n" },
				person(BEA, 6),
				"k1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			yield* page.expect(Locator.text("Launch tasks · On it")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN: "KIR-2" typed in a doc stayed words; an issue named by @ is a link by its key
	it("draws an issue its words name by key with the title it has now", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "i1", title: "Fix the list" }, person(BEA, 2), "k0")
			const number = board.issues.get("i1")?.number ?? 0
			board.docs.create(
				{
					id: "doc_a",
					title: "Plan",
					text: `Blocked by [KIR-${number}](/issue/KIR-${number}) for now.\n`,
				},
				person(BEA, 3),
				"k1",
			)
		})
		const number = board.issues.get("i1")?.number ?? 0
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text(`KIR-${number} Fix the list`)).toExist()
			// renamed: drawn with the new title, and the doc's text never changes for it
			board.issues.edit("i1", "title", "Fix the list", "Fix the whole list", person(BEA, 4), "k2")
			yield* TestHost.settle
			assert.strictEqual(
				board.docs.get("doc_a")?.text,
				`Blocked by [KIR-${number}](/issue/KIR-${number}) for now.\n`,
			)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("sets an issue's status from its card in the doc, and the card says the new one", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "i1", title: "Fix the list" }, person(BEA, 2), "k0")
			const number = board.issues.get("i1")?.number ?? 0
			board.docs.create(
				{ id: "doc_a", title: "Plan", text: `Before.\n\n[the issue](/issue/KIR-${number})\n` },
				person(BEA, 3),
				"k1",
			)
		})
		const was = board.issues.get("i1")?.status
		const services = withOutside(layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("Fix the list")).toExist()
			// the card's buttons are the live editor's: a press is what it reports
			const block = board.docs.editBody("doc_a", 0, [], person(BEA, 9), "r").items[1]?.id ?? ""
			yield* page.mounted(AttachEditor, { _tag: "PressedEmbedAction", block, action: "status" })
			yield* page.mounted(AttachEditor, {
				_tag: "PressedEmbedAction",
				block,
				action: "status:done",
			})
			yield* TestHost.settle
			assert.notStrictEqual(was, "done")
			assert.strictEqual(board.issues.get("i1")?.status, "done")
			yield* page.expect(Locator.text("Done")).toExist()
			// the doc's text is the line it was
			assert.include(board.docs.get("doc_a")?.text, "[the issue](/issue/KIR-")
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it("draws a person named in the text by their name, and keeps their address in the text", async () => {
		const { board, layer } = world((board) => {
			board.docs.create(
				{ id: "doc_a", title: "Plan", text: `Ask @${BEA} about it.\n` },
				person(BEA, 2),
				"k1",
			)
		})
		const name = board.people.everyone(0).find((each) => each.email === BEA)?.name ?? ""
		const services = withOutside(layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text(`@${name}`)).toExist()
			yield* page.expect(Locator.text(`@${BEA}`)).toBeAbsent()
			assert.strictEqual(board.docs.get("doc_a")?.text, `Ask @${BEA} about it.\n`)
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it("draws another doc named in the text by its title now, and opens it on a click", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_b", title: "Plan B", text: "" }, person(BEA, 1), "k0")
			board.docs.create(
				{ id: "doc_a", title: "Plan", text: "See [@Launch plan](/doc/doc_b) first.\n" },
				person(BEA, 2),
				"k1",
			)
		})
		const went = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			// named when it was called Launch plan: drawn as it is called now
			yield* page.expect(Locator.text("Plan B")).toExist()
			yield* page.expect(Locator.text("Launch plan")).toBeAbsent()
			const router = yield* Router.Router
			const here = router.location().url
			// a person named has no page: a click on them stays
			yield* page.mounted(AttachEditor, {
				_tag: "OpenedMention",
				mention: { kind: "person", id: BEA, label: "Bea" },
			})
			yield* TestHost.settle
			assert.strictEqual(router.location().url, here)
			yield* page.mounted(AttachEditor, {
				_tag: "OpenedMention",
				mention: { kind: "page", id: "doc_b", label: "Plan B", href: "/doc/doc_b" },
			})
			yield* TestHost.settle
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.strictEqual(went, "/doc/doc_b")
	})

	it("opens what a card in the doc names, as a link to it would", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_b", title: "Plan B", text: "" }, person(BEA, 1), "k0")
			board.docs.create(
				{ id: "doc_a", title: "Plan", text: "Before.\n\n[Plan B](/doc/doc_b)\n" },
				person(BEA, 2),
				"k1",
			)
		})
		const went = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("Plan B")).toExist()
			yield* page.mounted(AttachEditor, { _tag: "OpenedLink", href: "/doc/doc_b" })
			return (yield* Router.Router).location().url
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.strictEqual(went, "/doc/doc_b")
	})

	// SEEN: every New doc pressed and left stayed in the list, an empty "Untitled"
	it("removes a doc its maker opened and left untouched, on the way out", async () => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "doc_a", title: "Untitled", text: "" }, person(BEA, 2), "k1")
		})
		const went = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(HtmlLocator.role("textbox", { name: "Title" })).toExist()
			const router = yield* Router.Router
			yield* router.navigate("/docs")
			yield* TestHost.settle
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.strictEqual(went, "/docs")
		assert.isUndefined(board.docs.get("doc_a"))
	})

	it("keeps an untouched doc someone else came to while it was open", async () => {
		const { board, layer, here } = world((made) => {
			made.docs.create({ id: "doc_a", title: "Untitled", text: "" }, person(BEA, 2), "k1")
		})
		const went = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(HtmlLocator.role("textbox", { name: "Title" })).toExist()
			// Cy opened it, and left again before Bea did
			yield* here("doc_a", [BEA, CY])
			yield* TestHost.settle
			yield* here("doc_a", [BEA])
			yield* TestHost.settle
			const router = yield* Router.Router
			yield* router.navigate("/docs")
			yield* TestHost.settle
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.strictEqual(went, "/docs")
		assert.isDefined(board.docs.get("doc_a"))
	})

	it("keeps a doc with words in it, and one named", async () => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "doc_a", title: "Untitled", text: "A start.\n" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("A start.")).toExist()
			yield* (yield* Router.Router).navigate("/docs")
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.isDefined(board.docs.get("doc_a"))
	})

	it("names the docs it sits inside in its breadcrumb, the top first", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_top", title: "Handbook", text: "" }, person(BEA, 1), "k0")
			board.docs.create(
				{ id: "doc_mid", title: "Time off", text: "", home: "doc:doc_top" },
				person(BEA, 2),
				"k1",
			)
			board.docs.create(
				{ id: "doc_a", title: "Plan", text: "Words.\n", home: "doc:doc_mid" },
				person(BEA, 3),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			const trail = HtmlLocator.role("navigation", { name: "Breadcrumb" })
			yield* page
				.expect(Locator.inside(trail, HtmlLocator.role("link", { name: "Handbook" })))
				.toExist()
			yield* page
				.expect(Locator.inside(trail, HtmlLocator.role("link", { name: "Time off" })))
				.toExist()
			yield* page.expect(trail).toHaveText(/Docs\s*›\s*Handbook\s*›\s*Time off\s*›\s*Plan/u)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN: a doc's own page did not say what was inside it: only the sidebar's tree did, and a
	// phone has no sidebar beside the page
	it("shows the docs and tables inside it in its body, each a link, and starts another there", async () => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "doc_a", title: "Handbook", text: "Words.\n" }, person(BEA, 1), "k0")
			made.docs.create(
				{ id: "doc_in", title: "Time off", text: "", home: "doc:doc_a" },
				person(BEA, 2),
				"k1",
			)
			made.docs.create({ id: "doc_far", title: "Elsewhere", text: "" }, person(BEA, 3), "k2")
			made.tables.create({ id: "t_in", title: "Budget", doc: "doc_a" }, person(BEA, 4), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			const inside = HtmlLocator.role("region", { name: "Docs" })
			yield* page
				.expect(Locator.inside(inside, HtmlLocator.role("link", { name: "Time off" })))
				.toExist()
			yield* page
				.expect(Locator.inside(inside, HtmlLocator.role("link", { name: "Budget" })))
				.toHaveAttribute("href", "/table/t_in")
			yield* page
				.expect(Locator.inside(inside, HtmlLocator.role("link", { name: "Elsewhere" })))
				.toBeAbsent()
			yield* page.click(Locator.inside(inside, HtmlLocator.role("button", { name: "New doc" })))
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.strictEqual(
			board.docs.list({ kind: "doc" }).filter((doc) => doc.home === "doc:doc_a").length,
			2,
		)
	})

	it("does not list again a doc its text already links on a line of its own", async () => {
		const linked = `doc_${"a".repeat(32)}`
		const { layer } = world((made) => {
			made.docs.create(
				{ id: "doc_a", title: "Handbook", text: `[Time off](/doc/${linked})\n` },
				person(BEA, 1),
				"k0",
			)
			made.docs.create(
				{ id: linked, title: "Time off", text: "", home: "doc:doc_a" },
				person(BEA, 2),
				"k1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(HtmlLocator.role("region", { name: "Docs" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("is its words alone until its details are asked for, and keeps them open for who did", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
		})
		const side = HtmlLocator.role("complementary", { name: "Details" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(side).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Show details" }))
			yield* page.expect(side).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Hide details" }))
			yield* page.expect(side).toBeAbsent()
			// this browser keeps them open: they are there as the next doc opens
			yield* page.mounted(ReadDetailsOpen, true)
			yield* page.expect(side).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("stars the doc from its bar, for the reader alone, and takes the star off again", async () => {
		const { board, layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.click(HtmlLocator.role("button", { name: "Star" }))
			assert.deepStrictEqual(
				board.stars.of(BEA).map((star) => [star.type, star.id, star.title]),
				[["doc", "doc_a", "Plan"]],
			)
			yield* page.click(HtmlLocator.role("button", { name: "Unstar" }))
			assert.deepStrictEqual(board.stars.of(BEA), [])
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("shows who else has the doc open, by name, and never the reader themself", async () => {
		const ADA = "ada@example.com"
		const { layer, here } = world((board) => {
			board.people.invite(ADA, person(BEA, 1))
			board.people.join(ADA, "Ada Lovelace", person(ADA, 1))
			board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
		})
		const also = HtmlLocator.role("group", { name: "Also here" })
		const services = withOutside(layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(HtmlLocator.label("Title")).toHaveValue("Plan")
			yield* page.expect(also).toBeAbsent()
			// alone, as the workspace says it: the reader is not their own company
			yield* here("doc_a", [BEA])
			yield* TestHost.settle
			yield* page.expect(also).toBeAbsent()
			yield* here("doc_a", [ADA, BEA])
			yield* TestHost.settle
			yield* page
				.expect(Locator.inside(also, HtmlLocator.role("img", { name: "Ada Lovelace" })))
				.toExist()
			// what is said of another doc is not this page's
			yield* here("doc_b", [BEA])
			yield* TestHost.settle
			yield* page.expect(also).toExist()
			yield* here("doc_a", [BEA])
			yield* TestHost.settle
			yield* page.expect(also).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it("says where this person's caret is to the others on the doc, and when it leaves the text", async () => {
		const { board, layer, sent } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
		})
		const block = board.docs.editBody("doc_a", 0, [], person(BEA, 9), "r").items[0]?.id ?? ""
		const selection = { anchor: { block, offset: 1 }, focus: { block, offset: 4 } }
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(HtmlLocator.label("Title")).toHaveValue("Plan")
			// the live editor's report of its selection is what the page passes on
			yield* page.mounted(AttachEditor, { _tag: "Selected", selection })
			yield* page.mounted(AttachEditor, { _tag: "Selected", selection: null })
			assert.deepStrictEqual(sent, [
				{ here: "doc_a", at: selection },
				{ here: "doc_a", at: null },
			])
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("draws a line that links a filtered list as that list, live, and says when nothing matches", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "i1", title: "Fix the list", status: "todo" }, person(BEA, 2), "k0")
			board.issues.file({ id: "i2", title: "Ship the board", status: "done" }, person(BEA, 2), "k1")
			board.docs.create(
				{
					id: "doc_a",
					title: "Plan",
					text: "Before.\n\n[Still to do](/?status=todo)\n\n[Dropped](/?status=canceled)\n",
				},
				person(BEA, 3),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(HtmlLocator.label("Title")).toHaveValue("Plan")
			// the lists are drawn over the live editor
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			const todo = HtmlLocator.role("region", { name: "Still to do" })
			yield* page
				.expect(Locator.inside(todo, HtmlLocator.role("link", { name: /Fix the list/u })))
				.toExist()
			yield* page
				.expect(Locator.inside(todo, HtmlLocator.role("link", { name: /Ship the board/u })))
				.toBeAbsent()
			const dropped = HtmlLocator.role("region", { name: "Dropped" })
			yield* page
				.expect(Locator.inside(dropped, Locator.text("No issues match this list.")))
				.toExist()
			// the doc keeps the lines, never a row
			assert.include(board.docs.get("doc_a")?.text, "[Still to do](/?status=todo)")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("draws a line that links a table as the table's first rows, and says when it is gone", async () => {
		const { board, layer } = world((board) => {
			board.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
			board.tables.addField(
				"t1",
				{ id: "f_name", name: "Name", kind: "text" },
				person(BEA, 3),
				"k-f1",
			)
			board.tables.addField(
				"t1",
				{ id: "f_size", name: "Size", kind: "number" },
				person(BEA, 4),
				"k-f2",
			)
			board.tables.addRow(
				{ id: "r1", table: "t1", cells: { f_name: "Write the post", f_size: 3 } },
				person(BEA, 5),
				"k-r1",
			)
			board.docs.create(
				{
					id: "doc_a",
					title: "Plan",
					text: "Before.\n\n[Tasks](/table/t1)\n\n[Old](/table/t_gone)\n",
				},
				person(BEA, 6),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			// headed by the table's own title, its rows under its fields
			const tasks = HtmlLocator.role("region", { name: "Launch tasks" })
			yield* page
				.expect(Locator.inside(tasks, HtmlLocator.role("columnheader", { name: /^Size/u })))
				.toExist()
			yield* page
				.expect(Locator.inside(tasks, HtmlLocator.role("rowheader", { name: /Write the post/u })))
				.toExist()
			yield* page
				.expect(
					Locator.inside(tasks, HtmlLocator.role("link", { name: "Open Launch tasks as page" })),
				)
				.toHaveAttribute("href", "/table/t1")
			const old = HtmlLocator.role("region", { name: "Old" })
			yield* page.expect(Locator.inside(old, Locator.text("This table is gone."))).toExist()
			// the doc keeps the line, never a row
			assert.include(board.docs.get("doc_a")?.text, "[Tasks](/table/t1)")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("draws a line that links a saved view as the view's list, or says it can't be seen", async () => {
		const { layer } = world((board) => {
			board.people.invite(CY, person(BEA, 2))
			board.people.join(CY, "Cy", person(CY, 3))
			board.issues.file({ id: "i1", title: "Fix the list", status: "todo" }, person(BEA, 4), "k0")
			board.issues.file({ id: "i2", title: "Ship the board", status: "done" }, person(BEA, 4), "k1")
			board.views.save(viewOf("v1", "Team's open work", "todo"), person(CY, 5))
			board.views.share("v1", true, person(CY, 6))
			// Cy's own, not shared: Bea reads the doc and may not see it
			board.views.save(viewOf("v2", "Cy's corner", "done"), person(CY, 7))
			board.docs.create(
				{
					id: "doc_a",
					title: "Plan",
					text: "Before.\n\n[Open work](/view/v1)\n\n[Corner](/view/v2)\n",
				},
				person(BEA, 8),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			const open = HtmlLocator.role("region", { name: "Open work" })
			yield* page
				.expect(Locator.inside(open, HtmlLocator.role("link", { name: /Fix the list/u })))
				.toExist()
			yield* page
				.expect(Locator.inside(open, HtmlLocator.role("link", { name: /Ship the board/u })))
				.toBeAbsent()
			const corner = HtmlLocator.role("region", { name: "Corner" })
			yield* page
				.expect(Locator.inside(corner, Locator.text("This view is gone, or not shared with you.")))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

/** A saved view of the issues in one status. */
const viewOf = (id: string, name: string, status: string): NewView => ({
	id,
	name,
	home: "all",
	tab: "all",
	chosen: { ...nothingChosen, status: [status] },
	layout: "list",
})
