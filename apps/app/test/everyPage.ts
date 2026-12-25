import { Api } from "@kira/board/Api"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { FetchHttpClient, Headers } from "effect/http"
import { RpcClient, RpcTest } from "effect/rpc"
import { Router } from "effect/ui"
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
export const BOT = `agent_${"b".repeat(32)}`
const CHAT = `chat_${"c".repeat(32)}`

/** Bea, at `at`. */
const bea = (at: number) => person(BEA, at)

/** A board with one of each record a page shows, made by Bea. */
export const seeded = () => {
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
	board.cycles.create(
		{ id: "cy1", name: "Cycle 1", start: 20_270_104, end: 20_270_117 },
		bea(16),
		"k-cy1",
	)
	board.dashboards.create({ id: "dash_1", title: "Work" }, bea(16), "k-dash")
	board.hosted.make({ id: BOT, name: "Max", emoji: "🦊", instructions: "" }, bea(17), null)
	board.hosted.made(BOT, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 18)
	board.hosted.startChat({ id: CHAT, bot: BOT, text: "What is stuck?" }, bea(19))
	board.machines.connect({ id: MACHINE, name: "Studio" }, bea(20))
	board.machines.saidAcp(MACHINE, true)
	board.code.start(
		{
			id: "code_one",
			title: "Fix the login",
			machine: MACHINE,
			harness: "acp",
		},
		bea(21),
		"k-s1",
	)
	return board
}

export type Tag = keyof typeof AppRoute.routes

/**
 * What each route's params are here: the records seeded above. A route not named gets "unknown"
 * for each param and shows its page's "not found", which mounts like any other; a route whose
 * params only take certain words must be named, which the test below checks.
 */
export const PARAMS: Partial<Record<Tag, Record<string, string>>> = {
	InboxNotice: { notice: "unknown" },
	InboxApproval: { approval: "unknown" },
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
	CodeAfter: { id: "code_one" },
	CodeFromIssue: { key: "KIR-1" },
	Channel: { id: "c1" },
	Cycle: { id: "cy1" },
	Dashboard: { id: "dash_1" },
	CodeSession: { id: "code_one" },
	CodePull: { owner: "acme", name: "web", number: "7" },
	BotsChanges: { by: BOT, from: "0" },
	HostedBot: { id: BOT },
	HostedBotActivity: { id: BOT },
	HostedBotSettings: { id: BOT },
	BotChat: { id: CHAT },
	SettingsSection: { section: "members" },
}

/** The records the table above cannot reach by a route of their own: one more address each. */
export const MORE: ReadonlyArray<readonly [name: string, at: string]> = [
	["a direct conversation", `/chat/${DIRECT}`],
]

/** A route's address, from its path in the router's table and the params above. */
export const addressOf = (tag: Tag, given = PARAMS[tag] ?? {}): string => {
	const path = AppRoute.routes[tag].path
	return path === "/*"
		? "/no-such-page"
		: path.replaceAll(/:([a-zA-Z]+)/gu, (_, name: string) => given[name] ?? "unknown")
}

/** A key of the router's table is one of its routes. */
const isTag = (key: string): key is Tag => Object.hasOwn(AppRoute.routes, key)

export const ROUTES = Object.keys(AppRoute.routes).flatMap(
	(key): ReadonlyArray<readonly [Tag, string]> => (isTag(key) ? [[key, addressOf(key)]] : []),
)

/**
 * The board, over the RPC protocol in memory, as the client reaches it: the one edge replaced.
 * The actor header is what the gate adds to every call for the person signed in.
 */
const clientOver = (
	board: ReturnType<typeof makeBoard>,
	fileReads: Effect.Effect<void> = Effect.void,
) =>
	Layer.effect(KiraClient, RpcTest.makeClient(Api)).pipe(
		Layer.provide(
			served(
				Effect.sync(() => {
					const answers = handlers(board, PLAIN_HEADERS)
					return {
						...answers,
						DocGet: (...args: Parameters<typeof answers.DocGet>) =>
							Effect.andThen(fileReads, answers.DocGet(...args)),
						DesignGet: (...args: Parameters<typeof answers.DesignGet>) =>
							Effect.andThen(fileReads, answers.DesignGet(...args)),
					}
				}),
			),
		),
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
	"/api/code/models/backups": { models: [] },
	"/api/code/offers": { savedFiles: true },
	"/api/code/environments": { environments: [] },
	"/api/code/vaults": { vaults: [] },
	"/api/door": { url: null },
}

/** An address is one the server answers above. */
const isServerPath = (path: string): path is keyof typeof SERVER => Object.hasOwn(SERVER, path)

/** What a page sends to start an import. */
const decodeImportStart = Schema.decodeUnknownSync(
	Schema.Struct({
		id: Schema.String,
		source: Schema.String,
		key: Schema.optional(Schema.String),
		target: Schema.optional(Schema.String),
	}),
)

