import { person } from "@kira/board/Values"
import type { Board } from "@kira/board/Board"
import { Clock, Deferred, Effect, Layer, Option, Schema } from "effect"
import { Command, UiRpc, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { AsyncResult } from "effect/reactivity"
import { TestClock } from "effect/testing"
import { withClosingPage } from "./ClosingPage.ts"
import { pageIsLeaving } from "../src/WhenHidden.ts"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DESCRIPTION_MET, DescriptionOn } from "../src/DescriptionOn.ts"
import { keptAs } from "../src/Drafts.ts"
import { EditIssue, GetMe, IssueGet } from "../src/Kira.ts"
import { Refused } from "@kira/board/Refused"
import { filePickerLayer } from "../src/ui/uicontext/components/FilePicker.core.ts"
import type { Line } from "./cutLine.ts"
import { overLine } from "./cutLine.ts"
import { BEA, world } from "./world.ts"

// A record's description is read, or edited: these follow it from one to the other and back, on
// a page that reads the issue from a real board in memory, as the record's page does. The
// description writes to the board itself.

const StageMessage = UiSchema.TaggedEnum({
	/** someone else, on another page, wrote the description */
	OtherWrote: {},
	Noop: {},
})

const THEIRS = "Words by someone else"

/** A description over the first issue as the board has it. */
const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({}),
	message: StageMessage,
	queries: {
		detail: { query: IssueGet, args: () => ({ number: 1 }) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($, message) =>
		StageMessage.match(message, {
			// another page's write: the board, and this page's read of it, hold theirs
			OtherWrote: () =>
				$.run(
					EditIssue.make({
						id: "i1",
						number: 1,
						field: "description",
						was: textOf($.queries.detail),
						to: THEIRS,
					}).pipe(
						Command.match({
							onSuccess: () => StageMessage.Noop(),
							onFailure: () => StageMessage.Noop(),
						}),
					),
				),
			Noop: () => $.model,
		}),
	view: (h) =>
		Option.isNone(AsyncResult.value(h.queries.detail))
			? h.div.children("Loading")
			: h.div.children(
					h.output.attrs({ "aria-label": "Kept" }).children(textOf(h.queries.detail)),
					DescriptionOn(h, {
						key: "description",
						props: {
							home: { _tag: "Issue", id: "i1", number: 1 },
							text: textOf(h.queries.detail),
							...keptAs(h.queries.me, "description:issue:i1"),
						},
					}),
				),
})

/** The description the stage read. */
const textOf = (
	detail: AsyncResult.AsyncResult<{ readonly issue: { readonly description: string } }, unknown>,
) =>
	Option.match(AsyncResult.value(detail), {
		onNone: () => "",
		onSome: ({ issue }) => issue.description,
	})

const made = (description: string) =>
	world((board) => {
		board.issues.file({ id: "i1", title: "Fix login", description }, person(BEA, 2), "i1")
	})

/** The descriptions the board kept, one per write, oldest first; the other's is THEIRS. */
const writesOf = (board: Board) =>
	board
		.history("issue", "i1")
		.filter((line) => line.field === "description")
		.map((line) => line.now)

const field = Locator.tag("textarea").pipe(Locator.and(Locator.attr("aria-label", "Description")))
const read = Locator.attr("aria-description", "Edit description")
const kept = HtmlLocator.label("Kept")

/** A world's services, a file picker with nothing to pick from as a browser has, and a test clock. */
const services = (layer: ReturnType<typeof made>["layer"]) =>
	Layer.mergeAll(layer, filePickerLayer({}), TestClock.layer())

/** The stage drawn, once it has read the issue. */
const opened = Effect.gen(function* () {
	const page = yield* HtmlPlay.make(Stage, {})
	return page
})

