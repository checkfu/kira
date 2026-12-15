import { Api } from "@kira/board/Api"
import { makeBoard } from "@kira/board/Board"
import { MachineHarness } from "@kira/board/CodeSessions"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { Effect, Layer, Option } from "effect"
import { FetchHttpClient, Headers } from "effect/http"
import { RpcClient, RpcTest } from "effect/rpc"
import { Router } from "effect/ui"
import type { MessageLog } from "effect/ui"
import { HtmlLocator, TestHtmlHost } from "effect/ui/html/testing"
import type { HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { KiraClient } from "../src/kira/Client.ts"
import { AppRoute } from "../src/routes.ts"
import { servicesOver } from "../src/services.ts"
import { BackOr, FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
import { failuresIn } from "./boardApp.ts"
import { wholeApp } from "./wholeApp.ts"
import { BEA } from "./world.ts"

// Every page the router knows, mounted in the whole app as the browser gets it: the shell, the
// pages, and the services `entry.ts` runs them with (`servicesOver`, the same wiring as
// `Services`). Only the network edge is replaced: the client reaches a board in memory instead of
// /api/rpc. A page test builds its own layer (world.ts), which may give a page more than the app
// does; this one gives exactly what the app gives, so a page asking for a service the app does
// not provide fails here as it would in a browser. The list of routes is the router's own table,
// so a new page is covered without being named here.

const SAM = "sam@example.com"
const MACHINE = `machine_${"a".repeat(32)}`
const DIRECT = `channel_${"d".repeat(32)}`
const BOT = `agent_${"b".repeat(32)}`
const CHAT = `chat_${"c".repeat(32)}`

/** Bea, at `at`. */
const bea = (at: number) => person(BEA, at)

/** A board with one of each record a page shows, made by Bea. */
const seeded = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", bea(1))
	board.people.invite(SAM, bea(2))
	board.people.join(SAM, "Sam", person(SAM, 3))
	board.projects.create({ id: "p1", title: "Launch" }, bea(4), "k-p1")
	board.issues.file({ id: "issue_a", title: "Ship it", status: "todo" }, bea(5), "k-i1")
	board.docs.create({ id: "d1", title: "Plan" }, bea(6), "k-d1")
	board.docs.create({ id: "f1", kind: "design", title: "Home screen" }, bea(7), "k-f1")
	board.docs.create({ id: "w1", kind: "whiteboard", title: "Launch sketch" }, bea(8), "k-w1")
	board.tables.create({ id: "t1", title: "Launch tasks" }, bea(9), "k-t1")
	board.tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, bea(10), "k-tf")
	board.tables.addRow({ id: "r1", table: "t1", cells: { f_name: "Post" } }, bea(11), "k-r1")
	board.channels.create({ id: "c1", title: "general" }, bea(12), "k-c1")
	board.channels.start({ id: DIRECT, with: [SAM] }, bea(14), "k-c3")
	board.automations.create({ id: "a1", title: "Triage" }, bea(15), "k-a1")
	// a picture posted in #general, as a person drops one in
	board.files.begin(
		{ id: "file_pic", name: "photo.png", kind: "image/png", size: 10, digest: "a".repeat(64) },
		"files/pic",
		bea(22),
	)
	board.messages.post(
		{ id: "m_pic", homeType: "channel", home: "c1", body: "", files: ["file_pic"] },
		bea(23),
		"k-m-pic",
	)
	board.dashboards.create({ id: "dash_1", title: "Work" }, bea(16), "k-dash")
	board.hosted.make({ id: BOT, name: "Max", emoji: "🦊", instructions: "" }, bea(17), null)
	board.hosted.made(BOT, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 18)
	board.hosted.startChat({ id: CHAT, bot: BOT, text: "What is stuck?" }, bea(19))
	board.machines.connect({ id: MACHINE, name: "Studio" }, bea(20))
	board.code.start(
		{
			id: "code_one",
			title: "Fix the login",
			machine: MACHINE,
			harness: MachineHarness.literals[0],
		},
		bea(21),
		"k-s1",
	)
	return board
}

type Tag = keyof typeof AppRoute.routes

/**
 * What each route's params are here: the records seeded above. A route not named gets "unknown"
 * for each param and shows its page's "not found", which mounts like any other; a route whose
 * params only take certain words must be named, which the test below checks.
 */
