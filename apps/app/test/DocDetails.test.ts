import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { describe, it } from "vitest"
import { Details, DetailsEvents } from "../src/doc/Details.ts"
import { ReadDocVersion } from "../src/Kira.ts"
import { EnterAddsChoice } from "../src/ui/uicontext/components/ChoicePicker.ts"

// The side of a doc's page: where the doc sits, and its earlier versions.

const doc = {
	id: "doc_a",
	body: "now",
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
			Effect.map(HtmlScene.make(Details, props), (s) => work(s.loaded("projects", []))),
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
})
