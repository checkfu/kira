import type { MachineConversations } from "@kira/board/MachineConversations"
import {
	NAMES,
	FOLLOW_UP_PICTURES,
	RUNS_BOTS,
	ACTS_IN_FOLDERS,
	RUNS_PROGRAMS,
	ACP_SESSIONS,
	ARRANGES,
	TAKES_SERVERS,
	CHECKS_PROGRAM,
	KEEPS_TURNS,
	READS_FILES,
	LANDS,
	LANDS_PULL,
	MERGES_LATER,
	LANDS_EACH,
	COMMITS,
	COMMITS_AT_REST,
	PULL_WORDS,
	LISTS_BRANCHES,
	LISTS_CONVERSATIONS,
	NAMES_FOLDER,
	PICKS_ELEMENTS,
	REVIEWS,
	SHELLS,
	packView,
	REASON_MOST,
	SAID_PICTURE_MOST,
	readFromMachine,
	readToMachine,
	readToPage,
	unpackView,
} from "@kira/wire/Machine"
import type { MergeOutcome, PullPushOutcome, PushOutcome, Size } from "@kira/wire/Machine"
import type {
	FilesTold,
	FolderActTold,
	PickTold,
	ShellsTold,
	StartBranches,
	TurnTold,
} from "@kira/wire/MachineApi"
import { DATA_LINE } from "@kira/wire/DataLine"
import { assert, describe, it } from "@effect/vitest"
import { SILENT_AFTER } from "../src/MachinePing.ts"
import { ASKS_MOST, makeRelay } from "../src/Relay.ts"
import type {
	ArrangeAnswer,
	ForgetAnswer,
	LandAnswer,
	PageLine,
	PatchAnswer,
	SayAnswer,
	ModeAnswer,
	StopAnswer,
} from "../src/Relay.ts"

const KEYS = new TextEncoder().encode("ls\r")
const SHELL = `shell_${"a".repeat(16)}`
const SIZE = JSON.stringify({ _tag: "size", cols: 80, rows: 24 })

const said = (line: { readonly heard: Array<string | Uint8Array> }) =>
	line.heard.flatMap((message) => (typeof message === "string" ? [readToPage(message)] : []))

/** The last bytes sent down the machine's line, with the view they name. */
const lastBytes = (sent: ReadonlyArray<string | Uint8Array>) => {
	const last = sent.at(-1)
	return typeof last === "string" || last === undefined ? undefined : unpackView(last)
}

/** A relay over lines that keep what they were sent. */
const setUp = (
	options: {
		readonly online: boolean
		/** what its connector has said it can do; a current one unless the test says otherwise */
		readonly can?: ReadonlyArray<string>
	} = { online: true },
) => {
	let can = options.can ?? [CHECKS_PROGRAM, SHELLS]
	const sent: Array<string | Uint8Array> = []
	let online = options.online
	let dropped: string | undefined
	let pinged: number | null = null
	const pages: Array<
		PageLine & { readonly heard: Array<string | Uint8Array>; closed: string | undefined }
	> = []
	const relay = makeRelay(
		{
			machine: () =>
				online
					? {
							send: (message) => void sent.push(message),
							close: (reason) => {
								dropped = reason
								online = false
							},
							pinged,
							can,
							saidCan: (said) => {
								can = said
							},
						}
					: undefined,
			pages: () => pages,
		},
		0,
	)
	const page = (view: number) => {
		let size: Size | null = null
		const heard: Array<string | Uint8Array> = []
		const line = {
			view,
			session: "s1",
			shell: SHELL,
			get size() {
				return size
			},
			heard,
			send: (message: string | Uint8Array) => void heard.push(message),
			resized: (next: Size) => {
				size = next
			},
			close: (reason: string) => {
				line.closed = reason
			},
			closed: undefined as string | undefined,
		}
		pages.push(line)
		relay.pageJoined(line)
		return line
	}
	const words = () =>
		sent.flatMap((message) => (typeof message === "string" ? [readToMachine(message)] : []))
	return {
		relay,
		page,
		sent,
		words,
		said,
		dropped: () => dropped,
		/** The connector pinged at this time. */
		pingedAt: (at: number) => {
			pinged = at
		},
		setOnline: (now: boolean) => {
			online = now
		},
	}
}

