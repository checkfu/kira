import { Deferred, Effect, Option } from "effect"
import { Router } from "effect/ui"
import type { MessageLog } from "effect/ui"
import { HtmlLocator, TestHtmlHost } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AppRoute } from "../src/routes.ts"
import { failuresIn } from "./boardApp.ts"
import { wholeApp } from "./wholeApp.ts"
import type { Step, Tag } from "./everyPage.ts"
import {
	firstOf,
	press,
	unfold,
	pick,
	fill,
	region,
	archiveAndRestore,
	sendInThread,
	run,
	overlays,
	openOver,
	opened,
	BOT,
	seeded,
	addressOf,
	ROUTES,
	appLayer,
	main,
	stubTheBrowser,
} from "./everyPage.ts"

// What every page's mount does not reach, in the whole app as the browser gets it (everyPage.ts):
// that each route is reached by the address built for it, each page's main actions, a composer's
// keys, a click on a page's space and the read-ahead. The mounts are in EveryPageMounts.<group>.test.ts.
stubTheBrowser()

describe("every page mounts in the app as the browser has it", () => {
	it("reaches every route in the router's table by the address it builds", () => {
		for (const [tag, at] of ROUTES) {
			const parsed = AppRoute.parse(at)
			assert.strictEqual(parsed._tag === "Some" ? parsed.value._tag : "none", tag, at)
		}
	})
})

// SEEN in main's checks: the rail began again when a design was said not to be there after "Loading"
it("keeps the rail as it is while a design loads and is then said not to be there", async () => {
	const answered = Deferred.makeUnsafe<void>()
	await Effect.gen(function* () {
		const page = yield* wholeApp
		yield* page.expect(Locator.text("Loading design…")).toExist()
		const { log } = yield* TestHost.TestHost
		const before = log.entries().length
		yield* Deferred.succeed(answered, undefined)
		yield* TestHost.settle
		yield* page.expect(Locator.text("Loading design…")).toBeAbsent()
		assert.strictEqual(failuresIn(log.entries()), "")
		const left = log
			.entries()
			.slice(before)
			.flatMap((each) => (each._tag === "Unmounted" ? [each.path] : []))
		assert.deepStrictEqual(
			left.filter((path) => path.includes("[rail]")),
			[],
		)
	}).pipe(
		Effect.scoped,
		Effect.provide(appLayer("/design/unknown", seeded(), Deferred.await(answered))),
		Effect.runPromise,
	)
})

/**
 * Each page's main actions, done as a person would: a command reaches its services only when it
 * runs, so a page that mounts may still fail on its first press.
 */
