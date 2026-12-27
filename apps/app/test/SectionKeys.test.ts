import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, describe, it, vi } from "vitest"
import { SendToBot } from "../src/bots/Chat.ts"
import { BotKeys } from "../src/bots/BotKeys.ts"
import { CodeKeys } from "../src/CodeKeys.ts"
import { SendCode } from "../src/CodeSend.ts"
import { ANYWHERE, keysFor } from "../src/KeysList.ts"
import { BOT_ACTS, CODE_ACTS } from "../src/PageActs.ts"
import { Search } from "../src/Search.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"
import type { Seeded } from "./world.ts"

// The keys of Code's pages and of Bots', each pressed on a real board in memory, and the same acts
// and what they open found in Search.

/** What each stop was sent to: the one edge replaced. */
const stops = () => {
	const sent: Array<string> = []
	const stop = ({ id, text }: { readonly id: string; readonly text: string | null }) =>
		Effect.sync(() => {
			if (text === null) {
				sent.push(id)
			}
			return null
		})
	return {
		sent,
		layer: Layer.merge(
			SendCode.toLayer(Effect.succeed(stop)),
			SendToBot.toLayer(Effect.succeed(stop)),
		),
	}
}

type At =
	| { readonly section: "Code"; readonly session: string | null }
	| { readonly section: "Bots"; readonly bot: string | null; readonly chat: string | null }

/** A section's keys beside Search, as the shell has them. */
const pageAt = (at: At) =>
	Html.component({
		name: "SectionPage",
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					Toaster(h, {
						children: h.div.children(
							Search(h, {
								key: "search",
								props: {
									acts: at,
								},
							}),
							at.section === "Code"
								? CodeKeys(h, { key: "keys", props: { session: at.session } })
								: BotKeys(h, {
										key: "keys",
										props: { bot: at.bot, chat: at.chat, home: at.bot !== null },
									}),
						),
					}),
			}),
	})

const opened = (at: At) =>
	Effect.gen(function* () {
		const page = yield* HtmlPlay.make(pageAt(at), {})
		const router = yield* Effect.service(Router.Router)
		return { page, url: () => router.location().url }
	})

const option = (name: string) => HtmlLocator.role("option", { name: new RegExp(`^${name}`, "u") })

/** Four of Bea's sessions: two in no project, the second asking; one in a project; one that ended. */
const sessions = (board: Seeded) => {
	const bea = person(BEA, 2)
	board.projects.create({ id: "p1", title: "Launch" }, bea, "p1")
	board.projects.edit("p1", "repo", null, "https://github.com/acme/web", bea, "r1")
	board.issues.file({ id: "i1", title: "Ship it", status: "todo" }, bea, "i1")
	const host = (id: string, title: string, project: string | null, at: number, issue?: string) => {
		const by = person(BEA, at)
		board.code.host(
			{ id, title, project, prompt: title, ...(issue === undefined ? {} : { issue }) },
			by,
			`k${id}`,
			null,
		)
		board.code.attach(id, `run_${id}`, by, `a${id}`)
	}
	host("ended", "Fix the login", null, 3)
	board.code.finished("ended", 4, "finished")
	host("inproject", "Speed up", "p1", 5, "i1")
	board.code.stood("inproject", "idle", 6)
	host("asking", "Rename the thing", null, 7)
	board.code.stood("asking", "waiting", 8)
	host("working", "Write the docs", null, 9)
	board.code.stood("working", "working", 10)
	board.pullRequests.seen(
		{
			repo: "acme/web",
			number: 417,
			title: "Speed",
			url: "https://github.com/acme/web/pull/417",
			state: "open",
			body: "",
			branch: "kira/inproject",
		},
		100,
	)
}

const codeAt = (session: string | null) => {
	const { layer, board } = world(sessions, ["sonnet"])
	const stopped = stops()
	return {
		board,
		sent: stopped.sent,
		at: { section: "Code", session } as const,
		layer: Layer.mergeAll(layer, TestClock.layer(), stopped.layer),
	}
}

afterEach(() => {
	vi.unstubAllGlobals()
})

