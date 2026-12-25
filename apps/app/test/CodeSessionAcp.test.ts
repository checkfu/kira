import type { CodeEvent } from "@kira/board/CodeFeed"
import { changesOf } from "../src/CodeChanges.ts"
import { AGENT_STARTED_OVER, SAID_BEFORE, firstWaiting, turnsOf } from "../src/CodeRun.ts"
import { describe, expect, it } from "vitest"

// The chat view reads an ACP session's events exactly as it reads a hosted
// session's: these are the events the connector's feed makes (the same ones its
// end-to-end test produces from a real child process), run through the one
// function that draws a session's turns. One turn, said once, with the reply as
// text, the call with its diff, and the result beside it.

const at = (n: number) => `2026-12-17T12:00:0${n}Z`

const events: ReadonlyArray<CodeEvent> = [
	{
		seq: 1,
		id: "e-1",
		at: at(1),
		type: "user.message",
		text: "fix it",
		tool: null,
		toolId: null,
		kind: null,
		isError: false,
		tokens: 0,
	},
	{
		seq: 2,
		id: "e-2",
		at: at(2),
		type: "session.status_running",
		text: "",
		tool: null,
		toolId: null,
		kind: null,
		isError: false,
		tokens: 0,
	},
	{
		seq: 3,
		id: "e-3",
		at: at(3),
		type: "agent.message",
		text: "Looking at it",
		tool: null,
		toolId: null,
		kind: null,
		isError: false,
		tokens: 0,
	},
	{
		seq: 4,
		id: "e-4",
		at: at(4),
		type: "agent.tool_use",
		text: "Edit client.ts",
		tool: "Edit client.ts",
		toolId: "t1",
		kind: "write",
		isError: false,
		tokens: 0,
		change: {
			path: "src/client.ts",
			edits: [{ before: "a\nb\n", after: "a\nc\n" }],
			whole: false,
			cut: false,
		},
	},
	{
		seq: 5,
		id: "e-5",
		at: at(5),
		type: "agent.tool_result",
		text: "",
		tool: null,
		toolId: "t1",
		kind: null,
		isError: false,
		tokens: 0,
	},
	{
		seq: 6,
		id: "e-6",
		at: at(6),
		type: "agent.message",
		text: " done",
		tool: null,
		toolId: null,
		kind: null,
		isError: false,
		tokens: 0,
	},
	{
		seq: 7,
		id: "e-7",
		at: at(7),
		type: "session.status_idle",
		text: "end_turn",
		tool: null,
		toolId: null,
		kind: null,
		isError: false,
		tokens: 0,
	},
]

