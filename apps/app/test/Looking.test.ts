import type { Definition } from "@kira/board/Automations"
import { hasRole, LOOKS_ONLY, Role } from "@kira/board/People"
import { Refused } from "@kira/board/Refused"
import { person as by } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { People } from "../src/Kira.ts"
import { LookingLine, LookingProvider } from "../src/Looking.ts"
import { WhiteboardSaver } from "../src/whiteboard/Saver.ts"
import { WhiteboardPage } from "../src/whiteboard/WhiteboardPage.ts"
import { Skills } from "../src/bots/Skills.ts"
import { NewCodeProject } from "../src/NewCodeProject.ts"
import { AutomationNewPage } from "../src/AutomationNewPage.ts"
import { AutomationPage } from "../src/AutomationPage.ts"
import { AutomationRunPage } from "../src/AutomationRunPage.ts"
import { AutomationVersionPage } from "../src/AutomationVersionPage.ts"
import { BuiltInRulesPage } from "../src/BuiltInRulesPage.ts"
import { CyclePage } from "../src/CyclePage.ts"
import { CyclesPage } from "../src/CyclesPage.ts"
import { DashboardsPage } from "../src/DashboardsPage.ts"
import { DesignPage } from "../src/design/DesignPage.ts"
import { DocPage } from "../src/DocPage.ts"
import { RowPage } from "../src/RowPage.ts"
import { TablePage } from "../src/TablePage.ts"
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
	it("offers no edits or viewer notice while the role is loading", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Shell, {})
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: "New project" })).toBeAbsent()
			yield* page.expect(Locator.text(LOOKS_ONLY)).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, People.toLayer(Effect.succeed(() => Effect.never)))),
			Effect.runPromise,
		)
	})

	it("keeps the workspace readable without offering edits when the role lookup fails", async () => {
		const { board, layer } = world()
		let online = false
		const read = () =>
			online
				? Effect.succeed(board.people.list())
				: Effect.fail(new Refused({ tag: "Unavailable", message: "Not now." }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Shell, {})
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: "New project" })).toBeAbsent()
			yield* page.expect(Locator.text("Projects")).toExist()
			yield* page.expect(Locator.text(LOOKS_ONLY)).toBeAbsent()
			yield* page
				.expect(Locator.text("Couldn't check your role. Editing is unavailable."))
				.toExist()
			online = true
			yield* page.click(HtmlLocator.role("button", { name: "Try again" }))
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: "New project" })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, People.toLayer(Effect.succeed(read)))),
			Effect.runPromise,
		)
	})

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

const BOT = `agent_${"c".repeat(32)}`

/** An automation started by hand that files an issue. */
const FILES: Definition = {
	trigger: { kind: "manual" },
	start: "file",
	steps: {
		file: { kind: "act", command: "IssueFile", input: { title: "Weekly review" }, next: null },
	},
	bot: BOT,
	budget: 100,
}

const WAY_BACK = "Restore it to change it."

/** Pages with controls that change something, and the names of some a member is offered there. */
const PAGES: Readonly<
	Record<
		typeof Which.Type,
		{
			readonly reads: string
			readonly offers: ReadonlyArray<string | RegExp>
			/** words for someone who may do what they say, and for nobody else */
			readonly says?: string
		}
	>
> = {
	issue: { reads: "Activity", offers: [/^Undo:/u, "Reply", "Reply to Bea's comment"] },
	dashboards: {
		reads: "No dashboards yet",
		offers: ["New dashboard"],
		says: "Start one with New dashboard",
	},
	cycles: { reads: "First cycle", offers: ["New cycle"] },
	cycle: { reads: "0 of 0 issues done", offers: ["Delete First cycle"] },
	docs: { reads: "Handbook", offers: ["New doc inside Handbook", "Actions for Handbook"] },
	designs: { reads: "Poster", offers: ["New design", "Actions for Poster"] },
	design: { reads: "Pages", offers: ["Add a page", "Add rectangle"] },
	whiteboard: { reads: "Launch sketch", offers: ["File", /^Rectangle/u] },
	table: {
		reads: "All rows",
		offers: ["New row", "Add a column", "Name column menu", "New view", "Paste rows"],
	},
	row: { reads: "Activity", offers: [/^Undo:/u] },
	archivedTable: { reads: "This table is archived.", offers: ["Restore"], says: WAY_BACK },
	archivedRow: { reads: "This row is archived.", offers: ["Restore"] },
	archivedDoc: { reads: "This doc is archived.", offers: ["Restore"] },
	automation: { reads: "Morning summary", offers: ["More", "Edit", "Run now", "Turn off"] },
	automationSettings: { reads: "Each run", offers: ["Change in a new draft"] },
	automationRuns: { reads: "Run 1", offers: ["Stop run 1"] },
	automationRun: { reads: "What started it", offers: ["Stop"] },
	automationVersion: {
		reads: "On: this is the version that runs.",
		offers: ["Restore as a new draft"],
	},
	codeNew: { reads: "project", offers: ["Create"] },
	automationNew: { reads: "utomation", offers: ["Save draft"] },
	builtInRules: { reads: "SLAs", offers: ["Add an SLA"] },
	labels: { reads: "Bug", offers: ["Create", "Archive Bug"] },
	skills: { reads: "Skills", offers: ["New skill", "Import"] },
}