const PARAMS: Partial<Record<Tag, Record<string, string>>> = {
	InboxFilter: { filter: "mentions" },
	InboxNotice: { filter: "all", notice: "unknown" },
	InboxApproval: { filter: "all", approval: "unknown" },
	Issue: { key: "KIR-1", slug: "ship-it" },
	IssueByKey: { key: "KIR-1" },
	OldIssue: { key: "KIR-1", slug: "ship-it" },
	OldIssueByKey: { key: "KIR-1" },
	Project: { id: "p1" },
	ProjectIssues: { id: "p1" },
	OldProjectUpdates: { id: "p1" },
	ProjectDocs: { id: "p1" },
	Doc: { id: "d1" },
	Row: { id: "r1" },
	Table: { id: "t1" },
	AutomationCopy: { id: "a1" },
	Automation: { id: "a1" },
	Design: { id: "f1" },
	Whiteboard: { id: "w1" },
	CodeInProject: { project: "p1" },
	CodeFromIssue: { key: "KIR-1" },
	CodeAfter: { id: "code_one" },
	Channel: { id: "c1" },
	Dashboard: { id: "dash_1" },
	CodeSession: { id: "code_one" },
	BotSession: { bot: BOT, day: "2026-12-14" },
	BotsChanges: { by: BOT, from: "0" },
	HostedBot: { id: BOT },
	HostedBotActivity: { id: BOT },
	BotChat: { id: CHAT },
	SettingsSection: { section: "members" },
}

/** The records the table above cannot reach by a route of their own: one more address each. */
const MORE: ReadonlyArray<readonly [name: string, at: string]> = [
	["a direct conversation", `/chat/${DIRECT}`],
]

/** A route's address, from its path in the router's table and the params above. */
const addressOf = (tag: Tag): string => {
	const given = PARAMS[tag] ?? {}
	const path = AppRoute.routes[tag].path
	return path === "/*"
		? "/no-such-page"
		: path.replaceAll(/:([a-zA-Z]+)/gu, (_, name: string) => given[name] ?? "unknown")
}

/** A key of the router's table is one of its routes. */
const isTag = (key: string): key is Tag => Object.hasOwn(AppRoute.routes, key)

const ROUTES = Object.keys(AppRoute.routes).flatMap((key): ReadonlyArray<readonly [Tag, string]> =>
	isTag(key) ? [[key, addressOf(key)]] : [],
)

/**
 * The board, over the RPC protocol in memory, as the client reaches it: the one edge replaced.
 * The actor header is what the gate adds to every call for the person signed in.
 */
const clientOver = (board: ReturnType<typeof makeBoard>) =>
	Layer.effect(KiraClient, RpcTest.makeClient(Api)).pipe(
		Layer.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS)))),
		Layer.provideMerge(
			Layer.succeed(RpcClient.CurrentHeaders, Headers.fromInput({ [ACTOR_HEADER]: BEA })),
		),
	)

/**
 * What the server answers besides the board's calls, as one with an agents' host set up: a model
 * to run, no environments or vaults, no door. The other edge the app reaches over the network.
 */
const SERVER = {
	"/api/code/models": { models: ["model-one"] },
	"/api/code/offers": { savedFiles: true },
	"/api/code/environments": { environments: [] },
	"/api/code/vaults": { vaults: [] },
	"/api/door": { url: null },
}

/** An address is one the server answers above. */
const isServerPath = (path: string): path is keyof typeof SERVER => Object.hasOwn(SERVER, path)

/**
 * The server's answers over a board: the ones above; a file sent up (PUT /api/files/:id), which
 * the board begins as the server does, its bytes kept nowhere; and an import started (POST
 * /api/imports/start), which the board records as the server does, with no job behind it to write
 * the rows.
 */
const serverOver =
	(board: ReturnType<typeof makeBoard>): typeof globalThis.fetch =>
	async (input, init) => {
		const url = new URL(
			typeof input === "string" ? input : "url" in input ? input.url : input.href,
			"http://localhost/",
		)
		const file = /^\/api\/files\/([^/]+)$/u.exec(url.pathname)
		if (file !== null && init?.method === "PUT") {
			const id = file[1] ?? ""
			const size = (await new Response(init.body).arrayBuffer()).byteLength
			const asked = url.searchParams
			board.files.begin(
				{
					id,
					name: asked.get("name") ?? "",
					kind: asked.get("kind") ?? "",
					size,
					digest: asked.get("digest") ?? "",
				},
				`files/${id}`,
				person(BEA, Date.now()),
			)
			return Response.json(board.files.get(id), { status: 201 })
		}
		if (url.pathname === "/api/imports/start" && init?.method === "POST") {
			const { id, source, key, target } = await new Response(init.body).json()
			board.imports.start(id, source, person(BEA, Date.now()), key, target)
			return Response.json(board.imports.get(id))
		}
		return isServerPath(url.pathname)
			? Response.json(SERVER[url.pathname])
			: new Response(null, { status: 404 })
	}

