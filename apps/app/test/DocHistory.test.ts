import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { describe, it } from "vitest"
import { DocHistory, HistoryEvents, HistoryMessage, PutBackDue } from "../src/doc/History.ts"
import type { TextEdit } from "@kira/board/Docs"
import { Refused } from "@kira/board/Refused"
import { ReadDocVersion, UndoChange } from "../src/Kira.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"

// A doc's history, opened from its menu: the edits of its text, compared, reverted and brought back.

const edit = (more: Partial<TextEdit>): TextEdit => ({
	seq: 1,
	by: "ben@example.com",
	kind: "person",
	at: 1,
	was: "first",
	now: "then",
	added: 1,
	removed: 1,
	undoes: null,
	undone: false,
	restores: null,
	...more,
})

const member = (email: string, name: string) => ({
	email,
	name,
	joinedAt: 1,
	state: "active" as const,
	invitedBy: null,
	invitedAt: null,
	role: "member" as const,
	owner: false,
})

/** Ben's edit, then Ada's that made the text now. */
const EDITS: ReadonlyArray<TextEdit> = [
	edit({ seq: 2, by: "ada@example.com", at: 2, was: "then", now: "now" }),
	edit({}),
]

const doc = {
	id: "doc_a",
	open: true,
	body: "now",
	text: "One.\n\nTwo, as it is now.\n\nThree.\n",
	archived: false,
	held: false,
}

const asked = Command.match({ onSuccess: () => null, onFailure: () => null })

/** The frame one of its dialogs opens in, around its portal, by the dialog's key. */
const frame = (key: string) =>
	Locator.make(`the ${key} dialog's frame`, (root) =>
		Locator.elements(root).filter((node) =>
			(node.children ?? []).some((child) =>
				(child.attrs?.["data-dialog-portal"] ?? "").includes(key),
			),
		),
	)
const revertFrame = frame("revert")

/** The digest of a doc with nothing in it: digests end in the text's length. */
const digestOfNothing = "0000000000000000-0"

const withEdits = (
	edits: ReadonlyArray<TextEdit>,
	work: (s: Effect.Success<ReturnType<typeof HtmlScene.make<typeof DocHistory>>>) => void,
	props = doc,
) =>
	Effect.runSync(
		Effect.scoped(
			Effect.map(HtmlScene.make(DocHistory, props), (s) =>
				// the compare dialog is in the page while closed, as a closed dialog is
				work(
					s
						.loaded("edits", edits)
						.loaded("people", [member("ada@example.com", "Ada"), member("ben@example.com", "Ben")])
						.loaded("bots", [])
						.loaded("named", [])
						.expectMount(frame("history"), DialogFrame({}))
						.expectMount(frame("compare"), DialogFrame({})),
				),
			),
		),
	)
const scene = (work: Parameters<typeof withEdits>[1]) => withEdits(EDITS, work)