const Which = Schema.Literals([
	"issue",
	"dashboards",
	"cycles",
	"cycle",
	"docs",
	"designs",
	"design",
	"whiteboard",
	"table",
	"row",
	"archivedTable",
	"archivedRow",
	"archivedDoc",
	"automation",
	"automationSettings",
	"automationRuns",
	"automationRun",
	"automationVersion",
	"codeNew",
	"automationNew",
	"builtInRules",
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
				case "dashboards":
					return DashboardsPage(h, { key: "page", props: { show: "dashboards" } })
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
				case "table":
					return TablePage(h, { key: "page", props: { id: "t1", layout: null } })
				case "archivedTable":
					return TablePage(h, { key: "page", props: { id: "t2", layout: null } })
				case "row":
					return RowPage(h, { key: "page", props: { id: "r1" } })
				case "archivedRow":
					return RowPage(h, { key: "page", props: { id: "r2" } })
				case "archivedDoc":
					return DocPage(h, { key: "page", props: { id: "d2", site: "https://kira.test" } })
				case "automation":
					return AutomationPage(h, { key: "page", props: { id: "a1" } })
				case "automationSettings":
					return AutomationPage(h, { key: "page", props: { id: "a1", tab: "settings" } })
				case "automationRuns":
					return AutomationPage(h, { key: "page", props: { id: "a1", tab: "runs" } })
				case "automationRun":
					return AutomationRunPage(h, { key: "page", props: { id: "a1", number: "1" } })
				case "automationVersion":
					return AutomationVersionPage(h, {
						key: "page",
						props: { id: "a1", number: "1", other: null },
					})
				case "codeNew":
					return NewCodeProject(h, { key: "page", props: {} })
				case "automationNew":
					return AutomationNewPage(h, { key: "page", props: {} })
				case "builtInRules":
					return BuiltInRulesPage(h, { key: "page" })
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
					made.messages.post(
						{ id: "m1", homeType: "issue", home: "i1", body: "On it" },
						by(BEA, 4),
						"m1",
					)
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
					for (const id of ["t1", "t2"]) {
						made.tables.create({ id, title: "Launch tasks" }, by(BEA, 3), id)
						made.tables.addField(
							id,
							{ id: `${id}_name`, name: "Name", kind: "text" },
							by(BEA, 4),
							`${id}f`,
						)
					}
					for (const id of ["r1", "r2"]) {
						made.tables.addRow(
							{ id, table: "t1", cells: { t1_name: "Write the post" } },
							by(BEA, 5),
							id,
						)
					}
					made.tables.setCells(
						"r1",
						{ t1_name: "Write the post" },
						{ t1_name: "Post it" },
						by(BEA, 6),
						"r1n",
					)
					made.tables.editRow("r2", "archived", false, true, by(BEA, 6), "r2a")
					made.tables.edit("t2", "archived", false, true, by(BEA, 6), "t2a")
					made.docs.create({ id: "d2", title: "Old plan", text: "Words.\n" }, by(BEA, 6), "d2")
					made.docs.edit("d2", "archived", false, true, by(BEA, 7), "d2a")
					made.bots.connect(BOT, "Claude", by(BEA, 2))
					made.automations.create({ id: "a1", title: "Morning summary" }, by(BEA, 3), "a1")
					const first = made.automations.saveDraft("a1", 0, FILES, by(BEA, 4), "a1d")
					made.automations.turnOn("a1", 1, first.digest, {}, by(BEA, 5), "a1on")
					made.automations.admit(
						"a1",
						{ key: "by:1", cause: { kind: "manual" }, outside: false },
						6,
					)
					made.automations.saveDraft("a1", 1, { ...FILES, budget: 200 }, by(BEA, 7), "a1e")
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
					const { says } = PAGES[which]
					if (says !== undefined) {
						const said = page.expect(Locator.text(says, { exact: false }))
						yield* role === "member" ? said.toExist() : said.toBeAbsent()
					}
				}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
			})
		}
	}
})
