import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { Router } from "effect/ui"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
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

const MORE_HERE: Record<Group, ReadonlyArray<readonly [string, string]>> = {
	Work: [
		["an archived issue", "/issue/KIR-2"],
		["an archived project", "/project/p9"],
		["an archived table", "/table/t9"],
		["an archived doc", "/doc/d9"],
	],
	Build: MORE,
	Bots: [
		"appearance",
		"profile",
		"notifications",
		"workspace",
		"members",
		"labels",
		"github",
		"import",
		"backup",
		"mcp",
		"models",
	].map((each) => [`settings ${each}`, `/settings/${each}`] as const),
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

/** Scenes left out: large ones made to be slow, ones a design is drawn from, and one whose names the first board has. */
const NOT_OPENED = /^(design-(large|placed|looks|grid|widths|vector)|issues$)/u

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
	InboxApproval: "an approval's card, whose answers are for a member alone (ApprovalCards.ts)",
}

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
		board.dashboards.create({ id: "dash_9", title: "Old" }, by, "z10")
	}
	board.people.setRole(BEA, "viewer", by)
	return board
}

type Element = TestHost.TestElement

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
	..."abcdefghijklmnopqrstuvwxyz1234567890[]?/.,",
	"Enter",
	"Delete",
	"Backspace",
	"mod+z",
	"mod+shift+z",
	"mod+k",
	"mod+Enter",
]
const MOST = 260

/** What the server refuses while a viewer presses all there is at an address, each with its way there. */
export const refusedAt = async (at: string, shell: ReadonlySet<string>, scene?: string) => {
	const done = new Set(shell)
	const wrong = new Set<string>()
	const seen: Array<string> = []
	let steps = 0
	let begun = 0
	let more = true
	while (more && begun < 60 && steps < MOST) {
		begun += 1
		more = false
		const board = watched(scene)
		const changed: Array<string> = []
		let last = 0
		const hear = (way: string) => {
			for (const each of board.refusals.list(50)) {
				if (each.seq > last) {
					wrong.add(`${way}: ${each.command}`)
				}
			}
			last = board.refusals.list(1)[0]?.seq ?? 0
			for (const each of changed.splice(0)) {
				wrong.add(`${way}: ${each}`)
			}
		}
		more = await Effect.gen(function* () {
			const page = yield* wholeApp
			yield* TestHost.settle
			const router = yield* Router.Router
			const root = page.root.container
			hear("opened")
			const from = router.location().url
			const does = (what: Effect.Effect<void, unknown>) =>
				Effect.exit(what).pipe(
					Effect.andThen(Effect.exit(page.expectIgnored())),
					Effect.andThen(TestHost.settle),
				)
			// what each press brought that was not there before it, to press it again for the rest
			const brought = new Map<string, Set<string>>()
			const act = (name: string) =>
				Effect.gen(function* () {
					const before = offered(root)
					const node = before.get(name)
					if (name.startsWith("key ")) {
						const key = name.slice(4)
						const keyed = key.split("+").at(-1) ?? key
						const held = key.includes("mod+")
							? { ctrl: true, meta: false, shift: key.includes("shift+") }
							: {}
						yield* does(page.press(keyed, held))
					} else if (node !== undefined) {
						const it = theOne(node, name)
						if (isField(node)) {
							yield* does(page.type(it, "zz"))
							yield* does(page.change(it, "zz"))
							yield* does(page.keydown(it, "Enter"))
							yield* does(page.submit(it))
						} else {
							yield* does(page.click(it))
						}
					}
					steps += 1
					const now = [...offered(root).keys()].filter((each) => !before.has(each))
					if (now.length > 0) {
						const known = brought.get(name) ?? new Set()
						for (const each of now) known.add(each)
						brought.set(name, known)
						seen.push(`${name} -> ${now.slice(0, 40).join(" / ")}`)
					}
					hear(name)
					return now
				})
			seen.push([...offered(root).keys()].filter((each) => !shell.has(each)).join(" / "))
			let fresh: ReadonlyArray<string> = []
			while (steps < MOST) {
				if (router.location().url !== from) {
					return true
				}
				const here = offered(root)
				const next =
					fresh.find((each) => here.has(each) && !done.has(each)) ??
					[...here.keys()].find((each) => !done.has(each)) ??
					KEYS.map((key) => `key ${key}`).find((each) => !done.has(each))
				if (next !== undefined) {
					done.add(next)
					fresh = yield* act(next)
					continue
				}
				const again = [...brought].find(
					([name, all]) =>
						(name.startsWith("key ") || here.has(name)) && [...all].some((each) => !done.has(each)),
				)
				if (again === undefined) {
					return false
				}
				fresh = yield* act(again[0])
				if (!fresh.some((each) => !done.has(each))) {
					brought.delete(again[0])
				}
			}
			return false
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer(at, board, undefined, (what) => void changed.push(what))),
			Effect.timeout("60 seconds"),
			Effect.catchCause((cause) =>
				Effect.sync(() => {
					seen.push(`DIED ${String(cause).slice(0, 300)}`)
					return true
				}),
			),
			Effect.runPromise,
		)
	}
	return { wrong: [...wrong], seen, steps, begun }
}

