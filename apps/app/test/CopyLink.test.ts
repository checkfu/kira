import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { DocPage } from "../src/DocPage.ts"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { ProjectPage } from "../src/ProjectPage.ts"
import { TablePage } from "../src/TablePage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on live: a doc's Copy link turned into a tick and "Copied", where an issue's said "Copied
// the link to KIR-238" in a toast. Every record's Copy link is one button that says it one way.

const SITE = "https://kira.test"

const Which = Schema.Literals(["issue", "project", "doc", "table"])

const ThePage = Html.component({
	name: "ThePage",
	props: Schema.Struct({ of: Which }),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const page = () => {
			switch (h.props.of) {
				case "issue":
					return IssuePage(h, { key: "page", props: { number: 1 } })
				case "project":
					return ProjectPage(h, { key: "page", props: { id: "p1" } })
				case "doc":
					return DocPage(h, { key: "page", props: { id: "d1", site: SITE } })
				case "table":
					return TablePage(h, { key: "page", props: { id: "t1", layout: null } })
			}
		}
		return LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () => NowProvider(h, { key: "now", view: () => Toaster(h, { children: [page()] }) }),
		})
	},
})

describe("Copy link in a record's bar", () => {
	const copied: Array<string> = []
	let refuses = false
	beforeEach(() => {
		copied.length = 0
		refuses = false
		vi.stubGlobal("location", new URL(`${SITE}/`))
		vi.stubGlobal("navigator", {
			platform: "MacIntel",
			userAgent: "",
			clipboard: {
				writeText: (text: string) => {
					copied.push(text)
					return refuses ? Promise.reject(new Error("no")) : Promise.resolve()
				},
			},
		})
	})
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	/** Presses the button on one record's page, and reads what the page then says. */
	const pressed = (of: typeof Which.Type, says: string) => {
		const { layer } = world((board) => {
			board.issues.file({ id: "i1", title: "Login breaks" }, person(BEA, 2), "i1")
			board.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "p1")
			board.docs.create({ id: "d1", title: "Plan", text: "Words.\n" }, person(BEA, 2), "d1")
			board.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "t1")
		})
		return Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, { of })
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: `Copy ${of} link` }))
			yield* TestHost.settle
			yield* page.expect(Locator.text(says)).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	}

	for (const [of, name, path] of [
		["issue", "KIR-1", "/issue/KIR-1/login-breaks"],
		["project", "Web", "/project/p1"],
		["doc", "Plan", "/doc/d1"],
		["table", "Launch tasks", "/table/t1"],
	] as const) {
		it(`copies the whole address of ${of === "issue" ? "an" : "a"} ${of} and says whose link it is`, async () => {
			await pressed(of, `Copied the link to ${name}`)
			assert.deepStrictEqual(copied, [`${SITE}${path}`])
		}, 30_000)
	}

	it("says so when the browser would not copy", async () => {
		refuses = true
		await pressed("doc", "Couldn't copy to the clipboard")
	}, 30_000)
})
