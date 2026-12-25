import { readFileSync } from "node:fs"
import { shownOf } from "@kira/board/Approvals"
import { dayOf, person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ApprovalCards } from "../src/ApprovalCards.ts"
import { changesSinceHref } from "../src/routes.ts"
import { buttonStyle } from "../src/ui/uicontext/components/Button.ts"
import { sx } from "../src/ui/uicontext/components/Sx.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in a look audit: the inbox's approval cards ran past the page's right edge, were the one
// outlined card stack in the product, answered with a wide filled Approve bar, and hid what will
// run behind a native disclosure triangle. In the inbox they are now rows of the list the notices
// under them are: no outline, never wider than the list, Approve and Deny small at the row's end,
// and Details a button that says whether it is open.

const CLAUDE = `agent_${"c".repeat(32)}`

/** The inbox's cards, under the toasts the app puts above every page. */
const TheCards = Html.component({
	name: "TheCards",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		ToastProvider(h, {
			props: {},
			view: () => ApprovalCards(h, { key: "cards", props: { whenNone: null } }),
		}),
})

/** A board whose bot, acting for Bea, holds a new issue for a person's yes. */
const held = () =>
	world((board) => {
		board.bots.connect(CLAUDE, "Claude", person(BEA, 1))
		const at = Date.now()
		const filed = { title: "Fix the login page" }
		board.approvals.ask(
			{
				id: "approval_file",
				bot: CLAUDE,
				for: BEA,
				day: dayOf(at),
				why: "It waits.",
				held: { command: "IssueFile", input: JSON.stringify(filed), key: "f21" },
				shown: shownOf("IssueFile", filed),
			},
			at,
		)
	})

/** The kit's approval, as written: what its row style holds is read from its `stylex.create`. */
const APPROVAL = readFileSync(
	new URL("../src/ui/uicontext/components/Approval.ts", import.meta.url),
	"utf8",
)

/** The style `name` in the file's `stylex.create`, as written: on lines of its own, or on one. */
const style = (file: string, name: string) =>
	new RegExp(`^\\t${name}: \\{\\n([\\s\\S]*?)^\\t\\},?$`, "mu").exec(file)?.[1] ??
	new RegExp(`^\\t${name}: \\{(.*)\\},?$`, "mu").exec(file)?.[1] ??
	""

/** A style's atomic classes, without the names a development build adds beside them. */
const atoms = (attrs: { readonly class: string | undefined }) =>
	String(attrs.class ?? "")
		.split(/\s+/u)
		.filter((one) => /^x[0-9a-z]+$/u.test(one))

const classesOf = (node: Locator.Node) => new Set(String(node.attrs?.["class"] ?? "").split(/\s+/u))

const only = (of: ReadonlyArray<string>, besides: ReadonlyArray<string>) =>
	of.filter((one) => !besides.includes(one))
const solid = (size: "sm" | "md" | "lg") =>
	atoms(sx(...buttonStyle({ size, tone: "primary", emphasis: "solid" })))
/**
 * What only a small button has (its height and padding), and what only a default-size one has. A
 * small button's gap is left out of both: an answer's gap is the card's own, whatever the size.
 */
const SMALL = only(solid("sm"), solid("md"))
const MEDIUM = only(only(solid("md"), solid("sm")), solid("lg"))
/** What a ghost button has that an outlined one does not. */
const GHOST = only(
	atoms(sx(...buttonStyle({ size: "sm", emphasis: "ghost" }))),
	atoms(sx(...buttonStyle({ size: "sm", emphasis: "outline" }))),
)

const CARD = HtmlLocator.role("region", {
	name: "Approval: File an issue: Fix the login page",
})