const ACTS: ReadonlyArray<readonly [name: string, at: string, steps: ReadonlyArray<Step>]> = [
	[
		"a bot's watch",
		`/bots/yours/${BOT}`,
		[
			unfold,
			press("Add a watch"),
			fill("When a message says", "deploy", region("Watches")),
			fill("What to do", "Say what shipped", region("Watches")),
			press("Set watch"),
		],
	],
	["a new bot", "/bots/yours", [press("New bot"), fill("Name", "Ada"), press("Make bot")]],
	[
		"a new issue",
		"/",
		[press("New issue", main), fill("Issue title", "Ship the launch"), press("Create issue")],
	],
	[
		"a new project",
		"/projects",
		[press("New project", main), fill("Project name", "Beta"), press("Create project")],
	],
	["a new doc", "/docs", [press("New doc", main)]],
	["a new table", "/docs", [press("New table or import", main), pick("Table")]],
	["a new row", "/table/t1", [press("New row", main)]],
	[
		"pasted rows",
		"/table/t1",
		[press("Paste rows", main), fill("Rows", "One\nTwo"), press("Bring them in")],
	],
	[
		"a new channel",
		// Chat opens in a channel, with its sidebar folded away as a narrow window has it
		"/chat",
		[
			press("Show chat"),
			press("New channel"),
			fill("New channel's name", "launch"),
			{ _tag: "Submit", what: HtmlLocator.role("textbox", { name: "New channel's name" }) },
		],
	],
	["a new message", "/chat", [press("Show chat"), press("New message")]],
	["a message in a channel", "/chat/c1", sendInThread("Message the channel")],
	["a new automation", "/automations", [press("New automation", main)]],
	[
		"an automation's draft",
		"/automations/new",
		[
			fill("Name", "Daily", main),
			// a step's settings open beside the path from its card, and are closed to go on
			press("Edit Ask a bot", main),
			fill("What its bot is asked", "Sum up"),
			press("Close"),
			press("Save draft"),
			press("Turn on version 1", main),
		],
	],
	["a project's star", "/project/p1", [press("Star", main)]],
	["an issue's star", "/issue/KIR-1", [press("Star", main)]],
	["a doc's star", "/doc/d1", [press("Star", main)]],
	["a project's link", "/project/p1", [press("Copy project link", main)]],
	["an issue's link", "/issue/KIR-1", [press("Copy issue link", main)]],
	["a doc's link", "/doc/d1", [press("Copy doc link", main)]],
	["a table's link", "/table/t1", [press("Copy table link", main)]],
	["a project archived and restored", "/project/p1", archiveAndRestore("Archive project")],
	["an issue archived and restored", "/issue/KIR-1", archiveAndRestore("Archive issue")],
	["a doc archived and restored", "/doc/d1", archiveAndRestore("Archive doc")],
	["a table archived and restored", "/table/t1", archiveAndRestore("Archive table")],
	["a row archived and restored", "/row/r1", archiveAndRestore("Archive row")],
	["a channel archived and restored", "/chat/c1", archiveAndRestore("Archive")],
	[
		"an automation archived and restored",
		"/automation/a1",
		[
			press("More", main),
			pick("Archive"),
			press("Archive", HtmlLocator.role("dialog", { name: "Archive Triage?" })),
			press("Restore", main),
		],
	],
	["a comment on an issue", "/issue/KIR-1", sendInThread("Leave a comment")],
	["a comment on a project", "/project/p1", sendInThread("Leave a comment")],
	["a comment on a row", "/row/r1", sendInThread("Leave a comment")],
	["a new design", "/designs", [press("New design", main)]],
	["a new whiteboard", "/whiteboards", [press("New whiteboard", main)]],
]

describe("every page's main actions run in the app as the browser has it", () => {
	for (const [name, at, steps] of ACTS) {
		it(`${name} at ${at}: each step settles with nothing failed and the page drawn`, async () => {
			await Effect.gen(function* () {
				const page = yield* wholeApp
				yield* TestHost.settle
				const { log } = yield* TestHost.TestHost
				for (const step of steps) {
					const said = `${step._tag} ${step.what.description}`
					yield* run(page, step)
					yield* TestHost.settle
					assert.strictEqual(failuresIn(log.entries()), "", `${at}: ${said}`)
					assert.notStrictEqual(
						Locator.textOf(page.root.get(main)).trim(),
						"",
						`${at}: the main region is empty after ${said}`,
					)
				}
			}).pipe(Effect.scoped, Effect.provide(appLayer(at)), Effect.runPromise)
		})
	}
})

/** Where the focus is, in words: its tag, role and name. */
const focusIn = (root: TestHost.TestElement) =>
	Effect.map(TestHtmlHost.TestHtmlHost, (host) => {
		const at = host.activeElement()
		return at === undefined
			? "nothing"
			: `${at.tag}${at.attrs["role"] === undefined ? "" : `[${at.attrs["role"]}]`} "${HtmlLocator.nameOf(root, at) ?? ""}"${at.attrs["tabindex"] === undefined ? "" : ` tabindex=${at.attrs["tabindex"]}`}`
	})

/** The page's own container under main: the first element there that takes focus only when clicked. */
const pageBody = Locator.make("the page's body", (root) =>
	Locator.all(root, main)
		.flatMap((each) => Locator.elements(each))
		.filter(
			(node) =>
				"attrs" in node && node.attrs?.["tabindex"] === "-1" && node.attrs["role"] === undefined,
		)
		.slice(0, 1),
)

/** Puts the caret in a composer and writes a word there, as a person does before sending. */
const writeIn = (name: string): ReadonlyArray<Step> => {
	const composer = firstOf(Locator.inside(main, HtmlLocator.role("combobox", { name })))
	return [
		{ _tag: "Focus", what: composer },
		{ _tag: "Type", what: composer, text: "hello" },
	]
}

