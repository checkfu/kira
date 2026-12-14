import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { Menu } from "effect/ui/kit"
import { describe, it } from "vitest"
import { Details, DetailsEvents, DetailsMessage, PutBackDue } from "../src/doc/Details.ts"
import type { DocListed, TextEdit } from "@kira/board/Docs"
import { Refused } from "@kira/board/Refused"
import { EditDoc, ReadDocVersion, UndoChange } from "../src/Kira.ts"
import { NONE } from "../src/PropertyPickers.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import {
	EnterAddsChoice,
	LastTriggerTakesFocusBack,
} from "../src/ui/uicontext/components/ChoicePicker.ts"

// The side of a doc's page: where the doc sits, and the edits of its text.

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
})

/** Ben's edit, then Ada's that made the text now. */
const EDITS: ReadonlyArray<TextEdit> = [
	edit({ seq: 2, by: "ada@example.com", at: 2, was: "then", now: "now" }),
	edit({}),
]

const doc = {
	id: "doc_a",
	body: "now",
	text: "One.\n\nTwo, as it is now.\n\nThree.\n",
	archived: false,
	project: null as string | null,
	projectHref: null as string | null,
	projectId: null as string | null,
	top: true,
	under: null as { label: string; href: string } | null,
	home: null as string | null,
	held: false,
}

const listed = (id: string, title: string, home: string | null = null): DocListed => ({
	id,
	kind: "doc",
	title,
	home,
	project: null,
	createdBy: "ada@example.com",
	archived: false,
	createdAt: 1,
	updatedAt: 1,
})

/** The doc itself (Spec), a doc inside it and one inside that, and two docs beside it. */
const DOCS: ReadonlyArray<DocListed> = [
	listed("doc_a", "Spec"),
	listed("doc_b", "Plan"),
	listed("doc_c", "Spec notes", "doc:doc_a"),
	listed("doc_e", "Spec details", "doc:doc_c"),
	listed("doc_d", "Roadmap"),
]

/** What a doc's answer has beyond its listing. */
const moved = { canvas: 0, body: "now", edits: 0, text: "", hidden: false }

const asked = Command.match({ onSuccess: () => null, onFailure: () => null })
const scene = (
	props: typeof doc,
	work: (s: Effect.Success<ReturnType<typeof HtmlScene.make<typeof Details>>>) => void,
) =>
	Effect.runSync(
		Effect.scoped(
			Effect.map(HtmlScene.make(Details, props), (s) =>
				// the compare dialog is in the page while closed, as a closed dialog is
				work(
					s
						.loaded("projects", [])
						.loaded("docs", DOCS)
						.loaded("edits", EDITS)
						.loaded("people", [member("ada@example.com", "Ada"), member("ben@example.com", "Ben")])
						.loaded("bots", [])
						.loaded("named", [])
						.expectMount(DialogFrame({}))
						.expectMount(EnterAddsChoice({}))
						.expectMount(LastTriggerTakesFocusBack({})),
				),
			),
		),
	)

/** The frame the revert's question opens in, around its portal: the side's other dialog has one too. */
const revertFrame = Locator.make("the revert question's frame", (root) =>
	Locator.elements(root).filter((node) =>
		(node.children ?? []).some((child) =>
			(child.attrs?.["data-dialog-portal"] ?? "").includes("revert"),
		),
	),
)

/** The digest of a doc with nothing in it: digests end in the text's length. */
const digestOfNothing = "0000000000000000-0"

const withEdits = (
	edits: ReadonlyArray<TextEdit>,
	work: (s: Effect.Success<ReturnType<typeof HtmlScene.make<typeof Details>>>) => void,
) =>
	Effect.runSync(
		Effect.scoped(
			Effect.map(HtmlScene.make(Details, { ...doc, top: false }), (s) =>
				work(
					s
						.loaded("projects", [])
						.loaded("docs", DOCS)
						.loaded("edits", edits)
						.loaded("people", [member("ada@example.com", "Ada"), member("ben@example.com", "Ben")])
						.loaded("bots", [])
						.loaded("named", [])
						.expectMount(DialogFrame({}))
						.expectMount(EnterAddsChoice({}))
						.expectMount(LastTriggerTakesFocusBack({})),
				),
			),
		),
	)

