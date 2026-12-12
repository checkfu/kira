import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { describe, it } from "vitest"
import { Details, DetailsEvents } from "../src/doc/Details.ts"
import type { TextEdit } from "@kira/board/Docs"
import { ReadDocVersion, UndoChange } from "../src/Kira.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { EnterAddsChoice } from "../src/ui/uicontext/components/ChoicePicker.ts"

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
	held: false,
}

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
						.loaded("edits", EDITS)
						.loaded("people", [member("ada@example.com", "Ada"), member("ben@example.com", "Ben")])
						.loaded("bots", [])
						.loaded("named", [])
						.expectMount(DialogFrame({})),
				),
			),
		),
	)

describe("a doc's details", () => {
	it("lets a doc at the top name its project", () => {
		scene(doc, (s) => {
			s.expectMount(EnterAddsChoice({})).expect(Locator.text("No project")).toExist()
		})
	})

	it("shows what a doc inside another sits under, and no picker", () => {
		const inside = {
			...doc,
			top: false,
			project: "Launch",
			projectHref: "/project/p1",
			under: { label: "Plan", href: "/doc/doc_b" },
		}
		scene(inside, (s) => {
			s.expect(HtmlLocator.role("link", { name: "Plan" }))
				.toExist()
				.expect(HtmlLocator.role("link", { name: "Launch" }))
				.toExist()
				.expect(Locator.text("No project"))
				.toBeAbsent()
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
				.expect(Locator.text("Reverted. 1 block changed since was left as it is."))
				.toExist()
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
						.loaded("edits", reverted)
						.loaded("people", [])
						.loaded("bots", [])
						.loaded("named", [])
						.expectMount(DialogFrame({}))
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
})
