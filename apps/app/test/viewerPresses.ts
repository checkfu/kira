import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { Router } from "effect/ui"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { blankQuestion } from "../src/dashboard/Charts.ts"
import { SCENES } from "../scenes/index.ts"
import {
	addressOf,
	appLayer,
	groupOf,
	MORE,
	ROUTES,
	seeded,
	stubTheBrowser,
	theOne,
} from "./everyPage.ts"
import type { Group, Tag } from "./everyPage.ts"
import { wholeApp } from "./wholeApp.ts"
import { BEA } from "./world.ts"

/** Other records of a page: archived ones, and the settings and scenes that show something else. */
const MORE_HERE: Record<
	Group,
	ReadonlyArray<{ readonly name: string; readonly at: string; readonly scene?: string }>
> = {
	Work: [
		{ name: "an archived issue", at: "/issue/KIR-2" },
		{ name: "an archived table", at: "/table/t9" },
		{ name: "an archived doc", at: "/doc/d9" },
		{ name: "a table of views", at: "/table/look_table", scene: "table" },
	],
	Build: [
		...MORE.map(([name, at]) => ({ name, at })),
		{ name: "a dashboard of charts", at: "/dashboard/dash_9" },
		{ name: "sessions", at: "/code", scene: "code" },
	],
	Bots: [
		{
			name: "a bot's suggestions",
			at: `/bots/chats/chat_${"1".repeat(32)}`,
			scene: "suggestions",
		},
		...[
			"appearance",
			"profile",
			"notifications",
			"workspace",
			"labels",
			"github",
			"import",
			"backup",
			"mcp",
			"models",
		].map((each) => ({ name: `settings ${each}`, at: `/settings/${each}` })),
	],
}

const NO_FILTERS = {
	status: [],
	priority: [],
	assignee: [],
	delegate: [],
	project: [],
	archived: [],
	parent: [],
	outside: [],
	labels: [],
	creator: [],
	member: [],
	milestone: [],
	cycle: [],
	due: [],
	created: [],
	updated: [],
	title: [],
	not: [],
}

/** What the shell offers beside any page is pressed once, at an address with no page. */
const SHELL = "/no-such-page"
const SETTINGS = "/settings/backup"
const OTHER_SETTINGS = "/settings/labels"

/** Reads refused on purpose: the import's page asks as an admin, and says in the refusal's words who may. */
const SAID_THERE = [": ImportList"]

const CY = "cy@example.com"
const VIEWER = person(BEA, Date.now())

/** Where a route is opened, when not at what `everyPage.ts` seeds: the scene it needs, and its record. */
const OPENED: Partial<
	Record<Tag, { readonly scene?: string; readonly params: Record<string, string> }>
> = {
	View: { params: { id: "view_all" } },
	Automation: { scene: "automation-made", params: { id: "look_made" } },
	AutomationCopy: { scene: "automation-made", params: { id: "look_made" } },
	AutomationRun: { scene: "automation-made", params: { id: "look_made", number: "1" } },
	AutomationRunChanges: { scene: "automation-made", params: { id: "look_made", number: "1" } },
	AutomationVersion: { scene: "automation-made", params: { id: "look_made", number: "1" } },
	CodeProject: { scene: "code-project", params: { project: "look_web" } },
	CodeChanges: { params: { id: "code_one" } },
	CodeFromMessage: { params: { message: "m_pic" } },
	BotGroup: { scene: "bots", params: { id: `group_${"2".repeat(24)}` } },
}

/** The routes whose record is not made here, each with why: what a viewer is offered there is not pressed. */
const UNSEEN: Partial<Record<Tag, string>> = {
	BotsImport: "the page of BotsChanges, over the changes of an import",
	InboxNotice: "the page of the record it is about, beside the list",
	DesignPlay: "one frame drawn alone, with no button of kira's",
	InboxApproval: "an approval's card, whose answers are for a member alone (ApprovalCards.ts)",
}

/** Addresses that show another's page, at the same record: that one is pressed. */
const SAME_PAGE: ReadonlySet<Tag> = new Set([
	"IssueByKey",
	"OldIssue",
	"OldIssueByKey",
	"OldProjectUpdates",
])