describe("a doc's details", () => {
	it("lets a doc at the top name its project", () => {
		scene(doc, (s) => {
			s.expect(Locator.text("No project")).toExist()
		})
	})

	it("shows what a doc inside another sits under, and no project picker", () => {
		const inside = {
			...doc,
			top: false,
			project: "Launch",
			projectHref: "/project/p1",
			under: { label: "Plan", href: "/doc/doc_b" },
			home: "doc:doc_b",
		}
		scene(inside, (s) => {
			s.expect(HtmlLocator.role("button", { name: "Parent: Plan" }))
				.toExist()
				.expect(HtmlLocator.role("link", { name: "Plan" }))
				.toExist()
				.expect(HtmlLocator.role("link", { name: "Launch" }))
				.toExist()
				.expect(Locator.text("No project"))
				.toBeAbsent()
		})
	})

	it("links a doc on an issue to that issue, beside the picker that moves it", () => {
		const onIssue = {
			...doc,
			top: false,
			under: { label: "KIR-7 Checkout", href: "/issue/KIR-7" },
			home: "issue:i7",
		}
		scene(onIssue, (s) => {
			s.expect(HtmlLocator.role("link", { name: "KIR-7 Checkout" }))
				.toExist()
				.expect(HtmlLocator.role("button", { name: "Parent: KIR-7 Checkout" }))
				.toExist()
		})
	})

	it("moves a doc under another: the docs offered are neither it nor the docs inside it", () => {
		scene(doc, (s) => {
			s.click(HtmlLocator.role("button", { name: "Parent: No parent" }))
				.expect(HtmlLocator.role("menuitem", { name: "Plan" }))
				.toExist()
				.expect(HtmlLocator.role("menuitem", { name: "Roadmap" }))
				.toExist()
				.expect(HtmlLocator.role("menuitem", { name: "Spec" }))
				.toBeAbsent()
				.expect(HtmlLocator.role("menuitem", { name: "Spec notes" }))
				.toBeAbsent()
				.expect(HtmlLocator.role("menuitem", { name: "Spec details" }))
				.toBeAbsent()
				// the kit's menu says what was picked; pressing its row is the menu's own business
				.childEmit(Menu, "pickers-menu", { _tag: "Picked", value: "doc:doc_b" })
				.expectExact(
					EditDoc.make({ id: "doc_a", field: "home", was: null, to: "doc:doc_b" }).pipe(asked),
				)
				.resolve(EditDoc, { ...listed("doc_a", "Spec", "doc:doc_b"), ...moved })
		})
	})

	it("moves a doc inside another back to the top level", () => {
		const inside = {
			...doc,
			top: false,
			under: { label: "Plan", href: "/doc/doc_b" },
			home: "doc:doc_b",
		}
		scene(inside, (s) => {
			s.click(HtmlLocator.role("button", { name: "Parent: Plan" }))
				.expect(HtmlLocator.role("menuitem", { name: "No parent" }))
				.toExist()
				// the kit's menu says what was picked; pressing its row is the menu's own business
				.childEmit(Menu, "pickers-menu", { _tag: "Picked", value: NONE })
				.expectExact(
					EditDoc.make({ id: "doc_a", field: "home", was: "doc:doc_b", to: null }).pipe(asked),
				)
				.resolve(EditDoc, { ...listed("doc_a", "Spec"), ...moved })
		})
	})

	it("says the board's reason when it will not take the move", () => {
		scene(doc, (s) => {
			s.click(HtmlLocator.role("button", { name: "Parent: No parent" }))
				// the kit's menu says what was picked; pressing its row is the menu's own business
				.childEmit(Menu, "pickers-menu", { _tag: "Picked", value: "doc:doc_d" })
				.expectExact(
					EditDoc.make({ id: "doc_a", field: "home", was: null, to: "doc:doc_d" }).pipe(asked),
				)
				.fail(EditDoc, new Refused({ tag: "BadInput", message: "Docs nest 5 levels at most." }))
				.expect(Locator.text("Docs nest 5 levels at most."))
				.toExist()
		})
	})

	it("lists each edit with who made it and the blocks it added and took out", () => {
		scene({ ...doc, top: false }, (s) => {
			s.expect(HtmlLocator.role("button", { name: /· Ben$/u }))
				.toExist()
				.expect(HtmlLocator.role("button", { name: /· Ada$/u }))
				.toExist()
				.expect(Locator.text("+1 −1"))
				.toExist()
		})
	})

	it("compares an edit with the text before it, and brings that text back", () => {
		scene({ ...doc, top: false }, (s) => {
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
				.emitted(DetailsEvents.PickedVersion({ text: "One.\n\nTwo.\n\nThree.\n" }))
		})
	})

	it("reverts an edit, and says what it left alone", () => {
		scene({ ...doc, top: false }, (s) => {
			s.click(HtmlLocator.role("button", { name: /Revert the edit by Ben/u }))
				.expectExact(UndoChange.make({ seq: 1 }).pipe(asked))
				.resolve(UndoChange, { type: "doc", record: "doc_a", left: 1 })
				.expectExact(PutBackDue.make({ seq: 1 }))
				.expect(Locator.text("Reverted. 1 block changed since was left as it is."))
				.toExist()
				// once Put back is gone, what was left as it is is still said
				.resolve(PutBackDue, DetailsMessage.PutBackDue({ seq: 1 }))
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
				.resolve(PutBackDue, DetailsMessage.PutBackDue({ seq: 5 }))
		})
	})

	it("asks before a revert that would leave the doc empty, and says so", () => {
		const first = [
			edit({ seq: 2, at: 2, was: digestOfNothing, now: "abc-12", added: 2, removed: 0 }),
		]
		withEdits(first, (s) => {
			s.click(HtmlLocator.role("button", { name: /Revert the edit by Ben/u }))
				.expectMount(revertFrame, DialogFrame({}))
				.expect(Locator.text("The doc is left empty. You can put it back afterwards."))
				.toExist()
				.click(HtmlLocator.role("button", { name: "Cancel" }))
		})
	})

	it("takes Put back away once its time is over", () => {
		scene({ ...doc, top: false }, (s) => {
			s.click(HtmlLocator.role("button", { name: /Revert the edit by Ben/u }))
				.expectExact(UndoChange.make({ seq: 1 }).pipe(asked))
				.resolve(UndoChange, { type: "doc", record: "doc_a", left: 0 })
				.expectExact(PutBackDue.make({ seq: 1 }))
				.expect(HtmlLocator.role("button", { name: "Put back" }))
				.toExist()
				.resolve(PutBackDue, DetailsMessage.PutBackDue({ seq: 1 }))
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
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Details, { ...doc, top: false }), (s) => {
					s.loaded("projects", [])
						.loaded("docs", DOCS)
						.loaded("edits", reverted)
						.loaded("people", [])
						.loaded("bots", [])
						.loaded("named", [])
						.expectMount(DialogFrame({}))
						.expectMount(EnterAddsChoice({}))
						.expectMount(LastTriggerTakesFocusBack({}))
						.expect(Locator.text("Reverted an edit"))
						.toExist()
						.expect(Locator.text("Reverted since"))
						.toExist()
						.expect(HtmlLocator.role("button", { name: /^Revert/u }))
						.toHaveCount(1)
				}),
			),
		)
	})

	it("compares a doc's first edit with nothing before it: one text is read, not two", () => {
		const first = [edit({ was: null })]
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Details, { ...doc, body: "then", top: false }), (s) => {
					s.loaded("projects", [])
						.loaded("docs", DOCS)
						.loaded("edits", first)
						.loaded("people", [member("ben@example.com", "Ben")])
						.loaded("bots", [])
						.loaded("named", [])
						.expectMount(DialogFrame({}))
						.expectMount(EnterAddsChoice({}))
						.expectMount(LastTriggerTakesFocusBack({}))
						.click(HtmlLocator.role("button", { name: /· Ben$/u }))
						.expectExact(ReadDocVersion.make({ id: "doc_a", digest: "then" }).pipe(asked))
						.resolve(ReadDocVersion, "One.\n\nTwo.\n")
						// nothing before it to read: the comparison is drawn at once, all of it added
						.expect(Locator.text("It added 2 and took out 0."))
						.toExist()
				}),
			),
		)
	})

	it("says one thing at a time: a failure takes the place of what a revert said", () => {
		scene({ ...doc, top: false }, (s) => {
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
				.resolve(PutBackDue, DetailsMessage.PutBackDue({ seq: 1 }))
		})
	})
})