/** The app's services as `entry.ts` gives them, over the board; the router and host a test's. */
const appLayer = (at: string, board = seeded()) => {
	return servicesOver(clientOver(board)).pipe(
		Layer.provide(Layer.succeed(FetchHttpClient.Fetch, serverOver(board))),
		Layer.provideMerge(FollowLink.layer),
		Layer.provideMerge(BackOr.layer),
		Layer.provideMerge(Router.memory({ routes: AppRoute, url: at })),
		// every entry kept, so no failure early in a mount scrolls out before it is read
		// the host the play makes by itself, here to be read: where the focus is
		Layer.provideMerge(TestHtmlHost.layer()),
		Layer.provideMerge(TestHost.layer({ logSize: 100_000 })),
	)
}

/**
 * A WebSocket that never opens. The pulse and who-is-here ride one in a browser; while it is down
 * the page asks the board instead, as it does when a real socket is down.
 */
class ClosedSocket extends EventTarget {
	readonly readyState = 3
	send() {}
	close() {}
}

const main = HtmlLocator.role("main")

// What the app takes from the browser beyond the DOM the test host draws: the true list of
// browser needs, each given here as the smallest real stand-in.
//   location: the page's own address (the live line's URL, starred links, a notice's site)
//   WebSocket: the live line (pulse, who is here, thread nudges), here one that never opens
//   window: its pagehide, which closes the live line as the page goes
//   navigator: its clipboard (Copy link and the like, here one that takes the text and keeps
//     nothing), and its platform and userAgent, which say which keys to show (here a Mac's)
// Not reached by a mount, so not given: document.visibilityState, read by the pulse's poll
// only after its first wait while the line is down.
beforeEach(() => {
	vi.stubGlobal("location", new URL("http://localhost/"))
	vi.stubGlobal("WebSocket", ClosedSocket)
	vi.stubGlobal("window", new EventTarget())
	vi.stubGlobal("navigator", {
		platform: "MacIntel",
		userAgent: "Mozilla/5.0 (Macintosh)",
		clipboard: { writeText: () => Promise.resolve(), readText: () => Promise.resolve("") },
	})
})
afterEach(() => {
	vi.unstubAllGlobals()
})

describe("every page mounts in the app as the browser has it", () => {
	it("reaches every route in the router's table by the address it builds", () => {
		for (const [tag, at] of ROUTES) {
			const parsed = AppRoute.parse(at)
			assert.strictEqual(parsed._tag === "Some" ? parsed.value._tag : "none", tag, at)
		}
	})

	for (const [name, at] of [...ROUTES, ...MORE]) {
		it(`mounts ${name} at ${at} with nothing failed and its main region drawn`, async () => {
			await Effect.gen(function* () {
				const page = yield* wholeApp
				yield* TestHost.settle
				const { log } = yield* TestHost.TestHost
				assert.strictEqual(failuresIn(log.entries()), "", `${at}: something failed`)
				const region = page.root.get(main)
				assert.notStrictEqual(Locator.textOf(region).trim(), "", `${at}: the main region is empty`)
			}).pipe(Effect.scoped, Effect.provide(appLayer(at)), Effect.runPromise)
		})
	}
})

/** Each address that names a record, with a name nothing has in its place. */
const WRONG = Object.keys(AppRoute.routes).flatMap((key): ReadonlyArray<string> => {
	const path = isTag(key) ? AppRoute.routes[key].path : ""
	return path.includes("/:") ? [path.replaceAll(/:[a-zA-Z]+/gu, "unknown")] : []
})

// SEEN: a bot's day with a wrong name in its address was an empty page, and a bot's own page said it
// had stopped working: their reads threw on a name that can't be a bot's.
describe("every page answers an address that names nothing", () => {
	for (const at of WRONG) {
		it(`says something at ${at}`, async () => {
			await Effect.gen(function* () {
				const page = yield* wholeApp
				yield* TestHost.settle
				const { log } = yield* TestHost.TestHost
				assert.strictEqual(failuresIn(log.entries()), "", `${at}: something failed`)
				const words = Locator.textOf(page.root.get(main)).trim()
				assert.notStrictEqual(words, "", `${at}: the main region is empty`)
				assert.notInclude(words, "stopped working", at)
			}).pipe(Effect.scoped, Effect.provide(appLayer(at)), Effect.runPromise)
		})
	}
})

