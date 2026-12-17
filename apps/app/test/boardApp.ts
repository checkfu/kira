import { Api } from "@kira/board/Api"
import { NewBotGroup } from "@kira/board/BotGroups"
import { makeBoard } from "@kira/board/Board"
import { MachineHarness } from "@kira/board/CodeSessions"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "@kira/board/Handlers"
import type { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { FetchHttpClient, Headers } from "effect/http"
import { RpcClient, RpcTest } from "effect/rpc"
import type { MessageLog } from "effect/ui"
import { Router } from "effect/ui"
import { HtmlLocator, TestHtmlHost } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { vi } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { KiraClient } from "../src/kira/Client.ts"
import { AppRoute } from "../src/routes.ts"
import { servicesOver } from "../src/services.ts"
import { BackOr, FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
import { wholeApp } from "./wholeApp.ts"
import { BEA } from "./world.ts"

// The whole app as the browser gets it, over a board in memory: the shell, the pages, and the
// services `entry.ts` runs them with (`servicesOver`). Only the network's edges are stand-ins: the
// board's calls reach a board in memory, and the server's other answers come from `serverOver`.
// A test may hold a send at either edge (`Held`), to see the page while its answer is on the way.

export const SAM = "sam@example.com"
export const MACHINE = `machine_${"a".repeat(32)}`
export const DIRECT = `channel_${"d".repeat(32)}`
export const BOT = `agent_${"b".repeat(32)}`
export const CHAT = `chat_${"c".repeat(32)}`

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

export type Board = ReturnType<typeof makeBoard>

/**
 * What a send waits for before its answer comes: nothing by default. A test gives one to see the
 * page while a send is on the way; failing with a refusal, the send is refused as the board or
 * the server would refuse it.
 */
export type Held = Effect.Effect<void, Refused>

/**
 * The board, over the RPC protocol in memory, as the client reaches it: the one edge replaced.
 * The actor header is what the gate adds to every call for the person signed in. With `held`, a
 * message posted (MessagePost) waits for it before the board takes it.
 */
export const clientOver = (
	board: Board,
	held: Held | null = null,
	/**
	 * What a message posted answers with after the board has taken it: failing with a refusal, the
	 * answer is lost on its way back, and the page is told the post failed though the board has it.
	 */
	lost: Held | null = null,
	/**
	 * What the reader's marks (a channel or thread seen, a channel moved back to a message) wait for
	 * before the board takes them: failing with a refusal, the mark is refused.
	 */
	marks: Held | null = null,
) =>
	Layer.effect(KiraClient, RpcTest.makeClient(Api)).pipe(
		Layer.provide(
			served(
				Effect.sync(() => {
					const answers = handlers(board, PLAIN_HEADERS)
					return held === null && lost === null && marks === null
						? answers
						: {
								...answers,
								...(marks !== null && {
									ThreadSeen: (...args: Parameters<typeof answers.ThreadSeen>) =>
										Effect.andThen(marks, answers.ThreadSeen(...args)),
									ThreadReplySeen: (...args: Parameters<typeof answers.ThreadReplySeen>) =>
										Effect.andThen(marks, answers.ThreadReplySeen(...args)),
									ChannelUnseen: (...args: Parameters<typeof answers.ChannelUnseen>) =>
										Effect.andThen(marks, answers.ChannelUnseen(...args)),
								}),
								MessagePost: (...args: Parameters<typeof answers.MessagePost>) =>
									Effect.tap(
										held === null
											? answers.MessagePost(...args)
											: Effect.andThen(held, answers.MessagePost(...args)),
										() => lost ?? Effect.void,
									),
							}
				}),
			),
		),
		Layer.provideMerge(
			Layer.succeed(RpcClient.CurrentHeaders, Headers.fromInput({ [ACTOR_HEADER]: BEA })),
		),
	)

const SERVER = (board: Board) => ({
	"/api/code/models": { models: ["model-one"] },
	"/api/code/offers": { savedFiles: true },
	"/api/code/environments": { environments: [] },
	"/api/code/vaults": { vaults: [] },
	"/api/door": { url: null },
	// a person's groups, as the landing and the conversations' pages read them: the members named
	// as the server names them, from what the board holds
	"/api/bots/groups": {
		groups: board.botGroups.of(BEA).map(({ id, title, lead, updatedAt, members }) => ({
			id,
			title,
			lead,
			updatedAt,
			speaking: null,
			members: members.map((member) => ({
				bot: member.bot,
				name: board.hosted.nameOf(member.bot) ?? member.bot,
				emoji: board.hosted.get(member.bot)?.emoji ?? "",
				position: member.position,
				chat: member.chat,
				standing: null,
				failure: null,
			})),
		})),
	},
})

/** An address is one the server answers above. */

const ImportAsked = Schema.Struct({
	id: Schema.String,
	source: Schema.String,
	key: Schema.optional(Schema.String),
	target: Schema.optional(Schema.String),
})

/** Words to a bot's chat or a coding session, as the page sends them. */
const WordsAsked = Schema.Struct({ text: Schema.String })

/** A request's JSON body, as the schema reads it. */
/** What a page sends to make a group, and to add a member: the board's schemas, as the door's are. */
const GroupAsked = Schema.Struct({
	...NewBotGroup.fields,
	key: Schema.String,
})
const MemberAsked = Schema.Struct({ bot: Schema.String, key: Schema.String })

const bodyOf = async <S extends Schema.Top & { readonly DecodingServices: never }>(
	schema: S,
	body: BodyInit | null | undefined,
): Promise<S["Type"]> => Schema.decodeUnknownSync(schema)(await new Response(body).json())

/** Where a person's words go to a bot's chat or a coding session: to the host, through the server. */
const TO_THE_HOST = /^\/api\/(bots\/chats|code\/sessions)\/[^/]+\/messages$/u

/**
 * The server's answers over a board: the ones above; a file sent up (PUT /api/files/:id), which
 * the board begins as the server does, its bytes kept nowhere; an import started (POST
 * /api/imports/start), which the board records as the server does, with no job behind it to write
 * the rows; and words to a bot's chat or a coding session, their text put in `heard`, taken as the
 * host would take them after `held` when given. The host's answer (its feed) is not played back.
 */
export const serverOver =
	(
		board: Board,
		held: Held | null = null,
		heard: Array<string> = [],
		/** imports started that the board takes and whose answer is lost on the way back: how many more */
		lostStarts: { left: number } | null = null,
	): typeof globalThis.fetch =>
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
				bea(Date.now()),
			)
			return Response.json(board.files.get(id), { status: 201 })
		}
		if (url.pathname === "/api/imports/start" && init?.method === "POST") {
			const { id, source, key, target } = await bodyOf(ImportAsked, init.body)
			board.imports.start(id, source, bea(Date.now()), key, target)
			if (lostStarts !== null && lostStarts.left > 0) {
				lostStarts.left -= 1
				throw new TypeError("Failed to fetch")
			}
			return Response.json(board.imports.get(id))
		}
		// a group made from a page: the board takes it, and its view is answered as the server does
		if (url.pathname === "/api/bots/groups" && init?.method === "POST") {
			const asked = await bodyOf(GroupAsked, init.body)
			const actor = bea(1)
			board.botGroups.create(asked, actor, asked.key)
			return Response.json({ id: asked.id }, { status: 201 })
		}
		// a bot asked to join a group
		const one = /^\/api\/bots\/groups\/([0-9a-z_]+)$/.exec(url.pathname)
		if (one !== null && (init?.method === "GET" || init === undefined)) {
			const actor = bea(1)
			board.opened.mark(actor.by ?? BEA, one[1] ?? "", actor.at)
			const view = board.botGroups.view(one[1] ?? "", actor)
			return Response.json({
				...view,
				members: view.members.map((member) => ({
					bot: member.bot,
					name: board.hosted.nameOf(member.bot) ?? member.bot,
					emoji: board.hosted.get(member.bot)?.emoji ?? "",
					position: member.position,
					chat: member.chat,
					standing: null,
					failure: null,
				})),
				speaking: null,
				waiting: [],
			})
		}
		const joined = /^\/api\/bots\/groups\/([0-9a-z_]+)\/members$/.exec(url.pathname)
		if (joined !== null && init?.method === "POST") {
			const given = await bodyOf(MemberAsked, init.body)
			const actor = bea(1)
			board.botGroups.addMember(joined[1] ?? "", given.bot, actor, given.key)
			return Response.json({}, { status: 202 })
		}
		if (TO_THE_HOST.test(url.pathname) && init?.method === "POST") {
			const { text } = await bodyOf(WordsAsked, init.body)
			heard.push(text)
			// refused: its reason, as the server answers a refusal
			const why =
				held === null
					? null
					: await Effect.runPromise(
							Effect.match(held, {
								onSuccess: () => null,
								onFailure: (refused) => refused.message,
							}),
						)
			return why === null ? Response.json({}) : Response.json({ error: why }, { status: 409 })
		}
		const served = SERVER(board)
		const isServerPath = (path: string): path is keyof typeof served => Object.hasOwn(served, path)
		return isServerPath(url.pathname)
			? Response.json(served[url.pathname])
			: new Response(null, { status: 404 })
	}

