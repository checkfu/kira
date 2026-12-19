import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { Menu } from "effect/ui/kit"
import { describe, it } from "vitest"
import { Details } from "../src/doc/Details.ts"
import type { DocListed } from "@kira/board/Docs"
import { Refused } from "@kira/board/Refused"
import { EditDoc } from "../src/Kira.ts"
import { NONE } from "../src/PropertyPickers.ts"
import { iconPaths } from "../src/ui/uicontext/components/icons/paths.ts"
import {
	EnterAddsChoice,
	LastTriggerTakesFocusBack,
} from "../src/ui/uicontext/components/ChoicePicker.ts"

// The side of a doc's page: where the doc sits, and moving it.

const doc = {
	id: "doc_a",
	archived: false,
	project: null as string | null,
	projectHref: null as string | null,
	projectId: null as string | null,
	top: true,
	under: null as { label: string; href: string } | null,
	home: null as string | null,
}

const listed = (id: string, title: string, home: string | null = null): DocListed => ({
	id,
	kind: "doc",
	title,
	home,
	project: null,
	icon: null,
	cover: null,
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
const moved = {
	canvas: 0,
	body: "now",
	edits: 0,
	text: "",
	hidden: false,
	layout: { wide: false, small: false },
}

const asked = Command.match({ onSuccess: () => null, onFailure: () => null })
const scene = (
	props: typeof doc,
	work: (s: Effect.Success<ReturnType<typeof HtmlScene.make<typeof Details>>>) => void,
) =>
	Effect.runSync(
		Effect.scoped(
			Effect.map(HtmlScene.make(Details, props), (s) =>
				work(
					s
						.loaded("projects", [])
						.loaded("docs", DOCS)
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
				.expect(HtmlLocator.role("link", { name: "Launch" }))
				.toExist()
				.expect(Locator.text("No project"))
				.toBeAbsent()
		})
	})

	// KIR-1040: the issue was named twice, the picker's row with a doc's icon; the trail links it
	it("names a doc's issue once, as the picker that moves it, with an issue's icon", () => {
		const onIssue = {
			...doc,
			top: false,
			under: { label: "KIR-7 Checkout", href: "/issue/KIR-7" },
			home: "issue:i7",
		}
		scene(onIssue, (s) => {
			s.expect(HtmlLocator.role("link", { name: "KIR-7 Checkout" }))
				.toBeAbsent()
				.expect(HtmlLocator.role("button", { name: "Parent: KIR-7 Checkout" }))
				.toExist()
				.expect(Locator.text("KIR-7 Checkout"))
				.toHaveCount(1)
				.expect(Locator.attr("d", iconPaths.issues))
				.toExist()
				.expect(Locator.attr("d", iconPaths.doc))
				.toBeAbsent()
		})
	})

	it("moves a doc under another: the docs offered are neither it nor the docs inside it", () => {
		scene(doc, (s) => {
			s.click(HtmlLocator.role("button", { name: "No parent" }))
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
			s.click(HtmlLocator.role("button", { name: "No parent" }))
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
})
