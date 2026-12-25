import { assert, describe, it } from "vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as UrlParams from "effect/http/UrlParams"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { callStates, changedFiles } from "@kira/board/CodeFeed"
import { FORM_TOOL } from "@kira/board/ServerForms"
import { codeEventOf, makeCheckfu, StoredEvent } from "../src/Checkfu.ts"

// A tool call that has to ask, as the agents' host says it: the call, the turn resting on a yes,
// the person's answer, and what came of it. These are the host's own events from a real session
// (ids and values cut), read as kira's feed carries them, so a call that only asked or was denied
// is never read as one that ran.

const read = (events: ReadonlyArray<object>) =>
	events.map((event, index) =>
		codeEventOf(Schema.decodeUnknownSync(StoredEvent)({ seq: index + 1, ...event })),
	)

const WRITE = {
	type: "agent.mcp_tool_use",
	id: "sevt_w",
	tool_use_id: "sevt_w",
	mcp_server_name: "builtin",
	name: "write",
	input: { path: "/workspace/notes.txt", content: "hello\n" },
	evaluated_permission: "ask",
}
const RESTS = {
	type: "session.status_idle",
	id: "sevt_i1",
	stop_reason: { type: "requires_action", event_ids: ["sevt_w"] },
}
const RUNNING = { type: "session.status_running", id: "sevt_r" }
const ENDS = { type: "session.status_idle", id: "sevt_i2", stop_reason: { type: "end_turn" } }

const ASKED = [WRITE, RESTS]
const ALLOWED = [
	...ASKED,
	{ type: "user.tool_confirmation", id: "sevt_c", tool_use_id: "sevt_w", result: "allow" },
	RUNNING,
	{
		type: "agent.mcp_tool_result",
		id: "sevt_o",
		tool_use_id: "sevt_w",
		mcp_tool_use_id: "sevt_w",
		content: [{ type: "text", text: "wrote 6 bytes" }],
		is_error: false,
	},
	ENDS,
]
const DENIED = [
	...ASKED,
	{
		type: "user.tool_confirmation",
		id: "sevt_c",
		tool_use_id: "sevt_w",
		result: "deny",
		deny_message: "No files today.",
	},
	RUNNING,
	{
		type: "agent.mcp_tool_result",
		id: "sevt_o",
		tool_use_id: "sevt_w",
		mcp_tool_use_id: "sevt_w",
		content: [{ type: "text", text: "<harness>\n[error] Tool call blocked: …" }],
		is_error: true,
		rejected: "blocked",
	},
	ENDS,
]
/** a host from before asks, or a call that needs no yes: no word of permission anywhere */
const UNASKED = [
	{
		type: "agent.tool_use",
		id: "sevt_w",
		name: "write",
		input: { path: "/workspace/notes.txt", content: "hello\n" },
	},
	{
		type: "agent.tool_result",
		id: "sevt_o",
		tool_use_id: "sevt_w",
		content: [{ type: "text", text: "ok" }],
		is_error: false,
	},
	ENDS,
]

describe("a tool call that asks, as the feed carries it", () => {
	const rows: ReadonlyArray<{
		readonly name: string
		readonly events: ReadonlyArray<object>
		readonly state: string
		readonly files: number
	}> = [
		{
			name: "asked, no answer yet: it waits, and changed nothing",
			events: ASKED,
			state: "Waiting",
			files: 0,
		},
		{ name: "allowed and answered: it ran", events: ALLOWED, state: "Succeeded", files: 1 },
		{
			name: "allowed, its result not in yet: it runs",
			events: ALLOWED.slice(0, 4),
			state: "Running",
			files: 1,
		},
		{
			name: "denied: not a failure, and nothing changed",
			events: DENIED,
			state: "Denied",
			files: 0,
		},
		{
			name: "denied, the host's result not in yet: already denied",
			events: DENIED.slice(0, 4),
			state: "Denied",
			files: 0,
		},
		{ name: "a call that never asked: as before", events: UNASKED, state: "Succeeded", files: 1 },
		{
			name: "a call that never asked, still going: as before",
			events: UNASKED.slice(0, 1),
			state: "Running",
			files: 1,
		},
	]
	for (const row of rows) {
		it(row.name, () => {
			const events = read(row.events)
			const call = events[0]
			assert.isDefined(call)
			assert.strictEqual(callStates(events)(call)._tag, row.state)
			assert.strictEqual(changedFiles(events).files.length, row.files)
		})
	}

	it("carries a no's reason on the answer, and says which events speak of the yes", () => {
		const events = read(DENIED)
		assert.deepStrictEqual(
			events.map((event) => event.gate ?? null),
			["asked", null, "denied", null, "denied", null],
		)
		assert.strictEqual(events[2]?.text, "No files today.")
		assert.deepStrictEqual(callStates(events)(events[0]!), {
			_tag: "Denied",
			why: "No files today.",
		})
		assert.deepStrictEqual(
			read(ALLOWED).map((event) => event.gate ?? null),
			["asked", null, "allowed", null, null, null],
		)
	})

	it("says nothing of a yes for a host that says nothing of one", () => {
		for (const event of read(UNASKED)) {
			assert.isFalse("gate" in event)
		}
	})
})

/** A person's Stop, or the server's once a yes went unanswered: the host stops the turn where it is. */
const INTERRUPT = { type: "user.interrupt", id: "sevt_x" }
/** Its person says more to it. */
const SAID = { type: "user.message", id: "sevt_m", content: [{ type: "text", text: "Go on" }] }

