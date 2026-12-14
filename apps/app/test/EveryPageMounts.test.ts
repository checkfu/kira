import { Api } from "@kira/board/Api"
import { makeBoard } from "@kira/board/Board"
import { MachineHarness } from "@kira/board/CodeSessions"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { Headers } from "effect/http"
import { RpcClient, RpcTest } from "effect/rpc"
import { MessageLog, Router } from "effect/ui"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { app } from "../src/app.ts"
import { KiraClient } from "../src/kira/Client.ts"
import { AppRoute } from "../src/routes.ts"
import { servicesOver } from "../src/services.ts"
import { closed } from "../src/ui/uicontext/components/app/closed.ts"
import { BackOr, FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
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

/** A board with one of each record a page shows, made by Bea. */
const seeded = () => {
	const board = makeBoard(memory())
	const bea = (at: number) => person(BEA, at)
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
	board.channels.create({ id: "c2", title: "leads" }, bea(13), "k-c2", "private")
	board.channels.start({ id: DIRECT, with: [SAM] }, bea(14), "k-c3")
	board.automations.create({ id: "a1", title: "Triage" }, bea(15), "k-a1")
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
	Issue: { key: "KIR-1", slug: "ship-it" },
	IssueByKey: { key: "KIR-1" },
	OldIssue: { key: "KIR-1", slug: "ship-it" },
	OldIssueByKey: { key: "KIR-1" },
	Project: { id: "p1" },
	ProjectIssues: { id: "p1" },
	ProjectUpdates: { id: "p1" },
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
	BotChat: { id: CHAT },
	SettingsSection: { section: "members" },
}

/** The records the table above cannot reach by a route of their own: one more address each. */
const MORE: ReadonlyArray<readonly [name: string, at: string]> = [
	["a private channel", "/chat/c2"],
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

const ROUTES = (Object.keys(AppRoute.routes) as Array<Tag>).map(
	(tag) => [tag, addressOf(tag)] as const,
)

/**
 * The board, over the RPC protocol in memory, as the client reaches it: the one edge replaced.
 * The actor header is what the gate adds to every call for the person signed in.
 */
const clientOver = (board: ReturnType<typeof makeBoard>) =>
	Layer.effect(KiraClient, RpcTest.makeClient(Api)).pipe(
		Layer.provide(Api.toLayer(Effect.sync(() => handlers(board, PLAIN_HEADERS)))),
		Layer.provideMerge(
			Layer.succeed(RpcClient.CurrentHeaders, Headers.fromInput({ [ACTOR_HEADER]: BEA })),
		),
	)

/** The app's services as `entry.ts` gives them, over the board; the router and host a test's. */
const appLayer = (at: string) =>
	servicesOver(clientOver(seeded())).pipe(
		Layer.provideMerge(FollowLink.layer),
		Layer.provideMerge(BackOr.layer),
		Layer.provideMerge(Router.memory({ routes: AppRoute, url: at })),
		// every entry kept, so no failure early in a mount scrolls out before it is read
		Layer.provideMerge(TestHost.layer({ logSize: 100_000 })),
	)

/**
 * What failed while the app mounted, as its log says: a component, or a layer one was given. A
 * failure a parent handled (drawing an error in its place) does not fail `settle`, so it is read
 * here; one nothing handled fails `settle` first.
 */
const failuresIn = (log: ReadonlyArray<MessageLog.Entry>) =>
	TestHost.formatLog(log.filter((entry) => entry._tag === "Failed" || entry._tag === "LayerFailed"))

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

describe("every page mounts in the app as the browser has it", () => {
	// What the app takes from the browser beyond the DOM the test host draws: the true list of
	// browser needs, each given here as the smallest real stand-in.
	//   location: the page's own address (the live line's URL, starred links, a notice's site)
	//   WebSocket: the live line (pulse, who is here, thread nudges), here one that never opens
	//   window: its pagehide, which closes the live line as the page goes
	// Not reached by a mount, so not given: document.visibilityState, read by the pulse's poll
	// only after its first wait while the line is down.
	beforeEach(() => {
		vi.stubGlobal("location", new URL("http://localhost/"))
		vi.stubGlobal("WebSocket", ClosedSocket)
		vi.stubGlobal("window", new EventTarget())
	})
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it("reaches every route in the router's table by the address it builds", () => {
		for (const [tag, at] of ROUTES) {
			const parsed = AppRoute.parse(at)
			assert.strictEqual(parsed._tag === "Some" ? parsed.value._tag : "none", tag, at)
		}
	})

	for (const [name, at] of [...ROUTES, ...MORE]) {
		it(`mounts ${name} at ${at} with nothing failed and its main region drawn`, async () => {
			await Effect.gen(function* () {
				const props = yield* Router.props(AppRoute)
				const page = yield* closed(HtmlPlay.make(app.App, props))
				yield* TestHost.settle
				const { log } = yield* TestHost.TestHost
				assert.strictEqual(failuresIn(log.entries()), "", `${at}: something failed`)
				const region = page.root.get(main)
				assert.notStrictEqual(Locator.textOf(region).trim(), "", `${at}: the main region is empty`)
			}).pipe(Effect.scoped, Effect.provide(appLayer(at)), Effect.runPromise)
		})
	}
})