/**
 * In a page with a composer open, the focus never rests on the message list, or nowhere, after a
 * click beside a message or a send: letters typed next reach the composer and run no page command.
 * Each is what the tester did, step by step; who fixes each that fails today is named. (The press
 * in the list hands the caret to the box from a mount, which the test host does not run: here the
 * focus stays on the list, and what is checked is that letters there run nothing. The hand-over
 * itself is ListPressCaret.test.ts's.)
 */
const COMPOSER_KEEPS: ReadonlyArray<
	readonly [name: string, at: string, steps: ReadonlyArray<Step>, keys: string, fails?: string]
> = [
	[
		"a click beside a picture in a channel",
		"/chat/c1",
		[{ _tag: "Space", what: HtmlLocator.role("region", { name: "Messages in the channel" }) }],
		" cat",
	],
	[
		"a message sent with Send",
		"/chat/c1",
		[...writeIn("Message the channel"), press("Send", main)],
		"cat",
	],
	[
		"a message sent with Enter",
		"/chat/c1",
		[
			...writeIn("Message the channel"),
			{ _tag: "Submit", what: HtmlLocator.role("combobox", { name: "Message the channel" }) },
		],
		"cat",
	],
	[
		"a comment sent with Send on an issue",
		"/issue/KIR-1",
		[...writeIn("Leave a comment"), press("Send", main)],
		"cat",
	],
	[
		"a comment sent with Send on a project",
		"/project/p1",
		[...writeIn("Leave a comment"), press("Send", main)],
		"cat",
	],
	[
		"a comment sent with Send on a row",
		"/row/r1",
		[...writeIn("Leave a comment"), press("Send", main)],
		"cat",
	],
]

describe("in a page with a composer, letters typed after a click beside a message or a send run no page command", () => {
	for (const [name, at, steps, keys, owner] of COMPOSER_KEEPS) {
		const test = owner === undefined ? it : it.fails
		test(`${name} at ${at}${owner === undefined ? "" : ` (fails today: ${owner})`}`, async () => {
			const board = seeded()
			await Effect.gen(function* () {
				const page = yield* opened
				const root = page.root.container
				const router = yield* Router.Router
				for (const each of steps) {
					yield* run(page, each)
				}
				yield* TestHost.settle
				const where = yield* focusIn(root)
				const before = { url: router.location().url, open: openOver(root), pulse: board.pulse() }
				for (const key of keys) {
					yield* Effect.exit(page.press(key, key === " " ? { code: "Space" } : {}))
					yield* Effect.exit(page.expectIgnored())
					yield* TestHost.settle
					const now = { url: router.location().url, open: openOver(root), pulse: board.pulse() }
					assert.deepStrictEqual(
						now,
						before,
						`${name}: with the focus on ${where}, "${key}" ${
							now.url !== before.url
								? `went to ${now.url}`
								: now.open !== before.open
									? `opened ${
											overlays(root)
												.map((each) => HtmlLocator.nameOf(root, each))
												.at(-1) ?? "something"
										}`
									: "changed the board"
						}`,
					)
				}
			}).pipe(Effect.scoped, Effect.provide(appLayer(at, board)), Effect.runPromise)
		})
	}
})

/**
 * A click on the page's own space, beside what is drawn there, leaves the page's keys on: C opens
 * New issue, as the keys sheet says it does anywhere outside a field. By design.
 */
const PAGE_SPACE: ReadonlyArray<readonly [name: string, at: string, what: Locator.Locator]> = [
	["an issue's page space", "/issue/KIR-1", pageBody],
	["a doc's margin", "/doc/d1", main],
	["a table's space below the rows", "/table/t1", pageBody],
]

describe("a click on the page's own space leaves the page's keys on", () => {
	for (const [name, at, what] of PAGE_SPACE) {
		it(`${name} at ${at}: C opens New issue`, async () => {
			await Effect.gen(function* () {
				const page = yield* opened
				const root = page.root.container
				yield* run(page, { _tag: "Space", what })
				yield* TestHost.settle
				const before = overlays(root)
				yield* page.press("c")
				const opening = overlays(root).filter((node) => !before.includes(node))
				assert.deepStrictEqual(
					opening.map((node) => HtmlLocator.nameOf(root, node)),
					["New issue"],
				)
			}).pipe(Effect.scoped, Effect.provide(appLayer(at)), Effect.runPromise)
		})
	}
})