/** The host after these events: it answers with only the kinds of event asked for, the newest first. */
const hostAfter = (events: ReadonlyArray<object>) =>
	makeCheckfu(
		{ url: "http://host.test", key: Redacted.make("k") },
		Layer.succeed(
			HttpClient.HttpClient,
			HttpClient.make((request) => {
				const kinds = UrlParams.getAll(request.urlParams, "types[]")
				const data = events
					.flatMap((event, index) =>
						"type" in event && kinds.includes(String(event.type))
							? [{ seq: index + 1, ...event }]
							: [],
					)
					.toReversed()
				return Effect.succeed(
					HttpClientResponse.fromWeb(request, Response.json({ data, next_page: null })),
				)
			}),
		),
	)

/** How the host says a run stands after these events, as the server asks it at a deadline. */
const latestAfter = (events: ReadonlyArray<object>) =>
	Effect.runPromise(Effect.flatMap(hostAfter(events), (checkfu) => checkfu.latest("sesn_1")))

// The server keeps a session that ended idle after its yes went unanswered as `unanswered`, from
// the order of the host's own events: the turn rested on a yes, the host stopped it, and it is
// at rest again with nothing run between. A yes that was given or refused runs the agent again.
describe("a turn stopped while it rested on a yes, as the host's latest says it", () => {
	it("is unanswered only when the host stopped it at rest on the yes, with nothing run since", async () => {
		const rows: ReadonlyArray<readonly [string, ReadonlyArray<object>, boolean, boolean]> = [
			["asked, no answer yet: it still asks", ASKED, true, false],
			["asked, then stopped there", [...ASKED, INTERRUPT, ENDS], false, true],
			["allowed: it ran, then came to rest", ALLOWED, false, false],
			["denied: it ran on, then came to rest", DENIED, false, false],
			["never asked", UNASKED, false, false],
			["stopped at work, no yes asked", [RUNNING, INTERRUPT, ENDS], false, false],
			// any other order is not one the host stopped at rest on the yes: kept as today, finished
			[
				"asked, stopped, but run again before it rested",
				[...ASKED, INTERRUPT, RUNNING, ENDS],
				false,
				false,
			],
			[
				"asked, stopped there, then told more: it ran on and rested",
				[...ASKED, INTERRUPT, ENDS, SAID, RUNNING, { ...ENDS, id: "sevt_i3" }],
				false,
				false,
			],
			[
				"asked, stopped, and asking again",
				[...ASKED, INTERRUPT, { ...RESTS, id: "sevt_i3" }],
				true,
				false,
			],
			["at rest twice, no yes asked", [RUNNING, ENDS, { ...ENDS, id: "sevt_i3" }], false, false],
		]
		for (const [name, events, asks, unanswered] of rows) {
			const turn = await latestAfter(events)
			assert.deepStrictEqual(
				[turn.turn, turn.asks, turn.unanswered],
				["ready", asks, unanswered],
				name,
			)
		}
	})
})

// A connected server's form comes as a call of a custom tool that names its server, as kira's own
// tools' calls do not: these are the service's own shapes, with the values changed.
describe("a connected server's form, as the host sends it", () => {
	const REQUESTS = {
		a: {
			method: "elicitation/create",
			params: {
				mode: "form",
				message: "Which seat?",
				requestedSchema: { type: "object", properties: { seat: { type: "string" } } },
			},
		},
	}
	/** a server may call its tool what kira calls its own: it is a form all the same */
	const form = (name: string) => ({
		type: "agent.custom_tool_use",
		id: "sevt_f",
		tool_use_id: "sevt_f",
		mcp_server_name: "app_000000000001",
		name,
		input: { input_requests: REQUESTS },
	})
	const WAITS = {
		type: "session.status_idle",
		id: "sevt_i1",
		stop_reason: { type: "requires_action", event_ids: ["sevt_f"] },
	}
	const REPLY = {
		type: "user.custom_tool_result",
		id: "sevt_a",
		custom_tool_use_id: "sevt_f",
		content: [{ type: "text", text: '{"action":"accept","content":{"seat":"12A"}}' }],
	}
	const heldAfter = (events: ReadonlyArray<object>) =>
		Effect.runPromise(Effect.flatMap(hostAfter(events), (checkfu) => checkfu.asks("sesn_1")))

	it("is listed with its server and its fields until it is answered", async () => {
		for (const name of ["book", "ask", "propose_plan", "set_plan"]) {
			const [held, ...rest] = await heldAfter([form(name), WAITS])
			assert.deepStrictEqual(rest, [])
			assert.deepStrictEqual(
				[held?.id, held?.tool, held?.server, held?.form?.tool],
				["sevt_f", FORM_TOOL, "app_000000000001", name],
			)
			assert.strictEqual(held?.form?.parts[0]?.fields[0]?.name, "seat")
			assert.deepStrictEqual(await heldAfter([form(name), WAITS, REPLY]), [])
		}
	})

	it("is never answered as one of kira's own plan calls", async () => {
		const waiting = await Effect.runPromise(
			Effect.flatMap(hostAfter([form("set_plan"), WAITS]), (checkfu) =>
				checkfu.unanswered("sesn_1", "set_plan"),
			),
		)
		assert.deepStrictEqual(waiting, [])
	})

	it("is said in the feed by what it asks, and its answer by nothing that was filled in", () => {
		const [asked, , replied] = read([form("propose_plan"), WAITS, REPLY])
		assert.deepStrictEqual([asked?.tool, asked?.text], [FORM_TOOL, "Which seat?"])
		assert.strictEqual(replied?.text, "Sent to the server.")
		assert.notInclude(JSON.stringify(replied), "12A")
	})
})
