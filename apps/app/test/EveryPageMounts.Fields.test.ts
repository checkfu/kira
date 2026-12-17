import { Effect } from "effect"
import { HtmlLocator } from "effect/ui/html/testing"
import type { HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import type { Step } from "./everyPage.ts"
import {
	firstOf,
	press,
	region,
	run,
	textFields,
	theOne,
	overlays,
	openOver,
	typeShortcutsIn,
	opened,
	BOT,
	appLayer,
	main,
	stubTheBrowser,
} from "./everyPage.ts"

// The shortcut keys in a form opened to write in, and where its caret lands, in the whole app as the
// browser gets it (everyPage.ts). Each page's own keys are in EveryPageMounts.<group>.test.ts.
stubTheBrowser()

/**
 * The actions that open a field or a dialog to write in, and who fixes each where the caret does
 * not land in it today: the test is marked failing until the fix flips it.
 */
const OPENS: ReadonlyArray<
	readonly [name: string, at: string, steps: ReadonlyArray<Step>, fails?: string]
> = [
	["New issue", "/", [press("New issue", main)]],
	["New project", "/projects", [press("New project", main)]],
	["New channel", "/chat", [press("Show chat"), press("New channel")]],
	["New message", "/chat", [press("Show chat"), press("New message")]],
	["New bot", "/bots/yours", [press("New bot")]],
	["a bot's instructions, Change", `/bots/yours/${BOT}`, [press("Change", region("Instructions"))]],
	[
		"a column's Rename",
		"/table/t1",
		[
			press("Name column menu", main),
			press("Rename column", HtmlLocator.role("dialog", { name: "Name column" })),
		],
	],
	["a table's new column", "/table/t1", [press("Add a column", main)]],
	// a channel's Details is not here: a panel of settings, not a form to fill
]

describe("in every text field, the shortcut keys type themselves and do nothing else", () => {
	it("sees a shortcut when one runs: c with no field focused opens New issue", async () => {
		await Effect.gen(function* () {
			const page = yield* opened
			const before = openOver(page.root.container)
			yield* page.press("c")
			assert.strictEqual(openOver(page.root.container), before + 1)
		}).pipe(Effect.scoped, Effect.provide(appLayer("/")), Effect.runPromise)
	})

	it("sees a shortcut typed in a field: c, typed in a field that does not stop it, opens New issue", async () => {
		await Effect.gen(function* () {
			const page = yield* opened
			// a field that says it is not editable, which is how the page's keys tell typing apart
			yield* page.focus(HtmlLocator.role("textbox", { name: "Description" }).pipe(firstOf))
			const before = openOver(page.root.container)
			yield* page.press("c", { editable: false })
			assert.strictEqual(openOver(page.root.container), before + 1)
		}).pipe(Effect.scoped, Effect.provide(appLayer("/issue/KIR-1")), Effect.runPromise)
	})

	it("Search, opened with its key", async () => {
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.press("k", { code: "KeyK", meta: true })
			assert.deepStrictEqual(yield* typeShortcutsIn(page), [])
		}).pipe(Effect.scoped, Effect.provide(appLayer("/")), Effect.runPromise)
	})

	// a form's own boxes, once it is open: New issue's title, a column's name, a bot's instructions
	for (const [name, at, steps] of OPENS) {
		it(`${name}, opened, at ${at}`, async () => {
			await Effect.gen(function* () {
				const page = yield* opened
				for (const each of steps) {
					yield* run(page, each)
				}
				yield* TestHost.settle
				assert.deepStrictEqual(yield* typeShortcutsIn(page), [])
			}).pipe(Effect.scoped, Effect.provide(appLayer(at)), Effect.runPromise)
		})
	}
})

/** The text field with the caret, if one has it. */
const caretIn = <Model, Msg, Events, Props>(page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>) =>
	Effect.gen(function* () {
		for (const node of textFields(page.root.container)) {
			const has = yield* Effect.exit(page.expect(theOne(node, "a field")).toBeFocused())
			if (has._tag === "Success") {
				return node
			}
		}
		return undefined
	})

describe("a form opened to write in has the caret in its first field", () => {
	for (const [name, at, steps, owner] of OPENS) {
		const test = owner === undefined ? it : it.fails
		test(`${name} at ${at}${owner === undefined ? "" : ` (fails today: ${owner})`}`, async () => {
			await Effect.gen(function* () {
				const page = yield* opened
				const root = page.root.container
				const before = new Set(overlays(root))
				for (const each of steps) {
					yield* run(page, each)
				}
				yield* TestHost.settle
				const opening = overlays(root).filter((node) => !before.has(node))
				// a dialog the browser shows puts the caret in its field marked autofocus; a form
				// drawn in place has to move the caret there itself
				const caret =
					opening
						.flatMap((each) => textFields(each))
						.find((node) => node.attrs["autofocus"] !== undefined) ?? (yield* caretIn(page))
				assert.isDefined(
					caret,
					opening.length > 0
						? `${name}: no field in what opened (${opening.map((each) => HtmlLocator.nameOf(root, each)).join(", ")}) takes the caret`
						: `${name}: the caret is in no text field`,
				)
			}).pipe(Effect.scoped, Effect.provide(appLayer(at)), Effect.runPromise)
		})
	}
})