describe("a doc's history", () => {
	it("says so when its text has no edits", () => {
		withEdits([], (s) => {
			s.expect(Locator.text("No edits to its text yet.")).toExist()
		})
	})

	it("lists each edit with who made it and the blocks it added and took out", () => {
		scene((s) => {
			s.expect(HtmlLocator.role("button", { name: /· Ben$/u }))
				.toExist()
				.expect(HtmlLocator.role("button", { name: /· Ada$/u }))
				.toExist()
				.expect(Locator.text("+1 −1 blocks"))
				.toExist()
		})
	})

	it("compares an edit with the text before it, and brings that text back", () => {
		scene((s) => {
			s.click(HtmlLocator.role("button", { name: /· Ben$/u }))
				.expectExact(ReadDocVersion.make({ id: "doc_a", digest: "then" }).pipe(asked))
				.resolve(ReadDocVersion, "One.\n\nTwo, as it was.\n\nThree.\n")
				.expectExact(ReadDocVersion.make({ id: "doc_a", digest: "first" }).pipe(asked))
				.resolve(ReadDocVersion, "One.\n\nTwo.\n\nThree.\n")
				.expect(Locator.text("It added 1 and took out 1."))
				.toExist()
				.expect(Locator.text("Two, as it was."))
				.toExist()
				.click(HtmlLocator.role("button", { name: "Bring back the text before it" }))
				.expectExact(ReadDocVersion.make({ id: "doc_a", digest: "first" }).pipe(asked))
				.resolve(ReadDocVersion, "One.\n\nTwo.\n\nThree.\n")
				.emitted(HistoryEvents.PickedVersion({ text: "One.\n\nTwo.\n\nThree.\n" }))
		})
	})

	it("reverts an edit, and says what it left alone", () => {
		scene((s) => {
			s.click(HtmlLocator.role("button", { name: /Revert the edit by Ben/u }))
				.expectExact(UndoChange.make({ seq: 1 }).pipe(asked))
				.resolve(UndoChange, { type: "doc", record: "doc_a", left: 1 })
				.expectExact(PutBackDue.make({ seq: 1 }))
				.expect(Locator.text("Reverted. 1 block changed since was left as it is."))
				.toExist()
				// once Put back is gone, what was left as it is is still said
				.resolve(PutBackDue, HistoryMessage.PutBackDue({ seq: 1 }))
				.expect(Locator.text("Reverted. 1 block changed since was left as it is."))
				.toExist()
		})
	})

	// SEEN: a revert of the one edit listed took the whole doc back to empty, with no word first
	it("asks before a revert that takes back many blocks, and Cancel leaves the doc as it is", () => {
		const big = [edit({ seq: 5, at: 5, was: "abc-40", now: "def-400", added: 10, removed: 0 })]
		withEdits(big, (s) => {
			s.click(HtmlLocator.role("button", { name: /Revert the edit by Ben/u }))
				.expectMount(revertFrame, DialogFrame({}))
				.expect(HtmlLocator.role("dialog", { name: /^Take back 10 blocks by Ben from /u }))
				.toExist()
				.expect(
					Locator.text("Blocks changed since stay as they are. You can put it back afterwards."),
				)
				.toExist()
				.click(HtmlLocator.role("button", { name: "Cancel" }))
				.expect(HtmlLocator.role("dialog", { name: /^Take back/u }))
				.toBeAbsent()
				// asked again and confirmed: the revert is made, and can be put back for a while
				.click(HtmlLocator.role("button", { name: /Revert the edit by Ben/u }))
				.expectMount(revertFrame, DialogFrame({}))
				.click(HtmlLocator.role("button", { name: "Revert" }))
				.expectExact(UndoChange.make({ seq: 5 }).pipe(asked))
				.resolve(UndoChange, { type: "doc", record: "doc_a", left: 0 })
				.expectExact(PutBackDue.make({ seq: 5 }))
				.keepPending(PutBackDue)
				.expect(Locator.text("Reverted."))
				.toExist()
				// the revert is a line of its own: Put back undoes it
				.loaded("edits", [
					edit({ seq: 6, at: 6, by: "ada@example.com", undoes: 5, was: "def-400", now: "abc-40" }),
					edit({
						seq: 5,
						at: 5,
						was: "abc-40",
						now: "def-400",
						added: 10,
						removed: 0,
						undone: true,
					}),
				])
				.click(HtmlLocator.role("button", { name: "Put back" }))
				.expectHas(UndoChange.make({ seq: 6 }).pipe(asked))
				.resolve(UndoChange, { type: "doc", record: "doc_a" })
				.expect(HtmlLocator.role("button", { name: "Put back" }))
				.toBeAbsent()
				// its time running out after changes nothing
				.resolve(PutBackDue, HistoryMessage.PutBackDue({ seq: 5 }))
		})
	})

	it("asks before a revert that would leave the doc empty, and says so", () => {
		const first = [
			edit({ seq: 2, at: 2, was: digestOfNothing, now: "abc-12", added: 2, removed: 0 }),
		]
		withEdits(
			first,
			(s) => {
				s.click(HtmlLocator.role("button", { name: /Revert the edit by Ben/u }))
					.expectMount(revertFrame, DialogFrame({}))
					.expect(Locator.text("The doc is left empty. You can put it back afterwards."))
					.toExist()
					.click(HtmlLocator.role("button", { name: "Cancel" }))
			},
			{ ...doc, body: "abc-12" },
		)
	})

	// KIR-1082: reverting a doc's first edit warned "The doc is left empty" though the blocks added
	// since stayed: it looked at the text before the edit, not at what the doc holds now
	it("does not warn of an empty doc when blocks were added after the first edit", () => {
		const first = [
			edit({
				seq: 3,
				at: 3,
				by: "ada@example.com",
				was: "abc-12",
				now: "now",
				added: 1,
				removed: 0,
			}),
			edit({ seq: 2, at: 2, was: digestOfNothing, now: "abc-12", added: 1, removed: 0 }),
		]
		withEdits(first, (s) => {
			s.click(HtmlLocator.role("button", { name: /Revert the edit by Ben/u }))
				.expectExact(UndoChange.make({ seq: 2 }).pipe(asked))
				.resolve(UndoChange, { type: "doc", record: "doc_a", left: 1 })
				.expectExact(PutBackDue.make({ seq: 2 }))
				.expect(Locator.text("The doc is left empty", { exact: false }))
				.toBeAbsent()
				.resolve(PutBackDue, HistoryMessage.PutBackDue({ seq: 2 }))
		})
	})

	it("takes Put back away once its time is over", () => {
		scene((s) => {
			s.click(HtmlLocator.role("button", { name: /Revert the edit by Ben/u }))
				.expectExact(UndoChange.make({ seq: 1 }).pipe(asked))
				.resolve(UndoChange, { type: "doc", record: "doc_a", left: 0 })
				.expectExact(PutBackDue.make({ seq: 1 }))
				.expect(HtmlLocator.role("button", { name: "Put back" }))
				.toExist()
				.resolve(PutBackDue, HistoryMessage.PutBackDue({ seq: 1 }))
				.expect(HtmlLocator.role("button", { name: "Put back" }))
				.toBeAbsent()
				.expect(Locator.text("Reverted."))
				.toBeAbsent()
		})
	})

	it("offers no revert for an edit already reverted, and says so", () => {
		const reverted = [
			edit({ seq: 3, at: 3, undoes: 1, was: "then", now: "first" }),
			edit({ undone: true }),
		]
		withEdits(reverted, (s) => {
			s.expect(Locator.text("Reverted an edit"))
				.toExist()
				.expect(Locator.text("Reverted since"))
				.toExist()
				.expect(HtmlLocator.role("button", { name: /^Revert/u }))
				.toHaveCount(1)
		})
	})

	it("compares a doc's first edit with nothing before it: one text is read, not two", () => {
		const first = [edit({ was: null })]
		withEdits(
			first,
			(s) => {
				s.click(HtmlLocator.role("button", { name: /· Ben$/u }))
					.expectExact(ReadDocVersion.make({ id: "doc_a", digest: "then" }).pipe(asked))
					.resolve(ReadDocVersion, "One.\n\nTwo.\n")
					// nothing before it to read: the comparison is drawn at once, all of it added
					.expect(Locator.text("It added 2 and took out 0."))
					.toExist()
			},
			{ ...doc, body: "then" },
		)
	})

	it("says one thing at a time: a failure takes the place of what a revert said", () => {
		scene((s) => {
			s.click(HtmlLocator.role("button", { name: /Revert the edit by Ben/u }))
				.expectExact(UndoChange.make({ seq: 1 }).pipe(asked))
				.resolve(UndoChange, { type: "doc", record: "doc_a", left: 1 })
				.expectExact(PutBackDue.make({ seq: 1 }))
				.keepPending(PutBackDue)
				.expect(Locator.text("Reverted. 1 block changed since was left as it is."))
				.toExist()
				// comparing an edit whose text cannot be read: the failure is what is said now
				.click(HtmlLocator.role("button", { name: /· Ada$/u }))
				.expectHas(ReadDocVersion.make({ id: "doc_a", digest: "now" }).pipe(asked))
				.fail(ReadDocVersion, new Refused({ tag: "NotFound", message: "Gone." }))
				.expect(Locator.text("That version couldn't be read. Try again in a moment."))
				.toExist()
				.expect(Locator.text("Reverted. 1 block changed since was left as it is."))
				.toBeAbsent()
				// and the next ask takes the failure down
				.click(HtmlLocator.role("button", { name: /· Ben$/u }))
				.expectHas(ReadDocVersion.make({ id: "doc_a", digest: "then" }).pipe(asked))
				.expect(Locator.text("That version couldn't be read. Try again in a moment."))
				.toBeAbsent()
				.resolve(ReadDocVersion, "One.\n\nTwo, as it was.\n\nThree.\n")
				.expectHas(ReadDocVersion.make({ id: "doc_a", digest: "first" }).pipe(asked))
				.resolve(ReadDocVersion, "One.\n\nTwo.\n\nThree.\n")
				.resolve(PutBackDue, HistoryMessage.PutBackDue({ seq: 1 }))
		})
	})
})