/** One thing a person does on a page: press, type, choose from a list, or send a form with Enter. */
type Step =
	| { readonly _tag: "Press"; readonly what: Locator.Locator }
	| { readonly _tag: "Type"; readonly what: Locator.Locator; readonly text: string }
	| { readonly _tag: "Choose"; readonly what: Locator.Locator; readonly value: string }
	| { readonly _tag: "Submit"; readonly what: Locator.Locator }
	// a click on the page's own space, beside what is drawn there: nothing need handle it
	| { readonly _tag: "Space"; readonly what: Locator.Locator }
	| { readonly _tag: "Focus"; readonly what: Locator.Locator }

/** The first of what a locator finds: a page may draw the same button twice (a header's, an empty list's). */
const firstOf = (locator: Locator.Locator) =>
	Locator.make(locator.description, (root) => Locator.all(root, locator).slice(0, 1))

const within = (inside: Locator.Locator | undefined, locator: Locator.Locator) =>
	firstOf(inside === undefined ? locator : Locator.inside(inside, locator))

/** Presses the button of that name, inside `inside` when given. */
const press = (name: string, inside?: Locator.Locator): Step => ({
	_tag: "Press",
	what: within(inside, HtmlLocator.role("button", { name })),
})

/** A bot with no conversation yet keeps its tasks and watches behind one line. */
const unfold: Step = {
	_tag: "Press",
	what: HtmlLocator.role("button", { name: /^More about/u }),
}

/** Chooses the item of that name in the menu open. */
const pick = (name: string): Step => ({
	_tag: "Press",
	what: within(HtmlLocator.role("menu"), HtmlLocator.role("menuitem", { name })),
})

/** Types into the field of that name (a composer is a combobox), inside `inside` when given. */
const fill = (
	name: string,
	text: string,
	inside?: Locator.Locator,
	role: "textbox" | "combobox" = "textbox",
): Step => ({ _tag: "Type", what: within(inside, HtmlLocator.role(role, { name })), text })

const region = (name: string) => HtmlLocator.role("region", { name })

/** Archives the record from its More menu, then restores it from the banner that says so. */
const archiveAndRestore = (item: string): ReadonlyArray<Step> => [
	press("More", main),
	pick(item),
	press("Restore", main),
]

/** Writes one word in a thread's composer and sends it. */
const sendInThread = (field: string): ReadonlyArray<Step> => [
	fill(field, "hello", main, "combobox"),
	press("Send", main),
]

/**
 * Each page's main actions, done as a person would: a command reaches its services only when it
 * runs, so a page that mounts may still fail on its first press.
 */