/** The app's services as `entry.ts` gives them, over the board; the router and host a test's. */
export const appLayer = (
	at: string,
	{
		board = seeded(),
		held = null,
		lost = null,
		marks = null,
		lostStarts = null,
		heard = [],
		history,
	}: {
		readonly board?: Board
		readonly held?: Held | null
		/** the answer to a message posted is lost after the board took it: see `clientOver` */
		readonly lost?: Held | null
		/** the reader's marks wait for this, or fail: see `clientOver` */
		readonly marks?: Held | null
		/** the answer to the next so many imports started is lost: see `serverOver` */
		readonly lostStarts?: { left: number } | null
		/** where the words sent to the agents' host are put */
		readonly heard?: Array<string>
		/** the browser's history, when a test reads what is written to it */
		readonly history?: ReturnType<typeof Router.memoryHistory>
	} = {},
) =>
	servicesOver(clientOver(board, held, lost, marks)).pipe(
		Layer.provide(Layer.succeed(FetchHttpClient.Fetch, serverOver(board, held, heard, lostStarts))),
		Layer.provideMerge(FollowLink.layer),
		Layer.provideMerge(BackOr.layer),
		Layer.provideMerge(Router.memory({ routes: AppRoute, url: at, history })),
		// the host the play makes by itself, here to be read: where the focus is
		Layer.provideMerge(TestHtmlHost.layer()),
		// every entry kept, so no failure early in a mount scrolls out before it is read
		Layer.provideMerge(TestHost.layer({ logSize: 100_000 })),
	)