describe("the inbox's approval cards", () => {
	it("are rows no wider than the list, answered by small buttons at the row's end, with a Details button", async () => {
		assert.isAbove(SMALL.length, 0)
		assert.isAbove(MEDIUM.length, 0)
		assert.isAbove(GHOST.length, 0)
		const { layer } = held()
		const found = new Map<string, Locator.Node>()
		/** The one node `locator` finds, kept by `name` to read its classes after the page closes. */
		const keep = (name: string, locator: Locator.Locator) =>
			Locator.make(name, (root) => {
				const all = Locator.all(root, locator)
				all.forEach((node) => found.set(name, node))
				return all
			})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCards, {})
			yield* page.expect(CARD).toExist()
			yield* page
				.expect(keep("approve", HtmlLocator.role("button", { name: "Approve" })))
				.toHaveCount(1)
			yield* page.expect(keep("deny", HtmlLocator.role("button", { name: "Deny" }))).toHaveCount(1)
			// the answers are on the row's first line, beside what it asks, not in a band under it
			yield* page
				.expect(
					Locator.make("Approve in the row's header", (root) =>
						Locator.elements(root).filter(
							(node) =>
								node.tag === "header" &&
								Locator.elements(node).some(
									(inner) => inner.tag === "button" && Locator.textOf(inner).startsWith("Approve"),
								),
						),
					),
				)
				.toHaveCount(1)
			// no native disclosure: Details is a button that says whether what it shows is open
			yield* page
				.expect(
					Locator.make("a native disclosure", (root) =>
						Locator.elements(root).filter(
							(node) => node.tag === "details" || node.tag === "summary",
						),
					),
				)
				.toHaveCount(0)
			const details = HtmlLocator.role("button", { name: "Details" })
			yield* page.expect(details).toHaveAttribute("aria-expanded", "false")
			yield* page.click(details)
			yield* page.expect(details).toHaveAttribute("aria-expanded", "true")
			yield* page.expect(Locator.text("title: Fix the login page", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const missing = (name: string, wanted: ReadonlyArray<string>) => {
			const node = found.get(name)
			return node === undefined ? wanted : wanted.filter((one) => !classesOf(node).has(one))
		}
		assert.deepEqual(
			{
				// small: none of a default-size button's height and padding, and a small one's
				approve: {
					medium: only(MEDIUM, missing("approve", MEDIUM)),
					small: missing("approve", SMALL).length < SMALL.length,
				},
				deny: missing("deny", GHOST),
			},
			{ approve: { medium: [], small: true }, deny: [] },
		)
	}, 30_000)

	it("draw a row never wider than the list: border-box, at most its width, no outline or shadow", () => {
		const row = style(APPROVAL, "row")
		assert.include(row, 'boxSizing: "border-box"')
		assert.include(row, 'maxWidth: "100%"')
		assert.include(row, "borderWidth: 0")
		assert.include(row, "borderBottomWidth: stroke.hairline")
		assert.include(row, 'boxShadow: "none"')
		// nothing in a row is set wider than what holds it, or to a fixed width
		for (const name of [
			"row",
			"rowHeader",
			"rowIndent",
			"rowWarnings",
			"rowFooter",
			"rowButtons",
			"rowChoice",
		]) {
			assert.notMatch(style(APPROVAL, name), /\b(width|minWidth|inlineSize): (?!"auto")/u, name)
			assert.notInclude(style(APPROVAL, name), "calc(100% +", name)
		}
		// several together are rows; a chat's, and one open alone beside the inbox, are cards
		assert.match(
			readFileSync(new URL("../src/ApprovalCards.ts", import.meta.url), "utf8"),
			/cardOf\(approval, alone === undefined \? "row" : "card"/u,
		)
	})

	// SEEN (KIR-1169): "undo its 33 changes from today" asked for a yes without saying which, or
	// linking the page that lists exactly them
	it("link an undo of a day's changes to the page that lists them", async () => {
		const today = dayOf(Date.now())
		const { layer } = world((board) => {
			board.bots.connect(CLAUDE, "Claude", person(BEA, 1))
			const at = Date.now()
			board.approvals.ask(
				{
					id: "approval_undo",
					bot: CLAUDE,
					for: BEA,
					day: dayOf(at),
					why: "More than 20 at once waits.",
					held: { command: "UndoSession", input: "{}", key: "u1" },
					shown: shownOf("UndoSession", {}),
				},
				at,
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCards, {})
			yield* page
				.expect(
					HtmlLocator.role("link", {
						name: "Every one it made that day until it asked, and still stands",
					}),
				)
				.toHaveAttribute("href", changesSinceHref(CLAUDE, Date.parse(today)))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	}, 30_000)
})