describe("a description", () => {
	it("is read until it is pressed, then edited; left untouched, it writes nothing", async () => {
		const { board, layer } = made("Old words")
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.expect(read).toExist()
			yield* page.expect(field).toBeAbsent()
			// pressed: the same words, in a field that has the focus
			yield* page.click(read)
			yield* page.expect(field).toHaveValue("Old words")
			yield* page.expect(read).toBeAbsent()
			// left with nothing typed: read again, and nothing is written
			yield* page.blur(field)
			yield* TestClock.adjust("2 seconds")
			yield* page.expect(read).toExist()
			yield* page.expect(field).toBeAbsent()
			assert.deepStrictEqual(writesOf(board), [])
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})

	// KIR-1053: a key typed bare links to its issue, as it does in chat
	it("links a key of this workspace's issues typed bare in its words, and no other", async () => {
		const { layer } = made("Blocked by KIR-2, not ABC-2.")
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page
				.expect(HtmlLocator.role("link", { name: "KIR-2" }))
				.toHaveAttribute("href", "/issue/KIR-2")
			yield* page.expect(HtmlLocator.role("link", { name: "ABC-2" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})

	// SEEN 2026-12-18: a native tooltip, "Edit description", stayed up over the activity below the
	// description after the pointer had gone on: the browser's tooltip is not ours to close. The
	// read words carry their hint to a screen reader instead, and no title.
	it("draws no native tooltip over its words, and says what a press does to a screen reader", async () => {
		const { layer } = made("Old words")
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.expect(read).toExist()
			yield* page.expect(Locator.attr("title", "Edit description")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})

	// SEEN: an "@" typed in an issue's description offered nobody, as one in a comment does: the
	// notice only came to anyone whose whole name was typed out
	it("offers the people an @ names, picks one with Enter, and keeps their name in the words", async () => {
		const { board, layer } = world((made) => {
			made.issues.file({ id: "i1", title: "Fix login", description: "" }, person(BEA, 2), "i1")
			made.people.invite("ben@example.com", person(BEA, 3))
			made.people.join("ben@example.com", "Ben", person("ben@example.com", 4))
		})
		await Effect.gen(function* () {
			const page = yield* opened
			const people = HtmlLocator.role("listbox", { name: "Mention" })
			yield* page.type(field, "Hello @Be")
			yield* page.expect(people).toExist()
			yield* page.expect(HtmlLocator.role("option", { name: "Ben" })).toExist()
			// no name matches: nothing is offered
			yield* page.type(field, "Hello @Zz")
			yield* page.expect(people).toBeAbsent()
			// back to a match, and Enter puts the name in, the caret after it
			yield* page.type(field, "Hello @Ben")
			yield* page.focus(field)
			yield* page.press("Enter")
			yield* page.expect(field).toHaveValue("Hello @Ben ")
			yield* page.expect(people).toBeAbsent()
			yield* page.blur(field)
			assert.strictEqual(board.issues.get("i1")?.description, "Hello @Ben ")
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})

	// SEEN by the tester: the new issue dialog's @ found people only, where a doc's finds issues; an
	// issue's own description is the same list, and takes an issue as its link
	it("offers issues an @ names, by words and by key, and takes one as its link", async () => {
		const { layer } = world((made) => {
			made.issues.file({ id: "i1", title: "Fix login", description: "" }, person(BEA, 2), "i1")
			made.issues.file({ id: "i2", title: "Merging two docs drops a line" }, person(BEA, 3), "i2")
		})
		// the search waits a moment after typing stops, on the test clock
		const searched = Effect.andThen(TestClock.adjust("300 millis"), TestHost.settle)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.type(field, "See @merging")
			yield* searched
			yield* page
				.expect(HtmlLocator.role("option", { name: /KIR-2 Merging two docs drops a line/u }))
				.toExist()
			yield* page.type(field, "See @KIR-2")
			yield* searched
			yield* page.focus(field)
			yield* page.press("Enter")
			yield* page.expect(field).toHaveValue("See [KIR-2](/issue/KIR-2) ")
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})

	it("offers issues, docs and projects an @ or a # names, and takes each as its link", async () => {
		const { layer } = world((made) => {
			made.issues.file({ id: "i1", title: "Fix login", description: "" }, person(BEA, 2), "i1")
			made.issues.file({ id: "i2", title: "Launch checklist" }, person(BEA, 3), "i2")
			made.docs.create({ id: "doc_a", title: "Launch [draft] plan", text: "" }, person(BEA, 4), "d")
			made.projects.create({ id: "p1", title: "Launch" }, person(BEA, 5), "p")
		})
		const searched = Effect.andThen(TestClock.adjust("300 millis"), TestHost.settle)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.type(field, "See #laun")
			yield* searched
			yield* page.expect(HtmlLocator.role("option")).toHaveCount(3)
			yield* page.expect(HtmlLocator.role("option", { name: "KIR-2 Launch checklist" })).toExist()
			yield* page.expect(HtmlLocator.role("option", { name: "Launch" })).toExist()
			// Down goes from the issue to the doc; its link leaves out the brackets of its title
			yield* page.focus(field)
			yield* page.press("ArrowDown")
			yield* page.press("Enter")
			yield* page.expect(field).toHaveValue("See [Launch draft plan](/doc/doc_a) ")
			// a project, pressed
			yield* page.type(field, "Part of @laun")
			yield* searched
			yield* page.click(HtmlLocator.role("option", { name: "Launch" }))
			yield* page.expect(field).toHaveValue("Part of [Launch](/project/p1) ")
			// with nothing typed after it, the newest are offered; a heading's mark and its space are not
			yield* page.type(field, "#")
			yield* searched
			yield* page.expect(HtmlLocator.role("option", { name: "KIR-1 Fix login" })).toExist()
			yield* page.type(field, "# ")
			yield* searched
			yield* page.expect(HtmlLocator.role("option")).toBeAbsent()
			// Escape puts the list away, and the words stay
			yield* page.type(field, "#laun")
			yield* searched
			yield* page.focus(field)
			yield* page.press("Escape")
			yield* page.expect(HtmlLocator.role("option")).toBeAbsent()
			yield* page.expect(field).toHaveValue("#laun")
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})

	it("writes what was typed when its field is left, once, and is read again", async () => {
		const { board, layer } = made("Old words")
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(read)
			yield* page.type(field, "New words")
			assert.deepStrictEqual(writesOf(board), [])
			yield* page.blur(field)
			assert.deepStrictEqual(writesOf(board), ["New words"])
			yield* page.expect(read).toHaveText(/New words/u)
			// edited again and typed back to what is kept: nothing more is written
			yield* page.click(read)
			yield* page.type(field, "Other")
			yield* page.type(field, "New words")
			yield* page.blur(field)
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.deepStrictEqual(writesOf(board), ["New words"])
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})

	it("typed in and never left: written as it goes and once typing pauses, the field still open", async () => {
		const { board, layer } = made("Old words")
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(read)
			yield* page.type(field, "New")
			yield* TestClock.adjust("500 millis")
			yield* TestHost.settle
			// still typing, and not yet a second: nothing is written
			assert.deepStrictEqual(writesOf(board), [])
			yield* page.type(field, "New words")
			yield* TestClock.adjust("500 millis")
			yield* TestHost.settle
			// a second of unsent words: what was typed is kept, the typing not stopped
			assert.deepStrictEqual(writesOf(board), ["New words"])
			yield* page.expect(field).toHaveValue("New words")
			yield* page.expect(Locator.text("Saved")).toExist()
			// "Saved" is said for a moment
			yield* TestClock.adjust("3 seconds")
			yield* page.expect(Locator.text("Saved")).toBeAbsent()
			// leaving the field after that writes nothing more
			yield* page.blur(field)
			assert.deepStrictEqual(writesOf(board), ["New words"])
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})

	// the same loss as a doc's: typing that never pauses for a second and a half wrote nothing
	it("typed in without a pause is still written as it goes, not only once it stops", async () => {
		const { board, layer } = made("Old words")
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(read)
			// a key every second for ten seconds: never the pause a write waits for
			for (let at = 1; at <= 10; at += 1) {
				yield* page.type(field, `Typed on, word ${at}`)
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
			}
			// by then it has been written more than once, and not only its first words
			assert.isAtLeast(writesOf(board).length, 2)
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})

	// SEEN by a tester: a description said nothing while its words were not yet kept, as a doc does
	it("says Not saved yet while typed words wait, Saving while they go, and Saved once they are kept", async () => {
		const { board, layer } = made("Old words")
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(read)
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
			yield* page.type(field, "New words")
			yield* page.expect(Locator.text("Not saved yet")).toExist()
			yield* page.expect(Locator.text("Saved")).toBeAbsent()
			// kept: the wait is over, and the words are on the board
			yield* TestClock.adjust("1500 millis")
			yield* TestHost.settle
			assert.deepStrictEqual(writesOf(board), ["New words"])
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
			yield* page.expect(Locator.text("Saved")).toExist()
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})

	// closing the tab while words are not yet kept: the browser asks first, as for a doc
	it("asks the browser to stop a closing page while typed words are not kept, and not after", async () => {
		const { layer } = made("Old words")
		await withClosingPage((closing) =>
			Effect.gen(function* () {
				const page = yield* opened
				yield* page.click(read)
				assert.isFalse(closing())
				yield* page.type(field, "New words")
				yield* TestHost.settle
				assert.isTrue(closing())
				yield* TestClock.adjust("1500 millis")
				yield* TestHost.settle
				assert.isFalse(closing())
			}),
		).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})

	// SEEN by a tester on a slow board: a write waited for the one before it to be answered, so a run
	// of typing was kept every two to four seconds, and a closed tab lost what was typed meanwhile
	describe("with each write a few seconds from being answered", () => {
		/** Every write, as the board gets it a few seconds after it is sent, and when each was sent. */
		const slowly = (board: Board) => {
			const sent: Array<{ readonly at: number; readonly to: string }> = []
			const layer = EditIssue.toLayer(
				Effect.succeed(({ id, field, was, to }) =>
					Effect.gen(function* () {
						sent.push({ at: yield* Clock.currentTimeMillis, to: String(to) })
						const key = `slow:${sent.length}`
						yield* Effect.sleep("3 seconds")
						return board.issues.edit(id, field, was, to, person(BEA, 60), key)
					}),
				),
			)
			return { sent, layer }
		}

		it("keeps a run of typing about every second, not once each answer is in", async () => {
			const { board, layer } = made("Old words")
			const slow = slowly(board)
			await Effect.gen(function* () {
				const page = yield* opened
				yield* page.click(read)
				// a key every half second for eight seconds: never the pause a write waits for
				for (let at = 1; at <= 16; at += 1) {
					yield* page.type(field, `Typed on, word ${at}`)
					yield* TestClock.adjust("500 millis")
					yield* TestHost.settle
				}
				// each write went out a second after the one before, though none was answered yet
				const gaps = slow.sent.slice(1).map((write, at) => write.at - (slow.sent[at]?.at ?? 0))
				assert.isAtLeast(slow.sent.length, 7)
				assert.isTrue(
					gaps.every((gap) => gap <= 1500),
					`gaps: ${gaps.join(" ")}`,
				)
				// and when the last answer is in, every word is on the board
				for (let second = 0; second < 6; second += 1) {
					yield* TestClock.adjust("1 second")
					yield* TestHost.settle
				}
				assert.strictEqual(
					board.issues.get("i1")?.description,
					"Typed on, word 16",
					JSON.stringify(slow.sent),
				)
				yield* page.expect(Locator.text("Saving…")).toBeAbsent()
				yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(services(layer), slow.layer)),
				Effect.runPromise,
			)
		})

		it("sends what is typed as the page is hidden, though a write is still on its way", async () => {
			const { board, layer } = made("Old words")
			const slow = slowly(board)
			await Effect.gen(function* () {
				const page = yield* opened
				yield* page.click(read)
				yield* page.type(field, "First")
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
				assert.deepStrictEqual(
					slow.sent.map((write) => write.to),
					["First"],
				)
				// more typed while that is on its way, and the page is hidden before it is answered
				yield* page.type(field, "First, and the last words")
				yield* TestHost.setVisible(false)
				yield* TestHost.settle
				assert.deepStrictEqual(
					slow.sent.map((write) => write.to),
					["First", "First, and the last words"],
				)
				// both are answered: the board has them all, and nothing is said to have failed
				for (let second = 0; second < 5; second += 1) {
					yield* TestClock.adjust("1 second")
					yield* TestHost.settle
				}
				assert.strictEqual(board.issues.get("i1")?.description, "First, and the last words")
				yield* page.expect(Locator.text("Saving…")).toBeAbsent()
				yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
				assert.strictEqual(slow.sent.length, 2)
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(services(layer), slow.layer)),
				Effect.runPromise,
			)
		})
	})

	// SEEN by a tester: the board took a write and its answer was lost on the way. The page called
	// the write failed, the next one was refused as someone else's change (it was this page's own),
	// and after a reload most of the words were gone
	describe("with the answer to one write lost on the way", () => {
		/** Each write is answered quickly, but the third one's answer never comes: `after` the board took it, or `before`. */
		const dropping = (board: Board, when: "after" | "before") => {
			const sent: Array<string> = []
			const layer = EditIssue.toLayer(
				Effect.succeed(({ id, field, was, to }) =>
					Effect.gen(function* () {
						sent.push(String(to))
						const nth = sent.length
						const key = `drop:${nth}`
						yield* Effect.sleep("200 millis")
						if (nth === 3 && when === "before") {
							return yield* new UiRpc.UiRpcError({ kind: "TransportError" })
						}
						const done = board.issues.edit(id, field, was, to, person(BEA, 60), key)
						return nth === 3 && when === "after"
							? yield* new UiRpc.UiRpcError({ kind: "TransportError" })
							: done
					}),
				),
			)
			return { sent, layer }
		}

		const typedThrough = (when: "after" | "before") => async () => {
			const { board, layer } = made("Old words")
			const drop = dropping(board, when)
			await Effect.gen(function* () {
				const page = yield* opened
				yield* page.click(read)
				// a key every half second for ten seconds, a write about each second
				for (let at = 1; at <= 20; at += 1) {
					yield* page.type(field, `Typed on, word ${at}`)
					yield* TestClock.adjust("500 millis")
					yield* TestHost.settle
				}
				// and a while after, for whatever the page does by itself
				for (let second = 0; second < 12; second += 1) {
					yield* TestClock.adjust("1 second")
					yield* TestHost.settle
				}
				// every word is on the board, and the page never took its own words for another's
				assert.strictEqual(
					board.issues.get("i1")?.description,
					"Typed on, word 20",
					JSON.stringify(drop.sent),
				)
				yield* page.expect(Locator.text(DESCRIPTION_MET)).toBeAbsent()
				yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
				yield* page.expect(Locator.text("Saving…")).toBeAbsent()
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(services(layer), drop.layer)),
				Effect.runPromise,
			)
		}

		it(
			"keeps every word when the board took the write and the answer was lost",
			typedThrough("after"),
		)
		it("keeps every word when the board never got the write", typedThrough("before"))
	})

	// SEEN by a tester: after the board refused a write, a reload left most of the words gone
	describe("words the board refused", () => {
		const KeptJson = Schema.fromJsonString(Schema.Struct({ text: Schema.String }))
		/** The tab's session storage, as a browser has it, for as long as `run` takes. */
		const withStorage = <A, E, R>(
			kept: Map<string, string>,
			run: Effect.Effect<A, E, R>,
		): Effect.Effect<A, E, R> =>
			Effect.acquireUseRelease(
				Effect.sync(() => {
					const had = Reflect.getOwnPropertyDescriptor(globalThis, "sessionStorage")
					Object.defineProperty(globalThis, "sessionStorage", {
						configurable: true,
						value: {
							getItem: (key: string) => kept.get(key) ?? null,
							setItem: (key: string, value: string) => void kept.set(key, value),
							removeItem: (key: string) => void kept.delete(key),
						},
					})
					return had
				}),
				() => run,
				(had) =>
					Effect.sync(() => {
						if (had === undefined) {
							Reflect.deleteProperty(globalThis, "sessionStorage")
						} else {
							Object.defineProperty(globalThis, "sessionStorage", had)
						}
					}),
			)
		const refusing = EditIssue.toLayer(
			Effect.succeed(() => Effect.fail(new Refused({ tag: "Unavailable", message: "Not now." }))),
		)

		for (const kind of ["pagehide", "beforeunload"] as const) {
			it(`does not retry a draft over newer words on ${kind}`, async () => {
				const store = new Map<string, string>()
				const original = made("Original")
				await withStorage(
					store,
					Effect.gen(function* () {
						const page = yield* opened
						yield* page.click(read)
						yield* page.type(field, "Mine")
						yield* TestClock.adjust("2 seconds")
						yield* TestHost.settle
						yield* page.expect(Locator.text("Retry")).toExist()
						yield* TestClock.adjust("1 second")
						yield* TestHost.settle
					}).pipe(Effect.scoped, Effect.provide(Layer.merge(services(original.layer), refusing))),
				).pipe(Effect.runPromise)
				const { board, layer } = made("First change")
				await withStorage(
					store,
					withClosingPage((_closing, fire) =>
						Effect.gen(function* () {
							const page = yield* opened
							yield* page.expect(field).toHaveValue("Mine")
							fire(kind)
							yield* TestHost.settle
							assert.strictEqual(board.issues.get("i1")?.description, "First change")
							page.root.send(StageMessage.OtherWrote())
							yield* TestHost.settle
							yield* page.focus(field)
							yield* page.type(field, "Revised")
							yield* page.blur(field)
							yield* TestClock.adjust("3 seconds")
							yield* TestHost.settle
							fire(kind)
							yield* TestHost.settle
							assert.deepStrictEqual(writesOf(board), [THEIRS])
							yield* page.click(Locator.text("Save mine"))
							yield* TestHost.settle
							assert.strictEqual(board.issues.get("i1")?.description, "Revised")
							assert.strictEqual(store.size, 0)
						}).pipe(Effect.scoped, Effect.provide(services(layer))),
					),
				).pipe(Effect.runPromise)
			})
		}

		for (const text of ["Mine", THEIRS]) {
			it(`clears a legacy draft containing ${text} after resolution`, async () => {
				const store = new Map([
					[`composer-draft:${BEA}:description:issue:i1`, Schema.encodeSync(KeptJson)({ text })],
				])
				const { board, layer } = made(THEIRS)
				await withStorage(
					store,
					Effect.gen(function* () {
						const page = yield* opened
						if (text !== THEIRS) {
							yield* page.expect(field).toHaveValue(text)
							yield* page.click(Locator.text("Show theirs"))
						}
						yield* TestHost.settle
						assert.strictEqual(store.size, 0)
						assert.deepStrictEqual(writesOf(board), [])
					}).pipe(Effect.scoped, Effect.provide(services(layer))),
				).pipe(Effect.runPromise)
			})
		}
		it("are kept in the tab, and come back in the field, unsaved, after a reload", async () => {
			const kept = new Map<string, string>()
			const { board, layer } = made("Old words")
			await withStorage(
				kept,
				Effect.gen(function* () {
					const page = yield* opened
					yield* page.click(read)
					yield* page.type(field, "Words the board refused")
					yield* TestClock.adjust("2 seconds")
					yield* TestHost.settle
					yield* page.expect(Locator.text("Retry")).toExist()
					assert.deepStrictEqual(
						[...kept.values()].map((value) => Schema.decodeSync(KeptJson)(value).text),
						["Words the board refused"],
					)
				}).pipe(Effect.scoped, Effect.provide(Layer.merge(services(layer), refusing))),
			).pipe(Effect.runPromise)
			assert.strictEqual(board.issues.get("i1")?.description, "Old words")
			// a reload: a new page over the same tab and the same board
			const again = made("Old words")
			await withStorage(
				kept,
				Effect.gen(function* () {
					const page = yield* opened
					yield* TestClock.adjust("1 second")
					yield* TestHost.settle
					yield* page.expect(field).toHaveValue("Words the board refused")
					yield* page.expect(Locator.text("Retry")).toExist()
					// Retry writes them, and what was kept is let go
					yield* page.click(Locator.text("Retry"))
					yield* TestHost.settle
					assert.strictEqual(again.board.issues.get("i1")?.description, "Words the board refused")
					yield* TestClock.adjust("1 second")
					yield* TestHost.settle
					assert.deepStrictEqual([...kept.keys()], [])
				}).pipe(Effect.scoped, Effect.provide(services(again.layer))),
			).pipe(Effect.runPromise)
		})
	})

	// SEEN by a tester: a tab closed 0.5 s after the last key lost the last 1.5 s of typing, as the page
	// said nothing the page could hear first (no visibility change), only pagehide or beforeunload
	describe("a page that is closed with typing not yet sent", () => {
		const WORDS = "Typed steadily, word by word, until the page is closed"
		for (const kind of ["pagehide", "beforeunload"] as const) {
			for (const answer of ["0 millis", "9 seconds"] as const) {
				it(`sends the box's words on ${kind} with no pause, over writes ${answer === "0 millis" ? "answered" : "still on their way"}`, async () => {
					const { board, layer } = made("Old words")
					const sent: Array<{ readonly to: string; readonly leaving: boolean }> = []
					const answering = EditIssue.toLayer(
						Effect.succeed(({ id, field: name, was, to }) =>
							Effect.gen(function* () {
								sent.push({ to: String(to), leaving: pageIsLeaving() })
								const key = `close:${sent.length}`
								yield* Effect.sleep(answer)
								return board.issues.edit(id, name, was, to, person(BEA, 60), key)
							}),
						),
					)
					await withClosingPage((_closing, fire) =>
						Effect.gen(function* () {
							const page = yield* opened
							yield* page.click(read)
							for (let at = 1; at <= 30; at += 1) {
								yield* page.type(field, WORDS.slice(0, at))
								yield* TestClock.adjust("130 millis")
								yield* TestHost.settle
							}
							// the last words typed, and the page is closed at once
							const before = sent.length
							yield* page.type(field, WORDS)
							fire(kind)
							yield* TestHost.settle
							assert.isAbove(sent.length, before, "a write left as the page closed")
							assert.strictEqual(sent.at(-1)?.to, WORDS)
							assert.isTrue(sent.at(-1)?.leaving, "and it was sent to outlive the page")
							yield* TestHost.settle
						}).pipe(Effect.scoped, Effect.provide(Layer.merge(services(layer), answering))),
					).pipe(Effect.runPromise)
				})
			}
		}

		it("says Saved once the last write is answered and matches the box, after typing that never paused", async () => {
			const { board, layer } = made("Old words")
			const answering = EditIssue.toLayer(
				Effect.succeed(({ id, field: name, was, to }) =>
					Effect.gen(function* () {
						yield* Effect.sleep("3 seconds")
						return board.issues.edit(id, name, was, to, person(BEA, 60), `saved:${String(to)}`)
					}),
				),
			)
			await Effect.gen(function* () {
				const page = yield* opened
				yield* page.click(read)
				for (let at = 1; at <= 60; at += 1) {
					yield* page.type(field, WORDS.slice(0, at))
					yield* TestClock.adjust("130 millis")
					yield* TestHost.settle
				}
				yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
				// one tick at a time, until the board holds the last words: then the answer is in
				for (let tick = 0; tick < 100; tick += 1) {
					if (board.issues.get("i1")?.description === WORDS.slice(0, 60)) {
						break
					}
					yield* TestClock.adjust("100 millis")
					yield* TestHost.settle
				}
				assert.strictEqual(board.issues.get("i1")?.description, WORDS.slice(0, 60))
				yield* TestHost.settle
				// answered and matching the box: said so, before it fades
				yield* page.expect(Locator.text("Saved")).toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(services(layer), answering)),
				Effect.runPromise,
			)
		})
	})

	// SEEN by a tester on a held network: a 15 s run of steady typing was kept every one to four
	// seconds, its own writes released at once were taken for another's, and "Not saved yet" stood
	// for many seconds while writes were going out
	describe("a long run of steady typing, with the board slow to answer or holding its answers", () => {
		const WORDS =
			"Typed steadily, word by word, with a key each 130 ms for fifteen seconds while the board is still saving the earlier words".slice(
				0,
				115,
			)
		/** A key each 130 ms for 15 s: the box holds one more letter each time. */
		const steadily = (page: Effect.Success<typeof opened>) =>
			Effect.gen(function* () {
				for (let at = 1; at <= 115; at += 1) {
					yield* page.type(field, WORDS.slice(0, at))
					yield* TestClock.adjust("130 millis")
					yield* TestHost.settle
				}
			})

		for (const answer of ["0 millis", "3 seconds", "9 seconds"] as const) {
			it(`sends a write at least every 1.2 s and the last words on hide when answers take ${answer}`, async () => {
				const { board, layer } = made("Old words")
				const sent: Array<{ readonly at: number; readonly to: string }> = []
				const answering = EditIssue.toLayer(
					Effect.succeed(({ id, field: name, was, to }) =>
						Effect.gen(function* () {
							sent.push({ at: yield* Clock.currentTimeMillis, to: String(to) })
							const key = `steady:${sent.length}`
							yield* Effect.sleep(answer)
							return board.issues.edit(id, name, was, to, person(BEA, 60), key)
						}),
					),
				)
				await Effect.gen(function* () {
					const page = yield* opened
					yield* page.click(read)
					yield* steadily(page)
					assert.isAbove(sent.length, 1)
					const gaps = sent.slice(1).map((write, at) => write.at - (sent[at]?.at ?? 0))
					assert.isTrue(
						gaps.every((gap) => gap <= 1200),
						`answers ${answer}: gaps ${gaps.join(" ")}`,
					)
					// the page is hidden with the last key just typed: those words go out at once
					yield* page.type(field, `${WORDS}, and the very last words`)
					yield* TestHost.setVisible(false)
					yield* TestHost.settle
					assert.strictEqual(sent.at(-1)?.to, `${WORDS}, and the very last words`)
				}).pipe(
					Effect.scoped,
					Effect.provide(Layer.merge(services(layer), answering)),
					Effect.runPromise,
				)
			})
		}

		it("says Saving while a write is on its way, never Not saved yet, and never takes its own writes for another's when the held answers all come at once", async () => {
			const { board, layer } = made("Old words")
			// every write is held until released; released together, they reach the board in the
			// opposite order to the one they were sent in
			const held: Array<{ readonly release: () => void }> = []
			// once they are released, what is sent after goes straight through
			let freed = false
			const answering = EditIssue.toLayer(
				Effect.succeed(({ id, field: name, was, to }) =>
					Effect.gen(function* () {
						if (!freed) {
							const gate = yield* Deferred.make<void>()
							held.push({ release: () => void Deferred.doneUnsafe(gate, Effect.void) })
							yield* Deferred.await(gate)
						}
						// a refusal is the board's own answer, as the page gets it from a real one
						return yield* Effect.try({
							try: () =>
								board.issues.edit(id, name, was, to, person(BEA, 60), `held:${String(to)}`),
							catch: (error) =>
								Schema.is(Refused)(error)
									? error
									: new Refused({ tag: "Unavailable", message: String(error) }),
						})
					}),
				),
			)
			await Effect.gen(function* () {
				const page = yield* opened
				yield* page.click(read)
				for (let at = 1; at <= 70; at += 1) {
					yield* page.type(field, WORDS.slice(0, at))
					yield* TestClock.adjust("130 millis")
					yield* TestHost.settle
					// nothing is said of a clash, or of a failure, while the answers are held
					yield* page.expect(Locator.text(DESCRIPTION_MET)).toBeAbsent()
					yield* page.expect(Locator.text("Someone changed this", { exact: false })).toBeAbsent()
				}
				yield* page.expect(Locator.text("Saving…")).toExist()
				yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
				// released at once, last first
				freed = true
				for (const each of held.toReversed()) {
					each.release()
				}
				for (let second = 0; second < 12; second += 1) {
					yield* TestClock.adjust("1 second")
					yield* TestHost.settle
					yield* page.expect(Locator.text("Someone changed this", { exact: false })).toBeAbsent()
					yield* page.expect(Locator.text("Couldn't save", { exact: false })).toBeAbsent()
				}
				assert.strictEqual(
					board.issues.get("i1")?.description,
					WORDS.slice(0, 70),
					`held writes: ${held.length}`,
				)
				yield* page.expect(Locator.text(DESCRIPTION_MET)).toBeAbsent()
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(services(layer), answering)),
				Effect.runPromise,
			)
		})
	})

	it("with nothing written yet, shows its field at once, and typing there edits it", async () => {
		const { board, layer } = made("")
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.expect(field).toExist()
			yield* page.expect(read).toBeAbsent()
			yield* page.focus(field)
			yield* page.type(field, "First words")
			yield* page.blur(field)
			assert.deepStrictEqual(writesOf(board), ["First words"])
			yield* page.expect(read).toHaveText(/First words/u)
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})
})

describe("a description two people have open", () => {
	it("typed in, then changed by the other: neither a pause nor leaving replaces theirs, and it says so", async () => {
		const { board, layer } = made("Old words")
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(read)
			yield* page.type(field, "Mine")
			// on their own page: this reader's field keeps the keyboard
			page.root.send(StageMessage.OtherWrote())
			yield* TestHost.settle
			yield* page.expect(Locator.text(DESCRIPTION_MET)).toExist()
			// the pause, and leaving the field, write nothing: the other's words are still kept
			yield* TestClock.adjust("2 seconds")
			yield* page.blur(field)
			assert.deepStrictEqual(writesOf(board), [THEIRS])
			yield* page.expect(kept).toHaveText(THEIRS)
			yield* page.expect(field).toHaveValue("Mine")
			// the reader chooses theirs to go in: written once, and read again
			yield* page.click(HtmlLocator.role("button", { name: "Save mine" }))
			assert.deepStrictEqual(writesOf(board), [THEIRS, "Mine"])
			yield* page.expect(kept).toHaveText("Mine")
			yield* page.expect(Locator.text(DESCRIPTION_MET)).toBeAbsent()
			yield* page.expect(read).toHaveText(/Mine/u)
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})

	// a write refused as Changed is tried again only over words this page wrote itself: the other's
	// are never written over, whatever the page sends or tries again
	it("another person writing in the middle of a run of typing is not written over, by a write or by any try again", async () => {
		const { board, layer } = made("Old words")
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(read)
			for (let at = 1; at <= 5; at += 1) {
				yield* page.type(field, `Typed on, word ${at}`)
				yield* TestClock.adjust("500 millis")
				yield* TestHost.settle
			}
			assert.isAbove(writesOf(board).length, 0)
			// the other's words land in the middle of the run, with words typed not yet sent
			yield* page.type(field, "Typed on, word 6")
			page.root.send(StageMessage.OtherWrote())
			yield* TestHost.settle
			// and typing goes on
			for (let at = 7; at <= 20; at += 1) {
				yield* page.type(field, `Typed on, word ${at}`)
				yield* TestClock.adjust("500 millis")
				yield* TestHost.settle
			}
			// and a long while after, for anything the page does by itself
			for (let second = 0; second < 30; second += 1) {
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
			}
			// theirs are still the description, and the reader is asked
			assert.strictEqual(
				board.issues.get("i1")?.description,
				THEIRS,
				JSON.stringify(writesOf(board)),
			)
			assert.strictEqual(writesOf(board).at(-1), THEIRS)
			yield* page.expect(Locator.text(DESCRIPTION_MET)).toExist()
			yield* page.expect(field).toHaveValue("Typed on, word 20")
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})

	it("another person's words that land before a write is answered are not written over by the words typed after it", async () => {
		const { board, layer } = made("Old words")
		// the board keeps each write at once, and its answer takes three seconds to come
		const answering = EditIssue.toLayer(
			Effect.succeed(({ id, field, was, to }) =>
				Effect.sync(() =>
					board.issues.edit(id, field, was, to, person(BEA, 60), `late:${String(to)}`),
				).pipe(Effect.tap(() => Effect.sleep("3 seconds"))),
			),
		)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(read)
			yield* page.type(field, "First")
			yield* TestClock.adjust("1 second")
			yield* TestHost.settle
			assert.deepStrictEqual(writesOf(board), ["First"])
			// theirs land while the answer to that is on its way
			yield* TestClock.adjust("2500 millis")
			page.root.send(StageMessage.OtherWrote())
			yield* TestHost.settle
			// the reader types on, and the answer comes in
			yield* page.type(field, "First, and more")
			yield* TestClock.adjust("500 millis")
			yield* TestHost.settle
			for (let second = 0; second < 15; second += 1) {
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
			}
			assert.strictEqual(
				board.issues.get("i1")?.description,
				THEIRS,
				JSON.stringify(writesOf(board)),
			)
			yield* page.expect(Locator.text(DESCRIPTION_MET)).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(services(layer), answering)),
			Effect.runPromise,
		)
	})

	// SEEN: back online after more than 16 seconds, the words waited on Retry though the page had
	// said they would be sent
	it("written with no connection, goes by itself once there is one, however long that took", async () => {
		const { board, layer } = made("Old words")
		const line: Line = { is: "cut" }
		const edits = Layer.fresh(EditIssue.layer).pipe(Layer.provide(overLine(line, "IssueEdit")))
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(read)
			yield* page.type(field, "Written offline")
			for (let second = 0; second < 90; second += 1) {
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
			}
			assert.deepStrictEqual(writesOf(board), [])
			yield* page.expect(HtmlLocator.role("button", { name: "Retry" })).toBeAbsent()
			line.is = "up"
			yield* TestClock.adjust("4 seconds")
			yield* TestHost.settle
			assert.deepStrictEqual(writesOf(board), ["Written offline"])
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(edits, services(layer))),
			Effect.runPromise,
		)
	})

	it("the reader can let theirs go and see the other's", async () => {
		const { board, layer } = made("Old words")
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(read)
			yield* page.type(field, "Mine")
			page.root.send(StageMessage.OtherWrote())
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Show theirs" }))
			assert.deepStrictEqual(writesOf(board), [THEIRS])
			yield* page.expect(read).toHaveText(/Words by someone else/u)
			yield* page.expect(Locator.text(DESCRIPTION_MET)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})

	it("open but not typed in: the other's words just show, and nothing is asked", async () => {
		const { board, layer } = made("Old words")
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(read)
			yield* TestHost.settle
			page.root.send(StageMessage.OtherWrote())
			yield* TestHost.settle
			yield* page.expect(field).toHaveValue(THEIRS)
			yield* page.expect(Locator.text(DESCRIPTION_MET)).toBeAbsent()
			yield* page.blur(field)
			assert.deepStrictEqual(writesOf(board), [THEIRS])
			yield* page.expect(read).toHaveText(/Words by someone else/u)
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})
})

describe("marks typed in a description with Mod+B, Mod+I and Mod+K", () => {
	// SEEN by a tester: Cmd+B and Cmd+I did nothing in the description, which is plain text while
	// the caret is in it; " beta" made italic came back plain
	it("wrap the selection, a space in front of it left outside, and the description keeps them", async () => {
		const { board, layer } = made("alpha beta gamma")
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(read)
			// " beta" selected, its space in front
			yield* page.keydown(field, "i", { meta: true, selectionStart: 5, selectionEnd: 10 })
			yield* page.expect(field).toHaveValue("alpha _beta_ gamma")
			yield* page.keydown(field, "b", { ctrl: true, selectionStart: 0, selectionEnd: 5 })
			yield* page.expect(field).toHaveValue("**alpha** _beta_ gamma")
			yield* page.blur(field)
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.deepStrictEqual(writesOf(board), ["**alpha** _beta_ gamma"])
			// drawn once left: the words marked, no stars
			yield* page.expect(Locator.tag("em")).toHaveText("beta")
			yield* page.expect(Locator.tag("strong")).toHaveText("alpha")
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})

	// SEEN by a tester: "start ", Cmd+B, "strong", Cmd+B, " tail" read "start **strong** tail****"
	// while typing, the caret before the four stars, and stars were left once read
	for (const { mark, key, pair } of [
		{ mark: "bold", key: "b", pair: "**" },
		{ mark: "italic", key: "i", pair: "_" },
	] as const) {
		it(`${mark} typed as people type it: on, words, off, more words`, async () => {
			const { board, layer } = made("")
			await Effect.gen(function* () {
				const page = yield* opened
				yield* page.focus(field)
				yield* page.type(field, "start ")
				yield* page.keydown(field, key, { meta: true, selectionStart: 6, selectionEnd: 6 })
				yield* page.expect(field).toHaveValue(`start ${pair}${pair}`)
				yield* page.type(field, `start ${pair}strong${pair}`)
				const end = `start ${pair}strong`.length
				// the second press, the caret before the closing marks: it steps out, nothing new
				yield* page.keydown(field, key, { meta: true, selectionStart: end, selectionEnd: end })
				yield* page.expect(field).toHaveValue(`start ${pair}strong${pair}`)
				yield* page.type(field, `start ${pair}strong${pair} tail`)
				yield* page.blur(field)
				yield* TestClock.adjust("2 seconds")
				yield* TestHost.settle
				assert.deepStrictEqual(writesOf(board), [`start ${pair}strong${pair} tail`])
				yield* page.expect(Locator.tag(mark === "bold" ? "strong" : "em")).toHaveText("strong")
				// drawn with no stars or strokes left over
				yield* page.expect(read).toHaveText("start strong tail")
			}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
		})

		it(`${mark} pressed, then a space before the word: the space goes outside as it is left`, async () => {
			const { board, layer } = made("")
			await Effect.gen(function* () {
				const page = yield* opened
				yield* page.focus(field)
				yield* page.type(field, "start")
				yield* page.keydown(field, key, { meta: true, selectionStart: 5, selectionEnd: 5 })
				yield* page.type(field, `start${pair} strong${pair}`)
				yield* page.blur(field)
				yield* TestClock.adjust("2 seconds")
				yield* TestHost.settle
				assert.deepStrictEqual(writesOf(board), [`start ${pair}strong${pair}`])
				yield* page.expect(Locator.tag(mark === "bold" ? "strong" : "em")).toHaveText("strong")
			}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
		})
	}

	it("make a link of the selection with Mod+K", async () => {
		const { layer } = made("see the spec")
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(read)
			yield* page.keydown(field, "k", { meta: true, selectionStart: 4, selectionEnd: 12 })
			yield* page.expect(field).toHaveValue("see [the spec]()")
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})
})

// SEEN (KIR-1392): a to-do in a description was drawn disabled, with a pointer and a tap area, and a
// press opened the markdown source; a person ticked one by typing [x] by hand
describe("a to-do in a description", () => {
	it("ticks with a press and saves that line, without opening the words", async () => {
		const { board, layer } = made("- [ ] open item\n- [x] closed item\n\nplain line")
		await Effect.gen(function* () {
			const page = yield* opened
			const boxes = Locator.inside(read, HtmlLocator.role("checkbox", { name: "Done" }))
			yield* page.expect(boxes).toHaveCount(2)
			// the one open box: the first item's
			yield* page.click(
				Locator.inside(read, HtmlLocator.role("checkbox", { name: "Done", checked: false })),
			)
			yield* TestHost.settle
			yield* page.expect(field).toBeAbsent()
			assert.deepStrictEqual(writesOf(board), ["- [x] open item\n- [x] closed item\n\nplain line"])
		}).pipe(Effect.scoped, Effect.provide(services(layer)), Effect.runPromise)
	})
})
