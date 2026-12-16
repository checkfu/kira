import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, describe, it, vi } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { IN_A_LIST, ON_AN_ISSUE } from "../src/KeysList.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in a walk of the issue list and an issue at 1440: the issue's link, its ID and its git branch
// name were copied only from menus: the page's ⋯ menu, or the Actions palette on one row. Each has a
// key, on the list's focused row and on the issue's page, and the keys sheet lists them.

const ThePage = Html.component({
	name: "ThePage",
	props: Schema.Struct({ page: Schema.Literals(["issue", "list"]) }),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						Toaster(h, {
							children: [
								h.nav.children(h.a.attrs({ href: "/inbox" }).children("Inbox")),
								h.props.page === "issue"
									? IssuePage(h, { key: "page", props: { number: 1 } })
									: IssuesPage(h, {
											key: "page",
											props: { project: null, list: "all", layout: "list" },
										}),
							],
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		board.issues.file({ id: "issue_a", title: "Fix the login!" }, person(BEA, 2), "k1")
	})

/** What the browser's clipboard was given, in order. */
const written: Array<string> = []
const clipboard = () => {
	vi.stubGlobal("navigator", {
		clipboard: {
			writeText: (text: string) => {
				written.push(text)
				return Promise.resolve()
			},
		},
	})
	vi.stubGlobal("location", { origin: "http://kira.test", pathname: "/", search: "" })
}

afterEach(() => {
	written.length = 0
	vi.unstubAllGlobals()
})

const chord = (key: string) => ({ key, details: { meta: true, shift: true } })
const COPIES = [
	{ key: "U", words: "link", text: /^http:\/\/kira\.test\/issue\/KIR-1\// },
	{ key: "I", words: "ID", text: /^KIR-1$/ },
	{ key: "B", words: "git branch name", text: /^kir-1-fix-the-login$/ },
] as const

describe("the copy keys", () => {
	for (const copy of COPIES) {
		it(`⌘⇧${copy.key} copies the issue's ${copy.words} from its page`, async () => {
			const { layer } = seeded()
			clipboard()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(ThePage, { page: "issue" })
				yield* page.expect(Locator.text("Fix the login!")).toExist()
				yield* page.focus(HtmlLocator.role("link", { name: "Inbox" }))
				yield* page.press(chord(copy.key).key, chord(copy.key).details)
				yield* TestHost.settle
				assert.strictEqual(written.length, 1)
				assert.match(written[0] ?? "", copy.text)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})

		it(`⌘⇧${copy.key} copies the focused row's ${copy.words} in the list`, async () => {
			const { layer } = seeded()
			clipboard()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(ThePage, { page: "list" })
				yield* page.expect(Locator.text("Fix the login!")).toExist()
				yield* page.focus(HtmlLocator.role("link", { name: "Inbox" }))
				yield* page.press("j")
				yield* TestHost.settle
				yield* page.press(chord(copy.key).key, chord(copy.key).details)
				yield* TestHost.settle
				assert.strictEqual(written.length, 1)
				assert.match(written[0] ?? "", copy.text)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})
	}
})

describe("the keys sheet", () => {
	it("lists the copy keys for an issue's page and for a list", () => {
		for (const sheet of [IN_A_LIST, ON_AN_ISSUE]) {
			assert.deepStrictEqual(
				sheet
					.filter((entry) => entry.does.startsWith("Copy the issue's"))
					.map((entry) => entry.keys),
				[["mod+shift+u"], ["mod+shift+i"], ["mod+shift+b"]],
			)
		}
	})
})