/** The whole app at the route its layer opens, settled. */
export const opened = Effect.tap(wholeApp, () => TestHost.settle)

/** How many entries before a failure its timeline tells: what led to it, without the whole mount. */
const BEFORE_A_FAILURE = 60

/**
 * What failed while the app ran, as its log says: a component, or a layer one was given. A
 * failure a parent handled does not fail `settle`, so it is read here. Empty when nothing failed;
 * otherwise each failure, then what led to the first, in order.
 */
export const failuresIn = (log: ReadonlyArray<MessageLog.Entry>) => {
	const isFailure = (entry: MessageLog.Entry) =>
		entry._tag === "Failed" || entry._tag === "LayerFailed"
	const first = log.findIndex(isFailure)
	if (first === -1) {
		return ""
	}
	const led = log.slice(Math.max(0, first - BEFORE_A_FAILURE), first + 1)
	return `${TestHost.formatLog(log.filter(isFailure))}\n\nWhat led to the first:\n${TestHost.formatTimeline(led)}`
}

export const main = HtmlLocator.role("main")

/** The dialogs, menus, pickers and lists of choices drawn on the page. */
export const overlays = (root: TestHost.TestElement) => [
	...Locator.all(root, HtmlLocator.role("dialog")),
	...Locator.all(root, HtmlLocator.role("alertdialog")),
	...Locator.all(root, HtmlLocator.role("menu")),
	...Locator.all(root, HtmlLocator.role("listbox")),
]

/** Where the focus is, in words: its tag, role and name. */
export const focusIn = (root: TestHost.TestElement) =>
	Effect.map(TestHtmlHost.TestHtmlHost, (host) => {
		const at = host.activeElement()
		return at === undefined
			? "nothing"
			: `${at.tag}${at.attrs["role"] === undefined ? "" : `[${at.attrs["role"]}]`} "${HtmlLocator.nameOf(root, at) ?? ""}"`
	})

/**
 * A WebSocket that never opens. The pulse and who-is-here ride one in a browser; while it is down
 * the page asks the board instead, as it does when a real socket is down.
 */
class ClosedSocket extends EventTarget {
	readonly readyState = 3
	send() {}
	close() {}
}

/**
 * What the app takes from the browser beyond the DOM the test host draws, each as the smallest
 * real stand-in: call in `beforeEach`, and `vi.unstubAllGlobals()` in `afterEach`.
 *   location: the page's own address (the live line's URL, starred links, a notice's site)
 *   WebSocket: the live line (pulse, who is here, thread nudges), here one that never opens
 *   window: its pagehide, which closes the live line as the page goes
 *   navigator: its clipboard (here one that takes the text and keeps nothing), and its platform
 *     and userAgent, which say which keys to show (here a Mac's)
 */
export const standInBrowser = () => {
	vi.stubGlobal("location", new URL("http://localhost/"))
	vi.stubGlobal("WebSocket", ClosedSocket)
	vi.stubGlobal("window", new EventTarget())
	vi.stubGlobal("navigator", {
		platform: "MacIntel",
		userAgent: "Mozilla/5.0 (Macintosh)",
		clipboard: { writeText: () => Promise.resolve(), readText: () => Promise.resolve("") },
	})
}