const ACTS: ReadonlyArray<readonly [name: string, at: string, steps: ReadonlyArray<Step>]> = [
	[
		"a bot's task",
		`/bots/yours/${BOT}`,
		[
			unfold,
			press("Add a task"),
			fill("What to do", "Sum up the day", region("On its own")),
			press("Set task"),
		],
	],
	[
		"a bot's watch",
		`/bots/yours/${BOT}`,
		[
			unfold,
			press("Add a watch"),
			fill("When a message says", "deploy", region("When someone says")),
			fill("What to do", "Say what shipped", region("When someone says")),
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
	["a new doc", "/docs", [press("New", main), pick("Doc")]],
	["a new table", "/docs", [press("New", main), pick("Table")]],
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

/** One step, as the play does it. */
const run = <Model, Msg, Events, Props>(
	page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
	step: Step,
) => {
	switch (step._tag) {
		case "Press":
			return page.click(step.what)
		case "Type":
			return page.type(step.what, step.text)
		case "Choose":
			return page.change(step.what, step.value)
		case "Submit":
			return page.submit(step.what)
		case "Focus":
			return page.focus(step.what)
		case "Space":
			return Effect.andThen(Effect.exit(page.click(step.what)), Effect.exit(page.expectIgnored()))
	}
}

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

/** The keys a page's shortcuts use: in a text field each must type itself and do nothing else. */
const KEYS = "cspamjk123?/"

/** A text field a person types into: a text input (not a checkbox, a date, a file) or a textarea. */
const isTextField = (node: TestHost.TestElement) =>
	node.tag === "textarea" ||
	(node.tag === "input" &&
		["", "text", "search", "email", "url"].includes(node.attrs["type"] ?? ""))

/** Every text field on the page, the hidden and inert ones too: those refuse the caret. */
const textFields = (root: TestHost.TestElement) =>
	Locator.all(
		root,
		Locator.make("a text field", (at) => Locator.elements(at)),
	).flatMap((node) => (node._tag === "Element" && isTextField(node) ? [node] : []))

/** That one element, as a locator. */
const theOne = (node: TestHost.TestElement, name: string) =>
	Locator.make(name, (root) => Locator.elements(root).filter((each) => Object.is(each, node)))

/**
 * The dialogs, menus, pickers and lists of choices drawn on the page. A dialog the page opens by
 * the browser's own showing is drawn closed here, so what opened is what was not drawn before.
 */
const overlays = (root: TestHost.TestElement) => [
	...Locator.all(root, HtmlLocator.role("dialog")),
	...Locator.all(root, HtmlLocator.role("alertdialog")),
	...Locator.all(root, HtmlLocator.role("menu")),
	...Locator.all(root, HtmlLocator.role("listbox")),
]

/** Whether a node holds another, at any depth. */
const holds = (outer: Locator.Node, inner: Locator.Node): boolean =>
	outer === inner || (outer.children ?? []).some((child) => holds(child, inner))

/**
 * What is open over the page, less the field's own: a dialog holding the field, and the lists
 * inside it (the palette's results come and go as its words change), are where the typing goes
 */
const openOver = (root: TestHost.TestElement, field?: Locator.Node) => {
	const own =
		field === undefined
			? []
			: Locator.all(root, HtmlLocator.role("dialog")).filter((dialog) => holds(dialog, field))
	return overlays(root).filter((node) => !own.some((dialog) => holds(dialog, node))).length
}

/** Who fixes a page, by its route: the board's pages, the bots', or the canvases'. */
const ownerOf = (tag: string) =>
	/^(Bot|Bots|HostedBot|Automation|Code)/u.test(tag)
		? "Bots agent"
		: /^(Design|Whiteboard)/u.test(tag)
			? "Design agent"
			: "Board"

/**
 * Routes where a key typed in a field still does something else today, each with who fixes it:
 * the test is marked failing until the fix flips it.
 */
const KEYS_FAIL: Partial<Record<string, string>> = {}

/**
 * Types the shortcut keys, one by one, into each text field on the page that takes the caret, as
 * a person would: the key goes down (to the page's listeners), then the field holds it. Answers
 * what went wrong: a key that opened something over the page or went elsewhere.
 */
const typeShortcutsIn = <Model, Msg, Events, Props>(
	page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
) =>
	Effect.gen(function* () {
		const router = yield* Router.Router
		const root = page.root.container
		const wrong: Array<string> = []
		// a step nothing turned into a message is taken as such: here that is no fault
		const step = <E>(effect: Effect.Effect<void, E>) =>
			Effect.andThen(Effect.exit(effect), Effect.exit(page.expectIgnored()))
		for (const [index, node] of textFields(root).entries()) {
			const field = theOne(node, `field ${index} "${HtmlLocator.nameOf(root, node) ?? ""}"`)
			// a field hidden, inert or shut refuses the caret: a person can't type there either
			const focused = yield* Effect.exit(page.focus(field))
			if (focused._tag === "Failure") {
				continue
			}
			const before = { url: router.location().url, open: openOver(root, node) }
			yield* step(page.type(field, ""))
			let typed = ""
			for (const key of KEYS) {
				// a key nothing listens for is a key typed, as in a browser
				const pressed = yield* Effect.exit(page.press(key))
				yield* Effect.exit(page.expectIgnored())
				if (pressed._tag === "Failure" && !String(pressed.cause).includes("nothing listens")) {
					wrong.push(
						`${field.description}: "${key}" failed: ${String(pressed.cause).slice(0, 200)}`,
					)
					break
				}
				typed += key
				if (node.attrs["readonly"] === undefined) {
					yield* step(page.type(field, typed))
				}
				yield* TestHost.settle
				const now = { url: router.location().url, open: openOver(root, node) }
				if (now.url !== before.url || now.open !== before.open) {
					wrong.push(
						`${field.description}: "${key}" ${now.url === before.url ? "opened something" : `went to ${now.url}`}`,
					)
					break
				}
			}
			yield* step(page.type(field, ""))
			yield* TestHost.settle
		}
		return wrong
	})

/** The whole app at the route its layer opens, settled. */
const opened = Effect.gen(function* () {
	const page = yield* wholeApp
	yield* TestHost.settle
	return page
})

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

	for (const [name, at] of [...ROUTES, ...MORE]) {
		const owner = KEYS_FAIL[name]
		const test = owner === undefined ? it : it.fails
		test(`${name} at ${at}${owner === undefined ? "" : ` (fails today: ${owner})`}`, async () => {
			await Effect.gen(function* () {
				const page = yield* opened
				const { log } = yield* TestHost.TestHost
				const wrong = yield* typeShortcutsIn(page)
				assert.strictEqual(failuresIn(log.entries()), "", `${at}: something failed`)
				assert.deepStrictEqual(wrong, [], `${at} (${ownerOf(name)})`)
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