/** What the shell offers beside any page: pressed once, on the first page of a group. */
const SHELL = "/no-such-page"

export const viewersPresses = (group: Group) => {
	stubTheBrowser()
	const pages: ReadonlyArray<readonly [string, string, string?]> = [
		...ROUTES.filter(([tag]) => groupOf(tag) === group).map(([tag, at]) => {
			const opened = OPENED[tag]
			return opened === undefined
				? ([tag, at] as const)
				: ([tag, addressOf(tag, opened.params), opened.scene] as const)
		}),
		...MORE_HERE[group],
		...[...SCENES]
			.filter(
				([name, scene]) =>
					!NOT_OPENED.test(name) &&
					(scene.path.startsWith("/bots") || scene.path.startsWith("/settings")
						? "Bots"
						: /^\/(issue|table)/u.test(scene.path)
							? "Work"
							: "Build") === group,
			)
			.map(([name, scene]) => [`scene ${name}`, scene.path, name] as const),
	]
	describe("a viewer is offered nothing the server refuses", () => {
		it("on every page of the router's, but those said not to be opened", () => {
			// a new route with no record of its own here is put in `OPENED`, or in `UNSEEN` with why
			assert.deepStrictEqual(
				pages.filter(([, at]) => /\/unknown(\/|$)/u.test(at)).map(([tag]) => tag),
				Object.keys(UNSEEN).filter((tag) => pages.some(([name]) => name === tag)),
			)
		})
		let shell: ReadonlySet<string> = new Set()
		it("in the shell", { timeout: 300_000 }, async () => {
			const board = watched()
			await Effect.gen(function* () {
				const page = yield* wholeApp
				yield* TestHost.settle
				shell = new Set(offered(page.root.container).keys())
			}).pipe(Effect.scoped, Effect.provide(appLayer(SHELL, board)), Effect.runPromise)
			const { wrong, seen, steps, begun } = await refusedAt(SHELL, new Set())
			console.log(
				`\n@@ SHELL ${steps} ${begun}\n${[...wrong.map((e) => `!! ${e}`), ...seen].map((l) => `@@   ${l.replace(/\s+/gu, " ").slice(0, 700)}`).join("\n")}`,
			)
		})
		for (const [name, at, scene] of pages) {
			it(`${name} at ${at}`, { timeout: 300_000 }, async () => {
				const t = Date.now()
				const { wrong, seen, steps, begun } = await refusedAt(at, shell, scene)
				console.log(
					`\n@@ ${name} ${at} steps=${steps} mounts=${begun} ms=${Date.now() - t}\n${[...wrong.map((e) => `!! ${e}`), ...seen].map((l) => `@@   ${l.replace(/\s+/gu, " ").slice(0, 700)}`).join("\n")}`,
				)
				assert.deepStrictEqual(wrong, [], at)
			})
		}
	})
}