describe("the relay between a machine and its pages", () => {
	const OPENED = {
		_tag: "open",
		view: 1,
		session: "s1",
		shell: SHELL,
		cols: 80,
		rows: 24,
	} as const

	it("opens a view when its page says its size, and passes on its keys and what it drew", () => {
		const { relay, page, sent, words, said } = setUp()
		const owner = page(1)
		assert.deepStrictEqual(said(owner), [{ _tag: "state", online: true }])
		assert.deepStrictEqual(words(), [])
		relay.pageSaid(owner, SIZE)
		assert.deepStrictEqual(words(), [OPENED])
		relay.pageSaid(owner, KEYS)
		assert.deepStrictEqual(lastBytes(sent), { view: 1, bytes: KEYS })
		relay.pageSaid(owner, JSON.stringify({ _tag: "size", cols: 100, rows: 30 }))
		relay.pageSaid(owner, JSON.stringify({ _tag: "drew", bytes: 512 }))
		assert.deepStrictEqual(words().slice(1), [
			{ _tag: "resize", view: 1, cols: 100, rows: 30 },
			{ _tag: "drew", view: 1, bytes: 512 },
		])
	})

	it("drops keys before the view is open, keys that are too long, and words it cannot read", () => {
		const { relay, page, sent } = setUp()
		const owner = page(1)
		relay.pageSaid(owner, KEYS)
		relay.pageSaid(owner, "not json")
		relay.pageSaid(owner, JSON.stringify({ _tag: "drew", bytes: 1 }))
		relay.pageSaid(owner, JSON.stringify({ _tag: "size", cols: 0, rows: 24 }))
		assert.strictEqual(sent.length, 0)
		relay.pageSaid(owner, SIZE)
		relay.pageSaid(owner, new Uint8Array(64 * 1024 + 1))
		assert.strictEqual(sent.length, 1)
	})

	it("sends a shell's bytes to the one page whose view they name", () => {
		const { relay, page } = setUp()
		const one = page(1)
		const two = page(2)
		relay.machineSaid(packView(2, KEYS))
		assert.deepStrictEqual(
			one.heard.filter((message) => typeof message !== "string"),
			[],
		)
		assert.deepStrictEqual(
			two.heard.filter((message) => typeof message !== "string"),
			[KEYS],
		)
		// a view nobody holds, and a message too short to name one
		relay.machineSaid(packView(9, KEYS))
		relay.machineSaid(new Uint8Array([1, 2]))
	})

	it("tells a page how much of what it is sent was shown before, and when its view is over", () => {
		const { relay, page, said } = setUp()
		const owner = page(2)
		relay.machineSaid(JSON.stringify({ _tag: "opened", view: 2, bytes: 40 }))
		relay.machineSaid(JSON.stringify({ _tag: "closed", view: 2, reason: "The shell ended" }))
		assert.deepStrictEqual(said(owner).slice(1), [
			{ _tag: "opened", bytes: 40 },
			{ _tag: "ended", reason: "The shell ended" },
		])
		assert.strictEqual(owner.closed, "The shell ended")
	})

	it("keeps pages while the machine is away, and opens their views again once it has said it keeps shells", () => {
		const { relay, page, words, said, setOnline } = setUp({ online: false, can: [] })
		const owner = page(1)
		const idle = page(3)
		assert.deepStrictEqual(said(owner), [{ _tag: "state", online: false }])
		relay.pageSaid(owner, SIZE)
		setOnline(true)
		// its line is up and it has not said what it can do: nothing is typed into it blind
		relay.pageSaid(owner, KEYS)
		assert.deepStrictEqual(words(), [])
		relay.machineSaid(JSON.stringify({ _tag: "hello", can: [SHELLS] }))
		assert.deepStrictEqual(words(), [OPENED])
		assert.deepStrictEqual(said(idle).at(-1), { _tag: "state", online: true })
		setOnline(false)
		relay.machineLeft()
		assert.deepStrictEqual(said(owner).at(-1), { _tag: "state", online: false })
	})

	it("says to update a connector from before shells, and sends it no word of them", () => {
		const { relay, page, words, said, setOnline } = setUp({ online: false, can: [] })
		const waited = page(1)
		relay.pageSaid(waited, SIZE)
		setOnline(true)
		relay.machineSaid(JSON.stringify({ _tag: "hello", can: [CHECKS_PROGRAM] }))
		const late = page(2)
		relay.pageLeft(waited)
		assert.deepStrictEqual(words(), [])
		for (const line of [waited, late]) {
			assert.match(JSON.stringify(said(line).at(-1)), /Update the connector/u)
			assert.isDefined(line.closed)
		}
		const heard: Array<LandAnswer<ShellsTold>> = []
		relay.askShells("s1", { _tag: "List" }, (answer) => void heard.push(answer))
		assert.deepStrictEqual(heard, [{ _tag: "Outdated" }])
		assert.deepStrictEqual(words(), [])
	})

	it("asks a machine about a session's shells, and hands back what it said", () => {
		const { relay, words } = setUp()
		const heard: Array<LandAnswer<ShellsTold>> = []
		const want = { _tag: "Open", shell: SHELL } as const
		relay.askShells("s1", want, (answer) => void heard.push(answer))
		assert.deepStrictEqual(words(), [{ _tag: "shells", ask: 1, session: "s1", want }])
		const told = { _tag: "Shells", shells: [{ id: SHELL, number: 1 }] } as const
		relay.machineSaid(JSON.stringify({ _tag: "shelled", ask: 1, told }))
		assert.deepStrictEqual(heard, [{ _tag: "Answered", outcome: told }])
	})

	it("lets go of a machine that has been silent for too long, and takes it back when it dials", () => {
		const { relay, page, said, dropped, pingedAt, setOnline } = setUp()
		const owner = page(1)
		let patch: unknown
		relay.askPatch("s1", "a.txt", (answer) => {
			patch = answer
		})
		pingedAt(1000)
		relay.dropSilent(1000 + SILENT_AFTER)
		assert.isUndefined(dropped())
		relay.dropSilent(1001 + SILENT_AFTER)
		assert.strictEqual(dropped(), "Nothing was heard from this machine")
		assert.deepStrictEqual(said(owner).at(-1), { _tag: "state", online: false })
		// who asked it something is not left waiting
		assert.deepStrictEqual(patch, { _tag: "Offline" })
		setOnline(true)
		relay.machineSaid(JSON.stringify({ _tag: "hello", can: [SHELLS] }))
		assert.deepStrictEqual(said(owner).at(-1), { _tag: "state", online: true })
	})

	it("asks for a data line only of a connector that knows of one, and says which it was", () => {
		const knows = setUp({ online: true, can: [ACP_SESSIONS, DATA_LINE] })
		assert.strictEqual(knows.relay.dial(), "asked")
		assert.deepStrictEqual(knows.sent, [JSON.stringify({ _tag: "dial" })])
		const old = setUp({ online: true, can: [ACP_SESSIONS] })
		assert.strictEqual(old.relay.dial(), "old")
		assert.deepStrictEqual(old.sent, [])
		assert.strictEqual(setUp({ online: false }).relay.dial(), "away")
		// one that has not said yet what it can do is not called old
		assert.strictEqual(setUp({ online: true, can: [] }).relay.dial(), "away")
	})

	it("never takes a connector from before pings for a silent one", () => {
		const { relay, dropped } = setUp()
		relay.dropSilent(Number.MAX_SAFE_INTEGER)
		assert.isUndefined(dropped())
	})

	it("closes a view when its page leaves, and pokes the machine when asked", () => {
		const { relay, page, words } = setUp()
		const owner = page(1)
		const unopened = page(2)
		relay.pageSaid(owner, SIZE)
		relay.pageLeft(owner)
		relay.pageLeft(unopened)
		relay.poke()
		assert.deepStrictEqual(words().slice(1), [{ _tag: "close", view: 1 }, { _tag: "poke" }])
	})

	it("drops every line when what let them open may no longer hold", () => {
		const { relay, page, dropped } = setUp()
		const owner = page(1)
		const other = page(2)
		relay.drop("Access changed")
		assert.deepStrictEqual(
			[owner.closed, other.closed, dropped()],
			["Access changed", "Access changed", "Access changed"],
		)
	})
})