/**
 * The server's answers over a board: the ones above; a file sent up (PUT /api/files/:id), which
 * the board begins as the server does, its bytes kept nowhere; and an import started (POST
 * /api/imports/start), which the board records as the server does, with no job behind it to write
 * the rows.
 */
const serverOver =
	(board: ReturnType<typeof makeBoard>, changed: (what: string) => void): typeof globalThis.fetch =>
	async (input, init) => {
		const url = new URL(
			typeof input === "string" ? input : "url" in input ? input.url : input.href,
			"http://localhost/",
		)
		if (init?.method !== undefined && init.method !== "GET") {
			changed(`${init.method} ${url.pathname}`)
		}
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
			const { id, source, key, target } = decodeImportStart(await new Response(init.body).json())
			board.imports.start(id, source, person(BEA, Date.now()), key, target)
			return Response.json(board.imports.get(id))
		}
		return isServerPath(url.pathname)
			? Response.json(SERVER[url.pathname])
			: new Response(null, { status: 404 })
	}

/**
 * The app's services as `entry.ts` gives them, over the board; the router and host a test's.
 * A read of a file waits for `fileReads`, where a test holds one back to see its page load.
 * `changed` hears each call to the server's own routes that is not a read.
 */
export const appLayer = (
	at: string,
	board = seeded(),
	fileReads?: Effect.Effect<void>,
	changed: (what: string) => void = () => {},
) => {
	return servicesOver(clientOver(board, fileReads)).pipe(
		Layer.provide(Layer.succeed(FetchHttpClient.Fetch, serverOver(board, changed))),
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

export const main = HtmlLocator.role("main")

// What the app takes from the browser beyond the DOM the test host draws: the true list of
// browser needs, each given here as the smallest real stand-in.
//   location: the page's own address (the live line's URL, starred links, a notice's site)
//   WebSocket: the live line (pulse, who is here, thread nudges), here one that never opens
//   window: its pagehide, which closes the live line as the page goes
//   navigator: its clipboard (Copy link and the like, here one that takes the text and keeps
//     nothing), and its platform and userAgent, which say which keys to show (here a Mac's)
// Not reached by a mount, so not given: document.visibilityState, read by the pulse's poll
// only after its first wait while the line is down.
export const stubTheBrowser = () => {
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
}

/** One thing a person does on a page: press, type, choose from a list, or send a form with Enter. */
export type Step =
	| { readonly _tag: "Press"; readonly what: Locator.Locator }
	| { readonly _tag: "Type"; readonly what: Locator.Locator; readonly text: string }
	| { readonly _tag: "Choose"; readonly what: Locator.Locator; readonly value: string }
	| { readonly _tag: "Submit"; readonly what: Locator.Locator }
	// a click on the page's own space, beside what is drawn there: nothing need handle it
	| { readonly _tag: "Space"; readonly what: Locator.Locator }
	| { readonly _tag: "Focus"; readonly what: Locator.Locator }

/** The first of what a locator finds: a page may draw the same button twice (a header's, an empty list's). */
export const firstOf = (locator: Locator.Locator) =>
	Locator.make(locator.description, (root) => Locator.all(root, locator).slice(0, 1))

const within = (inside: Locator.Locator | undefined, locator: Locator.Locator) =>
	firstOf(inside === undefined ? locator : Locator.inside(inside, locator))

/** Presses the button of that name, inside `inside` when given. */
export const press = (name: string, inside?: Locator.Locator): Step => ({
	_tag: "Press",
	what: within(inside, HtmlLocator.role("button", { name })),
})

/** A bot with no conversation yet keeps its watches behind one line. */
export const unfold: Step = {
	_tag: "Press",
	what: HtmlLocator.role("button", { name: /^More about/u }),
}

/** Chooses the item of that name in the menu open. */
export const pick = (name: string): Step => ({
	_tag: "Press",
	what: within(HtmlLocator.role("menu"), HtmlLocator.role("menuitem", { name })),
})

/** Types into the field of that name (a composer is a combobox), inside `inside` when given. */
export const fill = (
	name: string,
	text: string,
	inside?: Locator.Locator,
	role: "textbox" | "combobox" = "textbox",
): Step => ({ _tag: "Type", what: within(inside, HtmlLocator.role(role, { name })), text })

export const region = (name: string) => HtmlLocator.role("region", { name })

/** Archives the record from its More menu, then restores it from the banner that says so. */
export const archiveAndRestore = (item: string): ReadonlyArray<Step> => [
	press("More", main),
	pick(item),
	press("Restore", main),
]

/** Writes one word in a thread's composer and sends it. */
export const sendInThread = (field: string): ReadonlyArray<Step> => [
	fill(field, "hello", main, "combobox"),
	press("Send", main),
]

/** One step, as the play does it. */
export const run = <Model, Msg, Events, Props>(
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

/** The keys a page's shortcuts use: in a text field each must type itself and do nothing else. */
const KEYS = "cspamjk123?/"

/** A text field a person types into: a text input (not a checkbox, a date, a file) or a textarea. */
const isTextField = (node: TestHost.TestElement) =>
	node.tag === "textarea" ||
	(node.tag === "input" &&
		["", "text", "search", "email", "url"].includes(node.attrs["type"] ?? ""))

/** Every text field on the page, the hidden and inert ones too: those refuse the caret. */
export const textFields = (root: TestHost.TestElement) =>
	Locator.all(
		root,
		Locator.make("a text field", (at) => Locator.elements(at)),
	).flatMap((node) => (node._tag === "Element" && isTextField(node) ? [node] : []))

/** That one element, as a locator. */
export const theOne = (node: TestHost.TestElement, name: string) =>
	Locator.make(name, (root) => Locator.elements(root).filter((each) => Object.is(each, node)))

/**
 * The dialogs, menus, pickers and lists of choices drawn on the page. A dialog the page opens by
 * the browser's own showing is drawn closed here, so what opened is what was not drawn before.
 */
export const overlays = (root: TestHost.TestElement) => [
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
export const openOver = (root: TestHost.TestElement, field?: Locator.Node) => {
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
export const typeShortcutsIn = <Model, Msg, Events, Props>(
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
export const opened = Effect.gen(function* () {
	const page = yield* wholeApp
	yield* TestHost.settle
	return page
})

/**
 * The pages in three groups, as the router's table lists them: the work (inbox, issues, projects,
 * docs, tables), what is made and said (automations, designs, whiteboards, code, chat,
 * dashboards) and the bots with the settings. A route the table gains lands in the group its place
 * falls in, so a new page is covered without being named here. Each group is a file of its own
 * (EveryPageMounts.<group>.test.ts), so the mounts run side by side.
 */
export type Group = "Work" | "Build" | "Bots"

const TAGS = Object.keys(AppRoute.routes).filter(isTag)
const BUILD_FROM = TAGS.indexOf("Automations")
const BOTS_FROM = TAGS.indexOf("Bots")

export const groupOf = (tag: Tag): Group => {
	const at = TAGS.indexOf(tag)
	return at >= BOTS_FROM ? "Bots" : at >= BUILD_FROM ? "Build" : "Work"
}

/** The group's mounts of each page, in the router's order; the extra addresses are chat's. */
const pagesIn = (group: Group): ReadonlyArray<readonly [name: string, at: string]> => [
	...ROUTES.filter(([tag]) => groupOf(tag) === group),
	...(group === "Build" ? MORE : []),
]

/** Each address that names a record, with a name nothing has in its place. */
const wrongIn = (group: Group): ReadonlyArray<string> =>
	TAGS.flatMap((tag): ReadonlyArray<string> => {
		const path = AppRoute.routes[tag].path
		return groupOf(tag) === group && path.includes("/:")
			? [path.replaceAll(/:[a-zA-Z]+/gu, "unknown")]
			: []
	})

/** Mounts each page of the group in the app, and each of its addresses that name nothing. */
export const mountsIn = (group: Group) => {
	stubTheBrowser()
	describe("every page mounts in the app as the browser has it", () => {
		for (const [name, at] of pagesIn(group)) {
			it(`mounts ${name} at ${at} with nothing failed and its main region drawn`, async () => {
				await Effect.gen(function* () {
					const page = yield* wholeApp
					yield* TestHost.settle
					const { log } = yield* TestHost.TestHost
					assert.strictEqual(failuresIn(log.entries()), "", `${at}: something failed`)
					const region = page.root.get(main)
					assert.notStrictEqual(
						Locator.textOf(region).trim(),
						"",
						`${at}: the main region is empty`,
					)
				}).pipe(Effect.scoped, Effect.provide(appLayer(at)), Effect.runPromise)
			})
		}
	})

	// SEEN: a viewer could open no design, and a doc asked for its text without end: both pages read
	// with the call that changes, which the gate refuses a viewer
	describe("every page reads for someone who may only look", () => {
		for (const [name, at] of pagesIn(group)) {
			it(`shows a viewer ${name} at ${at}`, async () => {
				const board = seeded()
				board.people.setRole(SAM, "owner", bea(100))
				board.people.setRole(BEA, "viewer", person(SAM, 101))
				await Effect.gen(function* () {
					const page = yield* opened
					const { log } = yield* TestHost.TestHost
					assert.strictEqual(failuresIn(log.entries()), "", `${at}: something failed`)
					assert.notMatch(Locator.textOf(page.root.get(main)), /Couldn['’]t load/u, at)
				}).pipe(Effect.scoped, Effect.provide(appLayer(at, board)), Effect.runPromise)
			})
		}
	})

	// SEEN: a bot's day with a wrong name in its address was an empty page, and a bot's own page said it
	// had stopped working: their reads threw on a name that can't be a bot's.
	describe("every page answers an address that names nothing", () => {
		for (const at of wrongIn(group)) {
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

	describe("in every text field, the shortcut keys type themselves and do nothing else", () => {
		for (const [name, at] of pagesIn(group)) {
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
}