describe("Code's keys", () => {
	/** Where a key leads from a session's page. */
	const leads = (session: string | null, key: string) => {
		const { layer, at } = codeAt(session)
		return Effect.gen(function* () {
			const { page, url } = yield* opened(at)
			yield* page.press(key)
			return url()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	}

	// N starts one, J and K go down and up the sidebar's list, round at its ends; U goes to the one that
	// needs you, D to the open one's changes. Each opens the app: one a test, for its own time limit
	it.each([
		["n", "working", "/code"],
		["j", "working", "/code/asking"],
		["j", "asking", "/code/inproject"],
		["j", "inproject", "/code/ended"],
		["j", "ended", "/code/working"],
		["k", "working", "/code/ended"],
		["j", null, "/code/working"],
		["u", "ended", "/code/asking"],
		["d", "working", "/code/working/changes"],
	] as const)("%s from %s leads to %s", async (key, session, to) => {
		assert.strictEqual(await leads(session, key), to)
	})

	it("O opens its pull request in a tab, or says it has none", async () => {
		const open = vi.fn<(href: string) => void>()
		vi.stubGlobal("window", Object.assign(new EventTarget(), { open }))
		await leads("inproject", "o")
		assert.deepStrictEqual(
			open.mock.calls.map(([href]) => href),
			["https://github.com/acme/web/pull/417"],
		)
		await leads("working", "o")
		assert.strictEqual(open.mock.calls.length, 1)
	})

	it("Escape twice stops the agent, from the box too; once, or where nothing runs, does nothing", async () => {
		const working = codeAt("working")
		await Effect.gen(function* () {
			const { page } = yield* opened(working.at)
			yield* page.press("Escape", { editable: true })
			assert.deepStrictEqual(working.sent, [])
			yield* page.press("Escape", { editable: true })
			assert.deepStrictEqual(working.sent, ["working"])
		}).pipe(Effect.scoped, Effect.provide(working.layer), Effect.runPromise)
		const rests = codeAt("inproject")
		await Effect.gen(function* () {
			const { page } = yield* opened(rests.at)
			yield* page.press("Escape")
			yield* page.press("Escape")
			assert.deepStrictEqual(rests.sent, [])
		}).pipe(Effect.scoped, Effect.provide(rests.layer), Effect.runPromise)
	})

	it("R marks one that ended reviewed, and not one that goes on; Shift A archives it", async () => {
		const ended = codeAt("ended")
		await Effect.gen(function* () {
			const { page } = yield* opened(ended.at)
			yield* page.press("r")
			assert.isTrue(ended.board.code.get("ended")?.reviewed)
			yield* page.press("A", { shift: true })
			assert.isTrue(ended.board.code.get("ended")?.archived)
		}).pipe(Effect.scoped, Effect.provide(ended.layer), Effect.runPromise)
		const working = codeAt("working")
		await Effect.gen(function* () {
			const { page } = yield* opened(working.at)
			yield* page.press("r")
			assert.isFalse(working.board.code.get("working")?.reviewed)
			yield* page.expect(Locator.text("A session is reviewed once it has ended.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(working.layer), Effect.runPromise)
	})
})

const MAX = `agent_${"d".repeat(32)}`
const OWL = `agent_${"e".repeat(32)}`
const MAXS = `chat_${"1".repeat(32)}`
const OWLS = `chat_${"2".repeat(32)}`

/** Bea's two bots, each with its conversation: Max at work, Owl waiting on her. */
const botsAt = (chat: string | null) => {
	const { layer, board } = world((made) => {
		const bea = person(BEA, 3)
		for (const [id, name, conversation, standing] of [
			[MAX, "Max", MAXS, "working"],
			[OWL, "Owl", OWLS, "waiting"],
		] as const) {
			made.hosted.make({ id, name, emoji: "🦊", instructions: "" }, bea, null)
			made.hosted.made(id, { agent: `host-${name}`, vault: "host-vault", keyDigest: name }, 4)
			made.hosted.startChat({ id: conversation, bot: id, text: "Hello", main: true }, bea)
			made.hosted.attach(conversation, `run_${name}`, 4)
			made.hosted.stood(conversation, standing, 5)
		}
	})
	const stopped = stops()
	return {
		board,
		sent: stopped.sent,
		at: { section: "Bots", bot: null, chat } as const,
		layer: Layer.mergeAll(layer, TestClock.layer(), stopped.layer),
	}
}

describe("Bots' keys", () => {
	it.each([
		{ bot: `agent_${"9".repeat(32)}`, chat: null },
		{ bot: null, chat: `chat_${"9".repeat(32)}` },
	])("offers no conversation commands on an unavailable link %o", async (missing) => {
		const { at, layer } = botsAt(null)
		await Effect.gen(function* () {
			const { page } = yield* opened({ ...at, ...missing })
			yield* page.press("k", { meta: true })
			yield* page.expect(option("Next bot that needs you")).toExist()
			yield* page.expect(option("Write to the bot")).toBeAbsent()
			yield* page.expect(option("Stop the bot")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("stops the open conversation from Search", async () => {
		const { at, layer, sent } = botsAt(MAXS)
		await Effect.gen(function* () {
			const { page } = yield* opened(at)
			yield* page.press("k", { meta: true })
			yield* page.click(option("Stop the bot"))
			assert.deepStrictEqual(sent, [MAXS])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it.each(["M", "Search"])(
		"opens the bot’s existing conversation to write from %s",
		async (from) => {
			const { at, layer } = botsAt(null)
			await Effect.gen(function* () {
				const { page, url } = yield* opened({ ...at, bot: OWL })
				if (from === "M") {
					yield* page.press("m")
				} else {
					yield* page.press("k", { meta: true })
					yield* page.expect(option("Stop the bot")).toBeAbsent()
					yield* page.click(option("Write to the bot"))
				}
				assert.strictEqual(url(), `/bots/chats/${OWLS}?write=1`)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		},
	)

	it("Command and a number opens the bot at that place, while typing too; U the one that needs you", async () => {
		const { at, layer } = botsAt(null)
		await Effect.gen(function* () {
			const { page, url } = yield* opened(at)
			// as the sidebar lists them: each in its own place, whatever it does
			yield* page.press("2", { meta: true, editable: true })
			assert.strictEqual(url(), `/bots/chats/${OWLS}`)
			yield* page.press("1", { meta: true })
			assert.strictEqual(url(), `/bots/chats/${MAXS}`)
			yield* page.press("u")
			assert.strictEqual(url(), `/bots/chats/${OWLS}`)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("Escape twice stops the open bot", async () => {
		const { at, layer, sent } = botsAt(MAXS)
		await Effect.gen(function* () {
			const { page } = yield* opened(at)
			yield* page.press("Escape")
			assert.deepStrictEqual(sent, [])
			yield* page.press("Escape")
			assert.deepStrictEqual(sent, [MAXS])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("M puts the caret in the bot's box", async () => {
		const focus = vi.fn<() => void>()
		vi.stubGlobal("document", { documentElement: { dir: "" }, querySelector: () => ({ focus }) })
		const { at, layer } = botsAt(MAXS)
		await Effect.gen(function* () {
			const { page } = yield* opened(at)
			yield* page.press("m")
			assert.strictEqual(focus.mock.calls.length, 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("the acts elsewhere", () => {
	it("are on the keys sheet of their section, none a key that works anywhere", () => {
		const anywhere = new Set(ANYWHERE.flatMap(({ keys }) => keys))
		for (const [page, acts] of [
			["code", CODE_ACTS],
			["bots", BOT_ACTS],
		] as const) {
			const listed = keysFor(page).flatMap(({ entries }) => entries.map(({ does }) => does))
			for (const act of acts) {
				assert.include(listed, act.does)
				assert.isFalse(act.keys.some((key) => anywhere.has(key)))
			}
			assert.strictEqual(new Set(acts.map(({ keys }) => keys.join(" "))).size, acts.length)
		}
	})

	it.each(["missing", "teammate"])("omits owner commands for a %s session", async (id) => {
		const { layer, at, board } = codeAt(id)
		if (id === "teammate") {
			board.code.host(
				{ id, title: "Ada's code", project: null, prompt: "Make it" },
				person("ada@example.com", 20),
				"a20",
				null,
			)
		}
		await Effect.gen(function* () {
			const { page } = yield* opened(at)
			yield* page.press("k", { meta: true })
			yield* page.expect(option("Next session that needs you")).toExist()
			yield* page.expect(option("Stop the agent")).toBeAbsent()
			yield* page.expect(option("Mark session reviewed")).toBeAbsent()
			const changes = page.expect(option("Open session changes"))
			if (id === "teammate") {
				yield* changes.toExist()
			} else {
				yield* changes.toBeAbsent()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("are done from Search, and only offered on a session where one is open", async () => {
		const open = codeAt("working")
		await Effect.gen(function* () {
			const { page } = yield* opened(open.at)
			yield* page.press("k", { meta: true })
			for (const act of CODE_ACTS) {
				if (act.offered !== undefined) {
					yield* page.expect(option(act.offered.label)).toExist()
				}
			}
			yield* page.click(option("Stop the agent"))
			assert.deepStrictEqual(open.sent, ["working"])
		}).pipe(Effect.scoped, Effect.provide(open.layer), Effect.runPromise)
		const none = codeAt(null)
		await Effect.gen(function* () {
			const { page } = yield* opened(none.at)
			yield* page.press("k", { meta: true })
			yield* page.expect(option("Next session that needs you")).toExist()
			yield* page.expect(option("Stop the agent")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(none.layer), Effect.runPromise)
	})

	it("Search finds a session by its title, branch, pull request and issue, and a bot by its name", async () => {
		const code = codeAt(null)
		const box = HtmlLocator.role("combobox", { name: "Search" })
		await Effect.gen(function* () {
			const { page } = yield* opened(code.at)
			yield* page.press("k", { meta: true })
			for (const words of ["speed up", "kira/inproject", "#417", "417", "KIR-1"]) {
				yield* page.type(box, words)
				yield* TestClock.adjust("200 millis")
				yield* TestHost.settle
				yield* page.expect(option("Speed up")).toHaveAttribute("href", "/code/inproject")
			}
		}).pipe(Effect.scoped, Effect.provide(code.layer), Effect.runPromise)
		const bots = botsAt(null)
		await Effect.gen(function* () {
			const { page } = yield* opened(bots.at)
			yield* page.press("k", { meta: true })
			yield* page.type(box, "owl")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page.expect(option("Owl")).toHaveAttribute("href", `/bots/chats/${OWLS}`)
		}).pipe(Effect.scoped, Effect.provide(bots.layer), Effect.runPromise)
	})
})
