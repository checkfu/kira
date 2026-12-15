import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ISSUE_PAGE_KEYS } from "../src/issue/Keys.ts"
import { keysFor } from "../src/KeysList.ts"
import { KeysSheet } from "../src/KeysSheet.ts"
import { IN_SEARCH } from "../src/Search.ts"
import { AppShell, SHELL_KEYS } from "../src/ui/uicontext/components/AppShell.ts"
import { appShellLabels } from "../src/ui/uicontext/components/locale/en/appShell.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import type { KeymapEntry } from "../src/ui/uicontext/components/RecordKeys.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// One list of keys: the sheet ? opens reads the shell's keys and the issue page's from the tables
// they are bound from, so a key bound there and missing here fails below.

/** Every sheet the app opens: a page with keys of its own, and one without. */
const PAGES = ["issues", "inbox", "table", "design", "whiteboard", "doc", "Settings"] as const

const Sheet = Html.component({
	name: "Sheet",
	model: Schema.Struct({}),
	message: StageMessage,
	props: Schema.Struct({ page: Schema.String }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () => KeysSheet(h, { key: "keys", props: { page: h.props.page } }),
		}),
})

// the app's frame with the sheet in it, as the app mounts them
const Framed = Html.component({
	name: "Framed",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				AppShell(h, {
					key: "shell",
					props: { label: "Workspace", title: "App" },
					onEmit: {},
					slots: {
						sidebar: h.nav.attrs({ "aria-label": "The list" }).children("list"),
						main: KeysSheet(h, { key: "keys", props: { page: "issues" } }),
					},
				}),
		}),
})

/** The entries of a sheet's part, by its heading. */
const part = (page: string, heading: string): ReadonlyArray<KeymapEntry> =>
	keysFor(page).find((each) => each.heading === heading)?.entries ?? []

/** What the sheet says a key does, in a part. */
const does = (entries: ReadonlyArray<KeymapEntry>, key: string) =>
	entries.find((entry) => entry.keys.includes(key))?.does

const SHEET = HtmlLocator.role("dialog", { name: "Keyboard shortcuts" })

describe("the keys sheet", () => {
	it("lists every key the frame binds, on every page, from the frame's own table", async () => {
		const { layer } = world()
		for (const page of PAGES) {
			const entries = keysFor(page).flatMap((each) => each.entries)
			for (const row of SHELL_KEYS) {
				for (const key of row.keys) {
					assert.isDefined(
						entries.find((entry) => entry.keys.includes(key)),
						`${key} (${appShellLabels[row.label]}) is bound by the frame but not listed on ${page}`,
					)
				}
			}
			await Effect.gen(function* () {
				const sheet = yield* HtmlPlay.make(Sheet, { page })
				yield* sheet.press("?")
				yield* TestHost.settle
				yield* sheet.expect(SHEET).toExist()
				// a design takes the side panel's key for its own panels, and says so in its own words
				for (const row of SHELL_KEYS.filter(
					(each) => !(page === "design" && each.shortcut === "panel"),
				)) {
					yield* sheet.expect(Locator.text(appShellLabels[row.label])).toExist()
				}
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		}
		// seven sheets drawn in turn
	}, 30_000)

	it("lists every key an issue's page binds, from the page's own table", async () => {
		const { layer } = world()
		const onAnIssue = part("issues", "On an issue")
		for (const row of ISSUE_PAGE_KEYS) {
			assert.strictEqual(does(onAnIssue, row.key), row.does, `${row.key} on an issue`)
		}
		await Effect.gen(function* () {
			const sheet = yield* HtmlPlay.make(Sheet, { page: "issues" })
			yield* sheet.press("?")
			yield* TestHost.settle
			for (const row of ISSUE_PAGE_KEYS) {
				yield* sheet.expect(Locator.text(row.does)).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says what ⌘B does outside an editor and inside one, and the editors' ⌘I and ⌘K", () => {
		const anywhere = part("issues", "Anywhere")
		assert.match(does(anywhere, "mod+b") ?? "", /sidebar/u)
		assert.match(does(anywhere, "mod+k") ?? "", /^Search/u)
		const description = part("issues", "In a description")
		assert.strictEqual(does(description, "mod+b"), "Bold")
		assert.strictEqual(does(description, "mod+i"), "Italic")
		assert.match(does(description, "mod+k") ?? "", /link/iu)
		const doc = part("doc", "In a doc")
		assert.strictEqual(does(doc, "mod+b"), "Bold")
		assert.strictEqual(does(doc, "mod+i"), "Italic")
		assert.match(does(doc, "mod+k") ?? "", /link/iu)
		// a page with no editor says no editor's keys
		assert.deepStrictEqual(part("Settings", "In a description"), [])
	})

	it("lists Search's own keys on every page, from the table Search moves by", () => {
		for (const page of PAGES) {
			const inSearch = part(page, "In Search")
			for (const entry of IN_SEARCH) {
				assert.deepStrictEqual(does(inSearch, entry.keys[0] ?? ""), entry.does, page)
			}
			for (const key of ["arrowdown", "arrowup", "home", "end", "enter"]) {
				assert.isDefined(does(inSearch, key), `${key} in Search on ${page}`)
			}
		}
	})
})

describe("one list, from ? or ⌘/", () => {
	it("⌘/ opens the same sheet ? does, and the frame draws none of its own", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Framed, {})
			yield* page.expect(SHEET).toBeAbsent()
			yield* page.press("/", { code: "Slash", meta: true })
			yield* TestHost.settle
			const sheets = page.root.all(SHEET)
			assert.strictEqual(sheets.length, 1)
			// the page's sheet, in its parts: not a list of the frame's keys alone
			yield* page.expect(HtmlLocator.role("heading", { name: "In an issue list" })).toExist()
			yield* page.expect(Locator.text(appShellLabels["appShell.showOrHideTheSidebar"])).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