/** A board that holds a scene, whose person was a member and may now only look. */
export const watched = (scene?: string): Board => {
	const board = seeded()
	if (scene !== undefined) {
		SCENES.get(scene)?.seed(board)
	}
	const by = person(CY, VIEWER.at + 1)
	board.people.invite(CY, VIEWER)
	board.people.join(CY, "Cy", by)
	board.people.setRole(CY, "owner", VIEWER)
	board.views.save(
		{
			id: "view_all",
			name: "Urgent and mine",
			home: "all",
			tab: "active",
			chosen: { ...NO_FILTERS, priority: ["urgent"] },
			layout: "list",
		},
		VIEWER,
	)
	if (scene === "automation-made") {
		board.automations.admit(
			"look_made",
			{ key: "by:1", cause: { kind: "manual" }, outside: false },
			VIEWER.at,
		)
	}
	if (scene === undefined) {
		board.issues.file({ id: "issue_z", title: "Old issue" }, by, "z1")
		board.issues.edit("issue_z", "archived", false, true, by, "z2")
		board.projects.create({ id: "p9", title: "Old project" }, by, "z3")
		board.projects.edit("p9", "archived", false, true, by, "z4")
		board.tables.create({ id: "t9", title: "Old table" }, by, "z6")
		board.tables.edit("t9", "archived", false, true, by, "z7")
		board.docs.create({ id: "d9", title: "Old doc", text: "Words.\n" }, by, "z8")
		board.docs.edit("d9", "archived", false, true, by, "z9")
		board.dashboards.create(
			{
				id: "dash_9",
				title: "Counts",
				charts: [{ title: "Total", question: { ...blankQuestion(), shape: "number" } }],
			},
			by,
			"z10",
		)
	}
	board.people.setRole(BEA, "viewer", by)
	return board
}

type Element = TestHost.TestElement
type Page = Effect.Success<typeof wholeApp>

const isField = (node: Element) =>
	node.tag === "textarea" ||
	node.tag === "select" ||
	node.attrs["contenteditable"] === "true" ||
	(node.tag === "input" &&
		!["checkbox", "radio", "hidden", "file"].includes(node.attrs["type"] ?? ""))

const PRESSED = new Set([
	"button",
	"menuitem",
	"menuitemcheckbox",
	"menuitemradio",
	"option",
	"switch",
	"tab",
	"radio",
])

const takesIt = (node: Element) =>
	node.attrs["disabled"] === undefined &&
	node.attrs["readonly"] === undefined &&
	node.attrs["aria-disabled"] !== "true" &&
	(isField(node) ||
		node.tag === "button" ||
		node.tag === "summary" ||
		node.tag === "input" ||
		PRESSED.has(node.attrs["role"] ?? ""))

/** Everything on the page that takes a press or words, the first of each name. */
const offered = (root: Element): ReadonlyMap<string, Element> => {
	const found = new Map<string, Element>()
	for (const node of Locator.elements(root)) {
		if (node._tag === "Element" && takesIt(node)) {
			const name = `${node.tag} ${(HtmlLocator.nameOf(root, node) ?? Locator.textOf(node)).trim().slice(0, 80)}`
			if (!found.has(name)) {
				found.set(name, node)
			}
		}
	}
	return found
}

const KEYS = [
	...Array.from("abcdefghijklmnopqrstuvwxyz1234567890[]?/.,"),
	"Enter",
	"Delete",
	"Backspace",
	"mod+z",
	"mod+shift+z",
	"mod+k",
	"mod+Enter",
].map((key) => `key ${key}`)

/**
 * What works on the browser's document, and there is none here: the reader's own light or dark, and a
 * link to a place in a page, which is watched for as the page loads (HashTarget.ts).
 */
const NEEDS_A_BROWSER = ["button Light", "button Dark", "div Earlier conversations"]

/** The presses and the pages one address may take: past these it is a loop. */
const MOST = 260
const MOST_PAGES = 60

/** Presses one thing on the page, by its name in `offered`, or one key. */
const pressOn = (page: Page, node: Element | undefined, name: string) => {
	const done = (what: Effect.Effect<void, Error>) =>
		Effect.exit(what).pipe(
			Effect.andThen(Effect.exit(page.expectIgnored())),
			Effect.andThen(TestHost.settle),
		)
	if (name.startsWith("key ")) {
		const [key = "", ...held] = name.slice(4).split("+").toReversed()
		return done(page.press(key, { ctrl: held.includes("mod"), shift: held.includes("shift") }))
	}
	if (node === undefined) {
		return Effect.void
	}
	const it = theOne(node, name)
	return isField(node)
		? Effect.forEach(
				[page.type(it, "zz"), page.change(it, "zz"), page.keydown(it, "Enter"), page.submit(it)],
				done,
				{ discard: true },
			)
		: done(page.click(it))
}

/**
 * What the server refuses while a viewer presses all there is at an address, each with its way there:
 * every button, field and menu item once, then every key, and each opener again for the rest of what it
 * brought. A press that leaves the page starts it afresh, without what was pressed before.
 */
