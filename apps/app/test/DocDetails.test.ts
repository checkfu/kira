import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { describe, it } from "vitest"
import { Details, DetailsEvents } from "../src/doc/Details.ts"
import { ReadDocVersion } from "../src/Kira.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { EnterAddsChoice } from "../src/ui/uicontext/components/ChoicePicker.ts"

// The side of a doc's page: where the doc sits, and its earlier versions.

const doc = {
	id: "doc_a",
	body: "now",
	text: "One.\n\nTwo, as it is now.\n\nThree.\n",
	archived: false,
	versions: [
		{ digest: "now", by: "Ada", at: 2 },
		{ digest: "then", by: "Ben", at: 1 },
	],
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
				work(s.loaded("projects", []).expectMount(DialogFrame({}))),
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

	it("reads an earlier version when it is brought back", () => {
		scene({ ...doc, top: false }, (s) => {
			s.expect(Locator.text("Ben"))
				.toExist()
				.click(HtmlLocator.role("button", { name: "Bring back" }))
				.expectExact(ReadDocVersion.make({ id: "doc_a", digest: "then" }).pipe(asked))
				.resolve(ReadDocVersion, "The earlier words.")
				.emitted(DetailsEvents.PickedVersion({ text: "The earlier words." }))
		})
	})

	it("brings nothing back while the text is on its way", () => {
		scene({ ...doc, top: false, held: true }, (s) => {
			s.click(HtmlLocator.role("button", { name: "Bring back" })).expectNone()
		})
	})

	it("compares an earlier version with the text now, and brings it back from there", () => {
		scene({ ...doc, top: false }, (s) => {
			s.click(HtmlLocator.role("button", { name: /Ben/u }))
				.expectExact(ReadDocVersion.make({ id: "doc_a", digest: "then" }).pipe(asked))
				.resolve(ReadDocVersion, "One.\n\nTwo, as it was.\n\nThree.\n")
				.expect(Locator.text("Compared with the text now: 1 only in this version, 1 added since."))
				.toExist()
				.expect(Locator.text("Two, as it was."))
				.toExist()
				.expect(Locator.text("Two, as it is now."))
				.toExist()
				.expect(Locator.text("1 block the same"))
				.toExist()
		})
	})
})