it("never forwards pictures or their caption until the connector promises delivery", () => {
	const old = setUp({ online: true, can: [ACP_SESSIONS] })
	const current = setUp({ online: true, can: [ACP_SESSIONS, FOLLOW_UP_PICTURES] })
	const said = { text: "Look", pictures: [{ kind: "png", data: "AQID" }] } as const
	old.relay.askSay("s1", said, (answer) => assert.strictEqual(answer._tag, "Outdated"))
	assert.deepStrictEqual(old.words(), [])
	current.relay.askSay("s1", said, () => {})
	assert.deepStrictEqual(current.words(), [{ _tag: "say", ask: 1, session: "s1", ...said }])
})
it("never tells anything of a bot's conversation to a connector that doesn't say it runs bots", () => {
	const old = setUp({ online: true, can: [ACP_SESSIONS] })
	const current = setUp({ online: true, can: [ACP_SESSIONS, RUNS_BOTS] })
	const said = { text: "Hello", before: "Your name is Max now." }
	for (const words of [said, { text: "Hello" }]) {
		old.relay.askSay("s1", words, (answer) => assert.strictEqual(answer._tag, "Outdated"), true)
	}
	assert.deepStrictEqual(old.words(), [])
	current.relay.askSay("s1", said, () => {}, true)
	assert.deepStrictEqual(current.words(), [{ _tag: "say", ask: 1, session: "s1", ...said }])
})
it("only asks for tracked names on a capable machine and scopes replies to their request", () => {
	const results: Array<ReadonlyArray<string>> = []
	const collect = (names: ReadonlyArray<string>) => {
		results.push(names)
	}
	const old = setUp()
	old.relay.askNames("s", "login", collect)
	assert.deepStrictEqual(old.words(), [])
	const { relay, words } = setUp({ online: true, can: [NAMES] })
	relay.askNames("s1", "login", collect)
	relay.askNames("s2", "login", collect)
	assert.deepStrictEqual(words(), [
		{ _tag: "names", ask: 1, session: "s1", query: "login" },
		{ _tag: "names", ask: 2, session: "s2", query: "login" },
	])
	relay.machineSaid(JSON.stringify({ _tag: "named", ask: 2, paths: ["b/login"] }))
	relay.machineSaid(JSON.stringify({ _tag: "named", ask: 1, paths: ["a/login"] }))
	assert.deepStrictEqual(results, [[], ["b/login"], ["a/login"]])
})
describe("a changed file asked of a machine", () => {
	const SHOWN = { _tag: "Shown", before: "one\n", after: "two\n" } as const

	it("asks under a number, and gives the machine's answer to whoever asked, once", () => {
		const { relay, words } = setUp()
		const first: Array<PatchAnswer> = []
		const second: Array<PatchAnswer> = []
		relay.askPatch("s1", "src/a.ts", (answer) => void first.push(answer))
		relay.askPatch("s2", "b.md", (answer) => void second.push(answer))
		assert.deepStrictEqual(words(), [
			{ _tag: "patch", ask: 1, session: "s1", path: "src/a.ts" },
			{ _tag: "patch", ask: 2, session: "s2", path: "b.md" },
		])
		// answered out of order: each goes to its own asker
		relay.machineSaid(JSON.stringify({ _tag: "patched", ask: 2, patch: { _tag: "Binary" } }))
		relay.machineSaid(JSON.stringify({ _tag: "patched", ask: 1, patch: SHOWN }))
		assert.deepStrictEqual(first, [{ _tag: "Answered", patch: SHOWN }])
		assert.deepStrictEqual(second, [{ _tag: "Answered", patch: { _tag: "Binary" } }])
		// said again, or under a number nobody asked: it goes nowhere, and no page hears it
		relay.machineSaid(JSON.stringify({ _tag: "patched", ask: 1, patch: SHOWN }))
		relay.machineSaid(JSON.stringify({ _tag: "patched", ask: 99, patch: SHOWN }))
		assert.strictEqual(first.length, 1)
	})

	it("asks it to stop an agent the same way, each answer to its own asker", () => {
		const { relay, words, setOnline } = setUp()
		const stops: Array<StopAnswer> = []
		const files: Array<PatchAnswer> = []
		relay.askStop("s1", (answer) => void stops.push(answer))
		relay.askPatch("s1", "a.ts", (answer) => void files.push(answer))
		assert.deepStrictEqual(words(), [
			{ _tag: "stop", ask: 1, session: "s1" },
			{ _tag: "patch", ask: 2, session: "s1", path: "a.ts" },
		])
		relay.machineSaid(JSON.stringify({ _tag: "patched", ask: 2, patch: SHOWN }))
		relay.machineSaid(JSON.stringify({ _tag: "stopped", ask: 1, outcome: "still_working" }))
		assert.deepStrictEqual(stops, [{ _tag: "Answered", outcome: "still_working" }])
		assert.deepStrictEqual(files, [{ _tag: "Answered", patch: SHOWN }])
		setOnline(false)
		relay.askStop("s1", (answer) => void stops.push(answer))
		assert.deepStrictEqual(stops.at(-1), { _tag: "Offline" })
	})

	it("has an agent work another way only through a connector that says it can", () => {
		const heard: Array<ModeAnswer> = []
		const old = setUp()
		old.relay.askSetting("s1", { _tag: "mode", mode: "plan" }, (answer) => void heard.push(answer))
		assert.deepStrictEqual(heard, [{ _tag: "Outdated" }])
		assert.deepStrictEqual(old.words(), [])
		const { relay, words } = setUp()
		relay.machineSaid(JSON.stringify({ _tag: "hello", can: ["acp_sessions", "sets_mode"] }))
		relay.askSetting("s1", { _tag: "mode", mode: "plan" }, (answer) => void heard.push(answer))
		assert.deepStrictEqual(words(), [{ _tag: "mode", ask: 1, session: "s1", mode: "plan" }])
		relay.machineSaid(JSON.stringify({ _tag: "moded", ask: 1, outcome: "set" }))
		assert.deepStrictEqual(heard.at(-1), { _tag: "Answered", outcome: "set" })
		// a model is asked for only where the connector says it can set one
		const model = { _tag: "option", option: "model", value: "large" } as const
		relay.askSetting("s1", model, (answer) => void heard.push(answer))
		assert.deepStrictEqual(heard.at(-1), { _tag: "Outdated" })
		relay.machineSaid(JSON.stringify({ _tag: "hello", can: ["acp_sessions", "sets_options"] }))
		relay.askSetting("s1", model, (answer) => void heard.push(answer))
		assert.deepStrictEqual(words().at(-1), { ...model, ask: 2, session: "s1" })
	})

	it("asks it to forget a deleted session only of a connector that runs agent sessions, and answers what came of it", () => {
		const heard: Array<ForgetAnswer> = []
		// one built before it runs them is never asked: whether it removed anything, it cannot say
		const old = setUp()
		old.relay.askForget("s1", (answer) => void heard.push(answer))
		assert.deepStrictEqual(old.words(), [])
		const { relay, words, setOnline } = setUp({ online: true, can: [ACP_SESSIONS] })
		relay.askForget("s1", (answer) => void heard.push(answer))
		relay.askForget("s2", (answer) => void heard.push(answer))
		relay.askForget("s3", (answer) => void heard.push(answer))
		assert.deepStrictEqual(words(), [
			{ _tag: "forget", ask: 1, session: "s1" },
			{ _tag: "forget", ask: 2, session: "s2" },
			{ _tag: "forget", ask: 3, session: "s3" },
		])
		const left = {
			_tag: "Left",
			left: [{ _tag: "Branch", name: "kira/s1", at: "/Users/bea/code/web" }],
		} as const
		relay.machineSaid(JSON.stringify({ _tag: "forgotten", ask: 1, outcome: left }))
		// a connector from before it said what came of it: taken as having forgotten all
		relay.machineSaid(JSON.stringify({ _tag: "forgotten", ask: 2 }))
		// one built before this word answers "stopped": what went of the rest, it does not say
		relay.machineSaid(JSON.stringify({ _tag: "stopped", ask: 3, outcome: "stopped" }))
		setOnline(false)
		relay.askForget("s4", (answer) => void heard.push(answer))
		assert.deepStrictEqual(heard, [
			{ _tag: "Outdated" },
			{ _tag: "Left", left: left.left },
			{ _tag: "Forgotten" },
			{ _tag: "Outdated" },
			{ _tag: "Offline" },
		])
	})

	it("never sends branch reviews or reviewed pushes to an older connector", () => {
		const heard: Array<string> = []
		const old = setUp({ online: true, can: [LANDS] })
		old.relay.askReview("s1", (answer) => void heard.push(answer._tag))
		old.relay.askPush("s1", null, (answer) => void heard.push(answer._tag), "a".repeat(64))
		assert.deepStrictEqual(old.words(), [])
		const { relay, words } = setUp({ online: true, can: [REVIEWS] })
		relay.askReview("s1", (answer) => void heard.push(answer._tag))
		assert.deepStrictEqual(words(), [{ _tag: "review", session: "s1", ask: 1 }])
		relay.machineSaid(
			JSON.stringify({
				_tag: "reviewed",
				ask: 1,
				outcome: { _tag: "Refused", why: "no_worktree", said: "" },
			}),
		)
		assert.deepStrictEqual(heard, ["Outdated", "Outdated", "Answered"])
	})

	it("names one of several repositories only to a connector that knows which is meant", () => {
		const heard: Array<string> = []
		const as = { title: "Go" }
		const can = [LANDS, REVIEWS, COMMITS, COMMITS_AT_REST, PULL_WORDS]
		const request = { snapshot: "a".repeat(64), message: "Go", paths: ["a.txt"] }
		const ask = ({ relay }: ReturnType<typeof setUp>, repo?: string) => {
			relay.askReview("s1", (answer) => void heard.push(answer._tag), repo)
			relay.askCommit("s1", request, true, (answer) => void heard.push(answer._tag), repo)
			relay.askPush("s1", null, (answer) => void heard.push(answer._tag), undefined, as, repo)
		}
		const old = setUp({ online: true, can })
		ask(old, "api")
		assert.deepStrictEqual(heard, ["Outdated", "Outdated", "Outdated"])
		assert.deepStrictEqual(old.words(), [])
		const now = setUp({ online: true, can: [...can, LANDS_EACH] })
		ask(now, "api")
		assert.deepStrictEqual(now.words(), [
			{ _tag: "review", ask: 1, session: "s1", repo: "api" },
			{ _tag: "commit", ask: 2, session: "s1", request, repo: "api" },
			{ _tag: "push", ask: 3, session: "s1", fixes: null, as, repo: "api" },
		])
	})

	it("has it push only when its connector can, and knows a push it never heard the end of", () => {
		const heard: Array<LandAnswer<PushOutcome>> = []
		const old = setUp()
		old.relay.askPush("s1", null, (answer) => void heard.push(answer))
		assert.deepStrictEqual(old.words(), [])
		const { relay, words, setOnline } = setUp({ online: true, can: [LANDS] })
		relay.askPush("s1", "KIR-12", (answer) => void heard.push(answer))
		assert.deepStrictEqual(words(), [{ _tag: "push", ask: 1, session: "s1", fixes: "KIR-12" }])
		const outcome = { _tag: "Opened", url: "https://github.com/acme/web/pull/7", left: 0 } as const
		relay.machineSaid(JSON.stringify({ _tag: "pushed", ask: 1, outcome }))
		relay.askPush("s1", null, (answer) => void heard.push(answer))
		setOnline(false)
		relay.machineLeft()
		relay.askPush("s1", null, (answer) => void heard.push(answer))
		assert.deepStrictEqual(heard, [
			{ _tag: "Outdated" },
			{ _tag: "Answered", outcome },
			{ _tag: "Unanswered" },
			{ _tag: "Offline" },
		])
	})

	it("asks how it is set up only of a connector that says it can be", () => {
		const heard: Array<ArrangeAnswer> = []
		const asking = { change: null, title: null }
		const old = setUp()
		old.relay.askArrange(asking, (answer) => void heard.push(answer))
		assert.deepStrictEqual(old.words(), [])
		const { relay, words } = setUp({ online: true, can: [ARRANGES] })
		relay.askArrange(asking, (answer) => void heard.push(answer))
		assert.deepStrictEqual(words(), [{ _tag: "arrange", ask: 1, ...asking }])
		const arranged = { _tag: "Refused", why: "missing" } as const
		relay.machineSaid(JSON.stringify({ _tag: "arranged", ask: 1, arranged }))
		assert.deepStrictEqual(heard, [{ _tag: "Outdated" }, { _tag: "Answered", arranged }])
	})

	it("shows an app to pick from only on a connector that says it can", () => {
		const heard: Array<LandAnswer<PickTold>> = []
		const want = { run: "r1", port: 39_400, to: "https://kira.example" }
		const old = setUp()
		old.relay.askPick("s1", want, (answer) => void heard.push(answer))
		assert.deepStrictEqual(old.words(), [])
		const { relay, words } = setUp({ online: true, can: [PICKS_ELEMENTS] })
		relay.askPick("s1", want, (answer) => void heard.push(answer))
		assert.deepStrictEqual(words(), [{ _tag: "pick", ask: 1, session: "s1", want }])
		// one from before kira passed on what is asked of it says nothing of that
		const told = { _tag: "Picking", port: 50_001, token: "t1" } as const
		relay.machineSaid(JSON.stringify({ _tag: "picking", ask: 1, told }))
		assert.deepStrictEqual(heard, [
			{ _tag: "Outdated" },
			{ _tag: "Answered", outcome: { ...told, relayed: false } },
		])
	})

	it("has a tool server tried only by a connector that says it can", () => {
		const heard: Array<ArrangeAnswer> = []
		const server = { _tag: "Program", name: "notes", command: "n", args: [], values: [] } as const
		const asking = { change: { _tag: "TestServer", project: "p1", server }, title: null } as const
		const before = setUp({ online: true, can: [ARRANGES] })
		before.relay.askArrange(asking, (answer) => void heard.push(answer))
		assert.deepStrictEqual(before.words(), [])
		const { relay, words } = setUp({ online: true, can: [ARRANGES, TAKES_SERVERS] })
		relay.askArrange(asking, (answer) => void heard.push(answer))
		assert.deepStrictEqual(words(), [{ _tag: "arrange", ask: 1, ...asking }])
		assert.deepStrictEqual(heard, [{ _tag: "Outdated" }])
	})

	it("has a bot's program tried only by a connector that says it runs one", () => {
		const heard: Array<ArrangeAnswer> = []
		const server = { _tag: "Program", name: "notes", command: "n", args: [], values: [] } as const
		const id = `program_${"1".repeat(32)}`
		const asking = { change: { _tag: "TestProgram", id, server }, title: null } as const
		const before = setUp({ online: true, can: [ARRANGES, TAKES_SERVERS] })
		before.relay.askArrange(asking, (answer) => void heard.push(answer))
		assert.deepStrictEqual(before.words(), [])
		const { relay, words } = setUp({ online: true, can: [ARRANGES, RUNS_PROGRAMS] })
		relay.askArrange(asking, (answer) => void heard.push(answer))
		assert.deepStrictEqual(words(), [{ _tag: "arrange", ask: 1, ...asking }])
		assert.deepStrictEqual(heard, [{ _tag: "Outdated" }])
	})

	it("asks for a project's branches only of a connector that says it lists them", () => {
		const heard: Array<LandAnswer<StartBranches>> = []
		const of = { project: "p1", repo: "https://github.com/acme/web" }
		// one that is set up from kira, but built before this, is never asked
		const before = setUp({ online: true, can: [ARRANGES] })
		before.relay.askBranches(of, (answer) => void heard.push(answer))
		assert.deepStrictEqual(before.words(), [])
		const { relay, words } = setUp({ online: true, can: [LISTS_BRANCHES] })
		relay.askBranches(of, (answer) => void heard.push(answer))
		assert.deepStrictEqual(words(), [{ _tag: "branches", ask: 1, ...of }])
		const told = {
			_tag: "Listed",
			branches: [{ name: "release/2.1", at: 100, here: false }],
			fresh: true,
		} as const
		relay.machineSaid(JSON.stringify({ _tag: "branched", ask: 1, told }))
		assert.deepStrictEqual(heard, [{ _tag: "Outdated" }, { _tag: "Answered", outcome: told }])
	})

	it("asks for an agent's conversations only of a connector that says it lists them", () => {
		const heard: Array<LandAnswer<MachineConversations>> = []
		const of = { project: "p1", repo: "https://github.com/acme/web", agent: "codex" }
		const before = setUp({ online: true, can: [ARRANGES, LISTS_BRANCHES] })
		before.relay.askConversations(of, (answer) => void heard.push(answer))
		assert.deepStrictEqual(before.words(), [])
		const { relay, words } = setUp({ online: true, can: [LISTS_CONVERSATIONS] })
		relay.askConversations(of, (answer) => void heard.push(answer))
		assert.deepStrictEqual(words(), [{ _tag: "conversations", ask: 1, ...of }])
		const told = {
			_tag: "Listed",
			folder: "/work/web",
			conversations: [{ id: "one", title: null, at: 100 }],
		} as const
		relay.machineSaid(JSON.stringify({ _tag: "conversed", ask: 1, told }))
		assert.deepStrictEqual(heard, [{ _tag: "Outdated" }, { _tag: "Answered", outcome: told }])
	})

	it("asks for the names of a project's files only of a connector that says it names them", () => {
		const heard: Array<ReadonlyArray<string>> = []
		const of = { project: "p1", repo: "https://github.com/acme/web" }
		const before = setUp({ online: true, can: [ARRANGES] })
		before.relay.askFolderNames(of, "log", (paths) => void heard.push(paths))
		assert.deepStrictEqual(before.words(), [])
		const { relay, words } = setUp({ online: true, can: [NAMES_FOLDER] })
		relay.askFolderNames(of, "log", (paths) => void heard.push(paths))
		assert.deepStrictEqual(words(), [{ _tag: "folderNames", ask: 1, ...of, query: "log" }])
		relay.machineSaid(JSON.stringify({ _tag: "named", ask: 1, paths: ["app/login.ts"] }))
		assert.deepStrictEqual(heard, [[], ["app/login.ts"]])
	})

	it("has it push onto a pull request's branch only when its connector says it can", () => {
		const heard: Array<LandAnswer<PullPushOutcome>> = []
		// one that lands, but built before this, is never asked
		const before = setUp({ online: true, can: [LANDS] })
		before.relay.askPushTo("s1", 7, "fix/login", (answer) => void heard.push(answer))
		assert.deepStrictEqual(before.words(), [])
		const { relay, words } = setUp({ online: true, can: [LANDS, LANDS_PULL] })
		relay.askPushTo("s1", 7, "fix/login", (answer) => void heard.push(answer))
		assert.deepStrictEqual(words(), [
			{ _tag: "pushTo", ask: 1, session: "s1", number: 7, branch: "fix/login" },
		])
		relay.machineSaid(
			JSON.stringify({ _tag: "pushedTo", ask: 1, outcome: { _tag: "Pushed", left: 0 } }),
		)
		assert.deepStrictEqual(heard, [
			{ _tag: "Outdated" },
			{ _tag: "Answered", outcome: { _tag: "Pushed", left: 0 } },
		])
	})

	it("leaves a merge to the code host only by a connector that knows how", () => {
		const heard: Array<LandAnswer<MergeOutcome>> = []
		const pull = {
			repo: "acme/web",
			number: 7,
			method: "squash",
			head: "a".repeat(40),
			later: true,
		} as const
		// one from before would read over `later` and merge at once
		const before = setUp({ online: true, can: [LANDS] })
		before.relay.askMerge("s1", pull, (answer) => void heard.push(answer))
		assert.deepStrictEqual(before.words(), [])
		assert.deepStrictEqual(heard, [{ _tag: "Outdated" }])
		const { relay, words } = setUp({ online: true, can: [LANDS, MERGES_LATER] })
		relay.askMerge("s1", pull, (answer) => void heard.push(answer))
		assert.deepStrictEqual(words(), [{ _tag: "merge", ask: 1, session: "s1", pull }])
	})

	it("asks about a session's turns only of a connector that keeps them", () => {
		const heard: Array<LandAnswer<TurnTold>> = []
		const before = setUp({ online: true, can: [LANDS] })
		before.relay.askTurns("s1", { _tag: "List" }, (answer) => void heard.push(answer))
		assert.deepStrictEqual(before.words(), [])
		const { relay, words } = setUp({ online: true, can: [KEEPS_TURNS] })
		relay.askTurns("s1", { _tag: "Read", turn: 2 }, (answer) => void heard.push(answer))
		assert.deepStrictEqual(words(), [
			{ _tag: "turns", ask: 1, session: "s1", want: { _tag: "Read", turn: 2 } },
		])
		const told = { _tag: "Not", why: "gone" } as const
		relay.machineSaid(JSON.stringify({ _tag: "turned", ask: 1, told }))
		assert.deepStrictEqual(heard, [{ _tag: "Outdated" }, { _tag: "Answered", outcome: told }])
	})

	it("reads a session's files only of a connector that can", () => {
		const heard: Array<LandAnswer<FilesTold>> = []
		const want = { _tag: "File", path: "/a.ts" } as const
		const before = setUp({ online: true, can: [KEEPS_TURNS] })
		before.relay.askFiles("s1", want, (answer) => void heard.push(answer))
		assert.deepStrictEqual(before.words(), [])
		const { relay, words } = setUp({ online: true, can: [READS_FILES] })
		relay.askFiles("s1", want, (answer) => void heard.push(answer))
		assert.deepStrictEqual(words(), [{ _tag: "files", ask: 1, session: "s1", want }])
		// nor asked to write one by a connector that only reads
		const write = { _tag: "Write", path: "/a.ts", was: "a".repeat(64), text: "x" } as const
		const older: Array<LandAnswer<FilesTold>> = []
		relay.askFiles("s1", write, (answer) => void older.push(answer))
		assert.deepStrictEqual(older, [{ _tag: "Outdated" }])
		const told = { _tag: "File", read: { _tag: "Gone", path: "/a.ts" } } as const
		relay.machineSaid(JSON.stringify({ _tag: "filed", ask: 1, told }))
		assert.deepStrictEqual(heard, [{ _tag: "Outdated" }, { _tag: "Answered", outcome: told }])
	})

	it("has a bot act in a folder only by a connector that can, and says when nobody knows if it did", () => {
		const heard: Array<LandAnswer<FolderActTold>> = []
		const asked = {
			id: "act_1",
			project: "project_1",
			act: { _tag: "Run", command: "ls" },
		} as const
		const before = setUp({ online: true, can: [RUNS_BOTS] })
		before.relay.askFolderAct(asked, (answer) => void heard.push(answer))
		assert.deepStrictEqual(before.words(), [])
		const { relay, words, setOnline } = setUp({ online: true, can: [ACTS_IN_FOLDERS] })
		relay.askFolderAct(asked, (answer) => void heard.push(answer))
		assert.deepStrictEqual(words(), [{ _tag: "folderAct", ask: 1, asked }])
		const told = { _tag: "Done", said: "[exit code 0]" } as const
		relay.machineSaid(JSON.stringify({ _tag: "folderActed", ask: 1, told }))
		relay.askFolderAct(asked, (answer) => void heard.push(answer))
		setOnline(false)
		relay.machineLeft()
		relay.askFolderAct(asked, (answer) => void heard.push(answer))
		assert.deepStrictEqual(heard, [
			{ _tag: "Outdated" },
			{ _tag: "Answered", outcome: told },
			{ _tag: "Unanswered" },
			{ _tag: "Offline" },
		])
	})

	it("has it say something to an agent the same way", () => {
		const { relay, words, setOnline } = setUp()
		const heard: Array<SayAnswer> = []
		relay.askSay("s1", { text: "fix it" }, (answer) => void heard.push(answer))
		assert.deepStrictEqual(words(), [{ _tag: "say", ask: 1, session: "s1", text: "fix it" }])
		relay.machineSaid(JSON.stringify({ _tag: "said", ask: 1, outcome: "queued" }))
		setOnline(false)
		relay.askSay("s1", { text: "and this" }, (answer) => void heard.push(answer))
		assert.deepStrictEqual(heard, [{ _tag: "Answered", outcome: "queued" }, { _tag: "Offline" }])
	})

	it("hands no words to a machine that has not said it checks which program it types to", () => {
		const { relay, words } = setUp({ online: true, can: [] })
		const heard: Array<SayAnswer> = []
		const hear = (answer: SayAnswer) => void heard.push(answer)
		assert.isTrue(relay.outdated())
		relay.askSay("s1", { text: "by itself", mode: "rest", byItself: true }, hear)
		relay.askSay("s1", { text: "steered", mode: "steer" }, hear)
		relay.askSay("s1", { text: "sent", mode: "rest" }, hear)
		relay.machineSaid(JSON.stringify({ _tag: "hello", can: ["something_else"] }))
		relay.askSay("s1", { text: "still not", mode: "rest" }, hear)
		assert.deepStrictEqual(
			heard,
			Array.from({ length: 4 }, () => ({ _tag: "Outdated" })),
		)
		assert.deepStrictEqual(words(), [])
		// the connector was updated
		relay.machineSaid(JSON.stringify({ _tag: "hello", can: [CHECKS_PROGRAM] }))
		assert.isFalse(relay.outdated())
		relay.askSay("s1", { text: "now", mode: "rest" }, hear)
		assert.strictEqual(words().length, 1)
	})

	it("does not say a message was not sent when the line goes with the message on it", () => {
		const { relay, setOnline } = setUp()
		const heard: Array<SayAnswer> = []
		relay.askSay("s1", { text: "fix it" }, (answer) => void heard.push(answer))
		setOnline(false)
		relay.machineLeft()
		assert.deepStrictEqual(heard, [{ _tag: "Unanswered" }])
	})

	it("says at once that the line is not up, and tells whoever waits when it goes", () => {
		const { relay, words, setOnline } = setUp({ online: false })
		const heard: Array<PatchAnswer> = []
		relay.askPatch("s1", "a", (answer) => void heard.push(answer))
		assert.deepStrictEqual(heard, [{ _tag: "Offline" }])
		assert.deepStrictEqual(words(), [])
		setOnline(true)
		relay.askPatch("s1", "a", (answer) => void heard.push(answer))
		setOnline(false)
		relay.machineLeft()
		assert.deepStrictEqual(heard, [{ _tag: "Offline" }, { _tag: "Offline" }])
		// its answer, if it ever comes, goes nowhere
		relay.machineSaid(JSON.stringify({ _tag: "patched", ask: 1, patch: SHOWN }))
		assert.strictEqual(heard.length, 2)
	})

	it("forgets a question whoever asked gave up on, and never holds more than a few", () => {
		const { relay } = setUp()
		const heard: Array<PatchAnswer> = []
		const giveUp = relay.askPatch("s1", "a", (answer) => void heard.push(answer))
		giveUp()
		relay.machineSaid(JSON.stringify({ _tag: "patched", ask: 1, patch: SHOWN }))
		assert.deepStrictEqual(heard, [])
		// past the most it holds, the oldest is told the line is not up
		const oldest: Array<PatchAnswer> = []
		relay.askPatch("s1", "first", (answer) => void oldest.push(answer))
		for (let more = 0; more < ASKS_MOST; more += 1) {
			relay.askPatch("s1", `f${more}`, () => {})
		}
		assert.deepStrictEqual(oldest, [{ _tag: "Offline" }])
	})

	it("a word about no view is not taken for a page's", () => {
		const { relay, page, said } = setUp()
		const owner = page(1)
		const before = said(owner).length
		relay.machineSaid(JSON.stringify({ _tag: "patched", ask: 1, patch: SHOWN }))
		assert.strictEqual(said(owner).length, before)
		assert.isUndefined(owner.closed)
	})

	it("reads no more of a machine's words than it may say, and still hears that a terminal ended", () => {
		const long = "x".repeat(REASON_MOST + 50)
		assert.deepStrictEqual(
			readFromMachine(JSON.stringify({ _tag: "closed", view: 2, reason: long })),
			{ _tag: "closed", view: 2, reason: "x".repeat(REASON_MOST) },
		)
		assert.deepStrictEqual(readToPage(JSON.stringify({ _tag: "ended", reason: long })), {
			_tag: "ended",
			reason: "x".repeat(REASON_MOST),
		})
		const say = (data: string) =>
			readToMachine(
				JSON.stringify({
					_tag: "say",
					ask: 1,
					session: "s",
					text: "",
					pictures: [{ kind: "png", data }],
				}),
			)
		assert.isDefined(say("A".repeat(SAID_PICTURE_MOST)))
		assert.isUndefined(say("A".repeat(SAID_PICTURE_MOST + 1)))
		const open = (shell: string) =>
			readToMachine(
				JSON.stringify({ _tag: "open", view: 1, session: "s1", shell, cols: 80, rows: 24 }),
			)
		assert.isDefined(open(SHELL))
		assert.isUndefined(open("a.terminal"))
	})
})