export const refusedAt = async (
	at: string,
	given: {
		/** what is not pressed: the shell's own, pressed once for all pages */
		readonly but: ReadonlySet<string>
		readonly scene: string | undefined
		readonly keys: boolean
	},
): Promise<ReadonlyArray<string>> => {
	const done = new Set([...given.but, ...NEEDS_A_BROWSER, ...(given.keys ? [] : KEYS)])
	const wrong = new Set<string>()
	let steps = 0
	const visit = (board: Board, changed: Array<string>) =>
		Effect.gen(function* () {
			const page = yield* wholeApp
			yield* TestHost.settle
			const router = yield* Router.Router
			const root = page.root.container
			const from = router.location().url
			let heard = 0
			let here = offered(root)
			const hear = (way: string) => {
				const refused = board.refusals.list(50)
				for (const each of refused) {
					if (each.seq > heard) {
						wrong.add(`${way}: ${each.command}`)
					}
				}
				heard = refused[0]?.seq ?? heard
				for (const each of changed.splice(0)) {
					wrong.add(`${way}: ${each}`)
				}
				for (const [name, node] of here) {
					// what is typed there is sent by a browser's editor, which a test has none of
					if (node.attrs["contenteditable"] === "true") {
						wrong.add(`${way}: ${name} takes words`)
					}
				}
				if (here.has("button Reload")) {
					wrong.add(`${way}: the page could not be drawn`)
				}
			}
			hear("opened")
			// what each press brought that was not there before it, to press it again for the rest
			const brought = new Map<string, Set<string>>()
			let fresh: ReadonlyArray<string> = []
			while (steps < MOST && router.location().url === from) {
				const waits = (name: string) => !done.has(name)
				const next =
					fresh.find((name) => here.has(name) && waits(name)) ??
					[...here.keys()].find(waits) ??
					KEYS.find(waits)
				const again = [...brought].find(
					([name, all]) => (name.startsWith("key ") || here.has(name)) && [...all].some(waits),
				)?.[0]
				const name = next ?? again
				if (name === undefined) {
					return false
				}
				done.add(name)
				steps += 1
				const before = here
				yield* pressOn(page, before.get(name), name)
				here = offered(root)
				fresh = [...here.keys()].filter((each) => !before.has(each))
				brought.set(name, new Set([...(brought.get(name) ?? []), ...fresh]))
				if (next === undefined && !fresh.some(waits)) {
					brought.delete(name)
				}
				hear(name)
			}
			return steps < MOST
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer(at, board, undefined, (what) => void changed.push(what))),
			Effect.runPromise,
		)
	for (let pages = 0; pages < MOST_PAGES; pages += 1) {
		if (!(await visit(watched(given.scene), []))) {
			break
		}
	}
	return [...wrong]
}

/** What a page offers as it opens. */
const offeredAt = (at: string) =>
	Effect.gen(function* () {
		const page = yield* wholeApp
		yield* TestHost.settle
		return new Set(offered(page.root.container).keys())
	}).pipe(Effect.scoped, Effect.provide(appLayer(at, watched())), Effect.runPromise)

interface Pressed {
	readonly name: string
	readonly at: string
	readonly scene?: string | undefined
	/** the keys are pressed too: once for each page, not again for another record of it */
	readonly keys: boolean
}

export const viewersPresses = (group: Group) => {
	stubTheBrowser()
	const pages: ReadonlyArray<Pressed> = [
		...ROUTES.flatMap(([tag, at]): ReadonlyArray<Pressed> => {
			const opened = OPENED[tag]
			return groupOf(tag) !== group || SAME_PAGE.has(tag)
				? []
				: [
						{
							name: tag,
							at: opened === undefined ? at : addressOf(tag, opened.params),
							scene: opened?.scene,
							keys: true,
						},
					]
		}),
		...MORE_HERE[group].map((more) => ({ ...more, keys: false })),
	]
	describe("a viewer is offered nothing the server refuses", () => {
		it("on every page of the router's, but those said not to be opened", () => {
			// a new route with no record of its own here is put in `OPENED`, or in `UNSEEN` with why
			assert.deepStrictEqual(
				pages.flatMap(({ name, at }) => (/\/unknown(\/|$)/u.test(at) ? [name] : [])),
				Object.keys(UNSEEN).filter((tag) => pages.some(({ name }) => name === tag)),
			)
		})
		// the page's own frame and lists, which stand beside any page of the settings, are its shell too
		const beside = async (at: string) => {
			const shell = await offeredAt(at.startsWith("/settings") ? SETTINGS : SHELL)
			const other = at.startsWith("/settings") ? await offeredAt(OTHER_SETTINGS) : shell
			return new Set([...shell].filter((each) => other.has(each)))
		}
		for (const { name, at, scene, keys } of [
			{ name: "the shell", at: SHELL, scene: undefined, keys: true },
			...pages,
		]) {
			it(`${name} at ${at}`, { timeout: 120_000 }, async () => {
				const but = at === SHELL ? new Set<string>() : await beside(at)
				const refused = await refusedAt(at, { but, scene, keys })
				assert.deepStrictEqual(
					refused.filter((each) => !SAID_THERE.some((said) => each.endsWith(said))),
					[],
					at,
				)
			})
		}
	})
}