describe("the chat view on an ACP session's events", () => {
	it("one turn: the reply as text, the call with its diff, its result beside it", () => {
		const turns = turnsOf(events, null, undefined, "a coding session", true)
		expect(turns).toHaveLength(1)
		const turn = turns[0]
		expect(turn?.prompt).toBe("fix it")
		expect(turn?.items.map((each) => each._tag)).toEqual(["Text", "Tools", "Text"])
		const text = turn?.items.filter((each) => each._tag === "Text")
		expect(text?.map((each) => (each as { body: string }).body).join("")).toBe("Looking at it done")
		const tools = turn?.items.find((each) => each._tag === "Tools") as
			| { calls: ReadonlyArray<{ id: string; kind: string; target: string }> }
			| undefined
		expect(tools?.calls).toHaveLength(1)
		expect(tools?.calls[0]?.id).toBe("e-4")
		// the view reads the kind from the tool it names, as it does for a hosted session
		expect(tools?.calls[0]?.kind).toBe("edit")
		expect(tools?.calls[0]?.target).toBe("src/client.ts")
		// the turn is over, and why
		expect(turn?.state).toBe("done")
	})

	const ev = (
		seq: number,
		type: string,
		more: Partial<CodeEvent> & { readonly text?: string } = {},
	): CodeEvent => ({
		seq,
		id: `x-${seq}`,
		at: at(seq),
		type,
		text: "",
		tool: null,
		toolId: null,
		kind: null,
		isError: false,
		tokens: 0,
		...more,
	})
	const asked = {
		id: "7",
		choices: [
			{ id: "o1", name: "Yes", kind: "allow_once" as const },
			{ id: "o2", name: "Always", kind: "allow_always" as const },
			{ id: "o3", name: "No", kind: "reject_once" as const },
		],
	}

	it("groups consecutive calls into one row of the turn, a reply between them making another", () => {
		const turns = turnsOf(
			[
				ev(1, "user.message", { text: "go" }),
				ev(2, "agent.tool_use", { text: "a.ts", tool: "Read", toolId: "r1", kind: "read" }),
				ev(3, "agent.tool_use", { text: "b.ts", tool: "Read", toolId: "r2", kind: "read" }),
				ev(4, "agent.message", { text: "ok" }),
				ev(5, "agent.tool_use", { text: "ls", tool: "Run", toolId: "r3", kind: "execute" }),
			],
			null,
			undefined,
			"a coding session",
			false,
		)
		const items = turns[0]?.items ?? []
		expect(items.map((each) => each._tag)).toEqual(["Tools", "Text", "Tools"])
		expect(items[0]?._tag === "Tools" ? items[0].calls.length : 0).toBe(2)
	})

	it("keeps what the agent thought as one item of its own, apart from what it said", () => {
		const turns = turnsOf(
			[
				ev(1, "user.message", { text: "go" }),
				ev(2, "agent.thinking", { text: "Weighing the two options" }),
				ev(3, "agent.message", { text: "Done" }),
			],
			null,
			undefined,
			"a coding session",
			true,
		)
		expect(turns[0]?.items.map((each) => each._tag)).toEqual(["Thinking", "Text"])
	})

	it("ties an ask to its call: waiting while it is unanswered, allowed or denied once answered", () => {
		const base = [
			ev(1, "user.message", { text: "go" }),
			ev(2, "agent.tool_use", {
				text: "rm -rf build",
				tool: "Run",
				toolId: "t9",
				kind: "execute",
				gate: "asked",
				ask: asked,
			}),
		]
		const standing = (events: ReadonlyArray<CodeEvent>) =>
			turnsOf(events, null, undefined, "a coding session", false)[0]?.items.flatMap((each) =>
				each._tag === "Approval" ? [each.standing] : [],
			)
		expect(standing(base)).toEqual(["Waiting"])
		expect(
			standing([...base, ev(3, "user.tool_confirmation", { toolId: "t9", gate: "allowed" })]),
		).toEqual(["Allowed"])
		expect(
			standing([...base, ev(3, "user.tool_confirmation", { toolId: "t9", gate: "denied" })]),
		).toEqual(["Denied"])
	})

	// SEEN: a command its person refused was headed "Allowed", and one command was counted as two
	it("shows an ask about a call already said on that call, denied though the agent then said it failed", () => {
		const call = { tool: "rm -rf build", toolId: "t9", kind: "execute" } as const
		const said = [
			ev(1, "user.message", { text: "go" }),
			ev(2, "agent.tool_use", { ...call, text: "rm -rf build" }),
			ev(3, "agent.tool_use", { ...call, text: "rm -rf build", gate: "asked", ask: asked }),
			ev(4, "session.status_idle", { text: "requires_action" }),
		]
		const drawn = (events: ReadonlyArray<CodeEvent>) =>
			turnsOf(events, null, undefined, "a coding session", false)[0]?.items.map((each) =>
				each._tag === "Tools"
					? each.calls.map(({ status }) => status)
					: each._tag === "Approval"
						? each.standing
						: each._tag,
			)
		expect(drawn(said)).toEqual([["waiting"], "Waiting", "Text"])
		expect(
			drawn([
				...said,
				ev(5, "user.tool_confirmation", { toolId: "t9", gate: "denied" }),
				ev(6, "session.status_running"),
				ev(7, "agent.tool_result", { toolId: "t9", text: "not run", isError: true }),
			]),
		).toEqual([["refused"], "Denied"])
	})

	// SEEN: four calls asked about at once read "Created" and "Ran", with "It stopped to ask" between the cards
	it("shows several calls asked about at once as waiting, each with its own change", () => {
		const change = { path: "a.ts", edits: [{ before: "1", after: "2" }], whole: false, cut: false }
		const edit = { tool: "Edit src/terminal.ts", toolId: "t1", kind: "write" } as const
		const gone = { tool: "Delete b.ts", toolId: "t2", kind: "write" } as const
		const events = [
			ev(1, "user.message", { text: "go" }),
			ev(2, "agent.tool_use", { ...edit, text: edit.tool, change }),
			ev(3, "agent.tool_use", { ...gone, text: "b.ts" }),
			ev(4, "agent.tool_use", {
				...edit,
				text: "a.ts",
				gate: "asked",
				ask: { ...asked, whole: { title: edit.tool, input: "a.ts", changes: [change, change] } },
			}),
			ev(5, "session.status_idle", { text: "requires_action" }),
			ev(6, "agent.tool_use", { ...gone, text: "b.ts", gate: "asked", ask: { ...asked, id: "8" } }),
			ev(7, "session.status_idle", { text: "requires_action" }),
		]
		const waitingIn = (more: ReadonlyArray<CodeEvent>) =>
			turnsOf([...events, ...more], null, undefined, "a coding session", false).map(firstWaiting)
		// where "Show what it asks" leads: the next one still waiting once the first is answered
		expect(waitingIn([])).toEqual([asked.id])
		expect(waitingIn([ev(8, "user.tool_confirmation", { toolId: "t1", gate: "allowed" })])).toEqual(
			["8"],
		)
		const drawn = turnsOf(events, null, undefined, "a coding session", false)[0]?.items.map(
			(each) =>
				each._tag === "Tools"
					? each.calls.map(({ kind, status }) => `${kind} ${status}`)
					: each._tag === "Approval"
						? each.changes.length
						: each._tag,
		)
		// what the ask itself says, not what was said of its call before; a connector of before says none
		expect(drawn).toEqual([["edit waiting", "delete waiting"], 2, 0, "Text"])
		expect(changesOf(events).files).toEqual([])
		expect(
			changesOf([...events, ev(8, "user.tool_confirmation", { toolId: "t1", gate: "allowed" })])
				.files.length,
		).toBe(1)
	})

	it("counts a change its agent told again as it was last told, in the row it has", () => {
		const told = (seq: number, path: string, after: string, telling?: number) =>
			ev(seq, "agent.tool_use", {
				tool: "Edit",
				toolId: "t1",
				kind: "write",
				change: {
					path,
					edits: [{ before: "1", after }],
					whole: false,
					cut: false,
					...(telling === undefined ? {} : { telling }),
				},
			})
		const events = [
			ev(1, "user.message", { text: "go" }),
			told(2, "a.ts", "2"),
			told(3, "a.ts", "3", 1),
			told(4, "b.ts", "4", 1),
		]
		expect(changesOf(events).files.map(({ path, after }) => [path, after])).toEqual([
			["a.ts", "3\n"],
			["b.ts", "4\n"],
		])
		const items = turnsOf(events, null, undefined, "a coding session", false)[0]?.items
		expect(items?.map((each) => each._tag === "Tools" && each.calls.length)).toEqual([2])
	})

	it("shows a file one call changes twice in one row, by its path", () => {
		const edit = (seq: number, path: string, before: string) =>
			ev(seq, "agent.tool_use", {
				text: `Edit ${path}`,
				tool: `Edit ${path}`,
				toolId: "t1",
				kind: "write",
				change: { path, edits: [{ before, after: "new" }], whole: false, cut: false },
			})
		const items = turnsOf(
			[
				ev(1, "user.message", { text: "go" }),
				edit(2, "a.ts", "1"),
				edit(3, "a.ts", "2"),
				edit(4, "b.ts", "3"),
			],
			null,
			undefined,
			"a coding session",
			false,
		)[0]?.items
		expect(
			items?.flatMap((each) =>
				each._tag === "Tools" ? each.calls.map(({ target }) => target) : [],
			),
		).toEqual(["a.ts", "b.ts"])
	})

	it("shows the ask's own input where the call was said otherwise, and hides neither where only a name came", () => {
		const call = { tool: "Clean up", toolId: "t9", kind: "execute" } as const
		const drawn = (first: string, second: string) =>
			turnsOf(
				[
					ev(1, "user.message", { text: "go" }),
					ev(2, "agent.tool_use", { ...call, text: first }),
					ev(3, "agent.tool_use", { ...call, text: second, gate: "asked", ask: asked }),
					ev(4, "session.status_idle", { text: "requires_action" }),
				],
				null,
				undefined,
				"a coding session",
				false,
			)[0]?.items.flatMap((each): ReadonlyArray<string | { allows: string }> =>
				each._tag === "Tools"
					? each.calls.map(({ target }) => target)
					: each._tag === "Approval"
						? [{ allows: each.input }]
						: [],
			)
		expect(drawn("ls", "rm -rf build")).toEqual(["rm -rf build", { allows: "rm -rf build" }])
		// a connector of before says only the call's name in the ask
		expect(drawn("rm -rf build", "Clean up")).toEqual([
			"rm -rf build",
			"Clean up",
			{ allows: "Clean up" },
		])
		// the card holds all of a long one, whatever its row cuts
		const long = `rm ${"x".repeat(900)}`
		expect(drawn(long, long)?.at(-1)).toEqual({ allows: long })
	})

	it("asks its person with all that a yes would run, where the feed's own words hide some", () => {
		const whole = { title: "deploy --token hunter2", input: "deploy --token hunter2 --all" }
		const [turn] = turnsOf(
			[
				ev(1, "user.message", { text: "go" }),
				ev(2, "agent.tool_use", {
					tool: "deploy --token [hidden]",
					text: "deploy --token [hidden] --all",
					toolId: "t9",
					kind: "execute",
					gate: "asked",
					ask: { ...asked, whole },
				}),
			],
			null,
			undefined,
			"a coding session",
			false,
		)
		expect(
			turn?.items.flatMap((each) =>
				each._tag === "Approval" ? [{ title: each.title, input: each.input }] : [],
			),
		).toEqual([whole])
	})

	// SEEN: a session ended with its machine still offered Deny and Allow once
	it("asks for no answer once the session itself is over", () => {
		const drawn = (over: boolean) =>
			turnsOf(
				[
					ev(1, "user.message", { text: "go" }),
					ev(2, "agent.tool_use", { tool: "Run", toolId: "t9", gate: "asked", ask: asked }),
					ev(3, "session.status_idle", { text: "requires_action" }),
				],
				null,
				undefined,
				"a coding session",
				over,
			)[0]?.items.flatMap((each) => (each._tag === "Approval" ? [each.standing] : []))
		expect(drawn(false)).toEqual(["Waiting"])
		expect(drawn(true)).toEqual(["Unanswered"])
	})

	it("says an ask that its turn left behind was not answered", () => {
		const turns = turnsOf(
			[
				ev(1, "user.message", { text: "go" }),
				ev(2, "agent.tool_use", {
					tool: "Run",
					toolId: "t9",
					kind: "execute",
					gate: "asked",
					ask: asked,
				}),
				ev(3, "session.status_idle", { text: "cancelled" }),
			],
			null,
			undefined,
			"a coding session",
			true,
		)
		expect(
			turns[0]?.items.flatMap((each) => (each._tag === "Approval" ? [each.standing] : [])),
		).toEqual(["Unanswered"])
	})

	// KIR-745: an agent its machine began again without the conversation says so, in the conversation
	it("says the agent started over when its machine could not bring the conversation back", () => {
		const [turn] = turnsOf(
			[
				ev(1, "user.message", { text: "go" }),
				ev(2, "session.status_running"),
				ev(3, "session.status_idle"),
				ev(4, "session.started_over"),
			],
			null,
			undefined,
			"a coding session",
			true,
		)
		expect(turn?.items.at(-1)).toEqual({ _tag: "Text", id: "x-4", body: AGENT_STARTED_OVER })
	})

	it("says where what was said before kira opened the conversation ends", () => {
		const turns = turnsOf(
			[
				ev(1, "user.message", { text: "go" }),
				ev(2, "session.status_running"),
				ev(3, "session.status_idle", { text: "end_turn" }),
				ev(4, "session.from_before"),
				ev(5, "user.message", { text: "and now" }),
			],
			null,
			undefined,
			"a coding session",
		)
		expect(turns.map(({ prompt, state }) => [prompt, state])[0]).toEqual(["go", "done"])
		expect(turns[0]?.items.at(-1)).toEqual({ _tag: "Text", id: "x-4", body: SAID_BEFORE })
	})

	it("says why an agent that died stopped, in the turn it stopped in, and nothing for a quiet end", () => {
		const died = ev(4, "session.status_terminated", {
			text: "Codex is not installed on this machine: its command was not found. Install it, then start a new session.",
			isError: true,
		})
		const [turn] = turnsOf(
			[ev(1, "user.message", { text: "go" }), ev(2, "session.status_running"), died],
			null,
			undefined,
			"a coding session",
			true,
		)
		expect(turn?.items.at(-1)).toEqual({
			_tag: "Text",
			id: "x-4",
			body: "**It stopped before it finished.** Codex is not installed on this machine: its command was not found. Install it, then start a new session.",
		})
		expect(turn?.state).toBe("stopped")
		// a run that simply went, with no word of why, says none
		const [quiet] = turnsOf(
			[
				ev(1, "user.message", { text: "go" }),
				ev(2, "session.status_running"),
				ev(3, "session.status_terminated"),
			],
			null,
			undefined,
			"a coding session",
			true,
		)
		expect(quiet?.items.map((each) => each._tag)).toEqual([])
	})
})