/** A turn of the event loop, for what waits on a file or a promise. */
const aTurn = Effect.promise(
	() =>
		new Promise<void>((resolve) => {
			setTimeout(resolve, 0)
		}),
)

/**
 * Points at a link to that address, and waits until what it reads has come. The page's file loads
 * in its own time, and the host only works while it is settled, so both take turns until then.
 */
const pointAt = Effect.fnUntraced(function* (at: string) {
	const router = yield* Router.Router
	yield* router.intent(at)
	const reading = yield* Effect.forkChild(router.awaitPrefetch(routeAt(at)))
	while (reading.pollUnsafe() === undefined) {
		yield* aTurn
		yield* TestHost.settle
	}
	yield* TestHost.settle
})

/** The route an address names. */
const routeAt = (at: string) => Option.getOrThrow(AppRoute.parse(at))

/** Every read started since the log had `from` entries, in the order they began. */
const readsSince = (log: ReadonlyArray<MessageLog.Entry>, from: number) =>
	log
		.slice(from)
		.flatMap((entry) =>
			entry._tag === "FetchStarted"
				? [{ query: entry.query, read: `${entry.query} ${entry.logKey}` }]
				: [],
		)

// Two faults a wrong read-ahead has, each reported by the router as the page settles: a page named
// that the route does not open (`PrefetchPageNotMounted`), and something read that the page never
// asks for (`PrefetchEntryNotWatched`). `settle` and the end of the play fail on either.
describe("a page is read as its link is pointed at", () => {
	const OPENED: ReadonlyArray<readonly [tag: Tag, reads: string]> = [
		["Issue", "kira/IssueGet"],
		["IssueByKey", "kira/IssueGet"],
		["Project", "kira/ProjectGet"],
		["ProjectIssues", "kira/MilestonesOf"],
		["Doc", "kira/DocGet"],
		["Channel", "kira/ChannelPages"],
	]
	for (const [tag, query] of OPENED) {
		it(`reads ${query} for ${tag} before the press, and not again at it`, async () => {
			await Effect.gen(function* () {
				yield* wholeApp
				yield* TestHost.settle
				const { log, problems } = yield* TestHost.TestHost
				const router = yield* Router.Router
				const start = log.entries().length
				yield* pointAt(addressOf(tag))
				const ahead = readsSince(log.entries(), start)
				assert.isTrue(
					ahead.some((one) => one.query === query),
					`read ahead: ${ahead.map((one) => one.read).join("\n")}`,
				)
				const pressed = log.entries().length
				yield* router.push(routeAt(addressOf(tag)))
				yield* TestHost.settle
				assert.deepStrictEqual(
					readsSince(log.entries(), pressed)
						.map((one) => one.read)
						.filter((key) => ahead.some(({ read: one }) => one === key)),
					[],
					"read twice",
				)
				assert.deepStrictEqual(problems(), [])
			}).pipe(Effect.scoped, Effect.provide(appLayer("/inbox")), Effect.runPromise)
		})
	}

	it("names a page the route opens, for every address", async () => {
		await Effect.gen(function* () {
			yield* wholeApp
			yield* TestHost.settle
			const { problems } = yield* TestHost.TestHost
			const router = yield* Router.Router
			for (const [tag, at] of ROUTES) {
				yield* pointAt(at)
				yield* router.push(routeAt(at))
				yield* TestHost.settle
				assert.deepStrictEqual(problems(), [], `${tag} at ${at}`)
			}
		}).pipe(Effect.scoped, Effect.provide(appLayer("/inbox")), Effect.runPromise)
	}, 120_000)
})

it("a design comes into the frame it loaded in: what is on that rail starts once", async () => {
	await Effect.gen(function* () {
		yield* wholeApp
		yield* TestHost.settle
		const { log } = yield* TestHost.TestHost
		const started = log
			.entries()
			.filter(
				(entry) => entry._tag === "Mounted" && /DesignPage\[.*DeviceNotices\[/u.test(entry.path),
			)
		assert.lengthOf(started, 1)
	}).pipe(Effect.scoped, Effect.provide(appLayer("/design/f1")), Effect.runPromise)
})
