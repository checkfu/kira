import { hasRole, LOOKS_ONLY, Role } from "@kira/board/People"
import { person as by } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { LookingLine, LookingProvider } from "../src/Looking.ts"
import { WhiteboardSaver } from "../src/whiteboard/Saver.ts"
import { WhiteboardPage } from "../src/whiteboard/WhiteboardPage.ts"
import { Skills } from "../src/bots/Skills.ts"
import { CyclePage } from "../src/CyclePage.ts"
import { CyclesPage } from "../src/CyclesPage.ts"
import { DesignPage } from "../src/design/DesignPage.ts"
import { DocsSidebar } from "../src/DocsSidebar.ts"
import { IssuePage } from "../src/IssuePage.ts"
import { ProjectsPage } from "../src/ProjectsPage.ts"
import { Labels } from "../src/settings/Labels.ts"
import { NowProvider } from "../src/Now.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { withOutside } from "./outside.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, world } from "./world.ts"

// What a viewer is shown: the line above every page, and no way to start what the board would refuse.

const CY = "cy@example.com"

const Shell = Html.component({
	name: "LookingShell",
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ None: {} }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		ToastProvider(h, {
			props: {},
			view: () =>
				LookingProvider(h, {
					key: "looking",
					view: () =>
						h.div.children(
							LookingLine(h, { key: "line" }),
							ProjectsPage(h, { key: "projects", props: { layout: "list", zoom: "month" } }),
						),
				}),
		}),
})

describe("what someone who may only look is shown", () => {
	for (const role of Role.literals) {
		it(`${role}: ${hasRole(role, "member") ? "makes a project" : "is told why, and offered none"}`, async () => {
			const { board, layer } = world((made) => made.people.join(CY, "Cy", by(CY, 2), true))
			board.people.setRole(CY, "owner", by(BEA, 3))
			board.people.setRole(BEA, role, by(CY, 4))
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Shell, {})
				yield* TestHost.settle
				const line = page.expect(Locator.text(LOOKS_ONLY))
				const make = page.expect(HtmlLocator.role("button", { name: "New project" }))
				if (hasRole(role, "member")) {
					yield* line.toBeAbsent()
					yield* make.toExist()
				} else {
					yield* line.toExist()
					yield* make.toBeAbsent()
				}
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})
	}
})

/** Pages with controls that change something, and the names of some a member is offered there. */
const PAGES = {
	issue: { reads: "Activity", offers: [/^Undo:/u] },
	cycles: { reads: "First cycle", offers: ["New cycle"] },
	cycle: { reads: "0 of 0 issues done", offers: ["Delete First cycle"] },
	docs: { reads: "Handbook", offers: ["New doc inside Handbook", "Actions for Handbook"] },
	designs: { reads: "Poster", offers: ["New design", "Actions for Poster"] },
	design: { reads: "Pages", offers: ["Add a page", "Add rectangle"] },
	whiteboard: { reads: "Launch sketch", offers: ["File", /^Rectangle/u] },
	labels: { reads: "Bug", offers: ["Create", "Archive Bug"] },
	skills: { reads: "Skills", offers: ["New skill", "Import"] },
} satisfies Readonly<
	Record<string, { readonly reads: string; readonly offers: ReadonlyArray<string | RegExp> }>
>
const Which = Schema.Literals([
	"issue",
	"cycles",
	"cycle",
	"docs",
	"designs",
	"design",
	"whiteboard",
	"labels",
	"skills",
])

const Shown = Html.component({
	name: "LookingShown",
	props: Schema.Struct({ which: Which }),
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ None: {} }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const page = () => {
			switch (h.props.which) {
				case "issue":
					return IssuePage(h, { key: "page", props: { number: 1 } })
				case "cycles":
					return CyclesPage(h, { key: "page" })
				case "cycle":
					return CyclePage(h, { key: "page", props: { id: "y1" } })
				case "docs":
					return DocsSidebar(h, { key: "page", props: { kind: "doc", current: null } })
				case "designs":
					return DocsSidebar(h, { key: "page", props: { kind: "design", current: null } })
				case "design":
					return DesignPage(h, { key: "page", props: { id: "g1" } })
				case "whiteboard":
					return WhiteboardSaver(h, {
						key: "saver",
						open: "w1",
						children: WhiteboardPage(h, { key: "page", props: { id: "w1" } }),
					})
				case "labels":
					return Labels(h, { key: "page" })
				case "skills":
					return Skills(h, { key: "page", props: {} })
			}
		}
		return LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () =>
								LookingProvider(h, { key: "looking", view: () => h.div.children(page()) }),
						}),
				}),
		})
	},
})

describe("a page's own controls", () => {
	for (const which of Which.literals) {
		for (const role of ["member", "viewer"] as const) {
			it(`${which}, ${role}: ${role === "member" ? "are offered" : "are left out, and the page still reads"}`, async () => {
				const { board, layer } = world((made) => {
					made.people.join(CY, "Cy", by(CY, 2), true)
					made.issues.file({ id: "i1", title: "Fix the login" }, by(BEA, 3), "i1")
					made.issues.edit("i1", "priority", "none", "high", by(BEA, 4), "i1p")
					made.cycles.create(
						{ id: "y1", name: "First cycle", start: 19_700_101, end: 19_700_102 },
						by(BEA, 5),
						"y1",
					)
					made.docs.create({ id: "d1", title: "Handbook", text: "Words.\n" }, by(BEA, 6), "d1")
					made.docs.create({ id: "g1", kind: "design", title: "Poster" }, by(BEA, 7), "g1")
					made.docs.create(
						{ id: "w1", kind: "whiteboard", title: "Launch sketch" },
						by(BEA, 7),
						"w1",
					)
					made.labels.create({ id: "l1", name: "Bug", color: "red" }, by(BEA, 8), "l1")
				})
				board.people.setRole(CY, "owner", by(BEA, 9))
				board.people.setRole(BEA, role, by(CY, 10))
				await Effect.gen(function* () {
					const page = yield* HtmlPlay.make(Shown, { which })
					yield* TestHost.settle
					yield* page.expect(Locator.text(PAGES[which].reads, { exact: false })).toExist()
					for (const name of PAGES[which].offers) {
						const offered = page.expect(HtmlLocator.role("button", { name }))
						yield* role === "member" ? offered.toExist() : offered.toBeAbsent()
					}
				}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
			})
		}
	}
})
