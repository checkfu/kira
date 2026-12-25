import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { Acts, COMMANDS } from "../src/DoorSchemas.ts"
import { REACH, STAMP } from "../src/Gate.ts"
import { ACTOR_HEADER, AGENT_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// The gate: every command passes it, from the screens and from the door, and each refusal of its
// own leaves a line in the gate log saying who, which command and why, never what was sent.

const ADA = "ada@example.com"
const AGENT = `agent_${"c".repeat(32)}`
const CLAUDE = { headers: { [ACTOR_HEADER]: ADA, [AGENT_HEADER]: AGENT } }
const SECRET = "Words only the caller knows"

const joined = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(AGENT, "Claude", person(ADA, 2))
	board.issues.file({ id: "t", title: "Ship" }, person(ADA, 3), "k")
	return board
}
const clientOf = (board: Board) =>
	Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
		Effect.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS)))),
	)
const call: DoorCall = {
	actor: { by: AGENT, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
	link: (path) => `https://app.example${path}`,
	newId: (type) => `${type}_1`,
}
/** The fields a schema declares at its top, if it is a struct. */
const fieldsOf = (schema: unknown): ReadonlyArray<string> =>
	typeof schema === "object" && schema !== null && "fields" in schema
		? Object.keys(Object(schema.fields))
		: []
/** The newest gate-log line, and whether anything sent shows in it. */
const lastNoted = (board: Board) => {
	const [line] = board.refusals.list(1)
	return { line, leaks: JSON.stringify(line).includes(SECRET) }
}

describe("the gate", () => {
	it("no RPC and no door command takes a field of the stamp: the server fills those", () => {
		const declared = [
			...[...Api.requests].flatMap(([name, rpc]) =>
				fieldsOf(rpc.payloadSchema).map((field) => `${name}.${field}`),
			),
			...Object.entries(Acts).flatMap(([name, act]) =>
				fieldsOf(act.input).map((field) => `${name}.${field}`),
			),
		]
		assert.deepStrictEqual(
			declared.filter((each) => STAMP.some((field) => each.endsWith(`.${field}`))),
			[],
		)
	})

	// a command added to Acts is also a row in REACH (what the screens do the same through), or it
	// is named here as one only an agent has
	it("every door command is what a screen does too, or named as the agent's own", () => {
		const AGENTS_ONLY = [
			"CodeSay",
			"CodeRun",
			"CodeStop",
			"TaskSuggest",
			"WorkOffer",
			"InstructionsSet",
			"SelfSet",
			"BotMake",
			"BotChange",
			"BotRetire",
			"SecretAsk",
			"ConnectionOffer",
			"Handoff",
			"HelpersStart",
			"BotAsk",
			"BotSay",
			"PictureMake",
			"MachineRead",
			"MachineWrite",
			"MachineRun",
			"Recall",
			"DesignShare",
			"UndoSession",
		]
		const reached = new Set<string>(
			Object.values(REACH).flatMap((reach) =>
				typeof reach === "object" && "act" in reach ? reach.act : [],
			),
		)
		assert.deepStrictEqual(
			COMMANDS.filter((command) => !reached.has(command) && !AGENTS_ONLY.includes(command)),
			[],
		)
		assert.deepStrictEqual(
			AGENTS_ONLY.filter((command) => reached.has(command)),
			[],
		)
	})

	it("every RPC passes it, but the two that come before membership", () => {
		// the gate is the Api's own middleware: what it covers is read from the Api, not from its handlers
		const [gated, open] = [...Api.requests].reduce<[Array<string>, Array<string>]>(
			([on, off], [name, rpc]) =>
				rpc.middlewares.size === 0 ? [on, [...off, name]] : [[...on, name], off],
			[[], []],
		)
		assert.deepStrictEqual(open.toSorted(), ["Join", "Me"])
		// no call puts a backup into a workspace: a person who is not a member can only ask to join
		assert.isFalse(Api.requests.has("BackupRestore"))
		assert.isAbove(gated.length, 200)
	})

	it("a call that reaches a handler without the gate has no caller, and is refused as signed out", () =>
		Effect.gen(function* () {
			const { People } = handlers(joined(), PLAIN_HEADERS)
			const refused = yield* Effect.flip(People(undefined))
			assert.strictEqual(refused.tag, "SignedOut")
		}).pipe(Effect.runPromise))

	it("check 2: a door input that sets the stamp is refused, and noted without it", () => {
		const board = joined()
		const { act } = makeDoor(board, false)
		const refused = answering(() =>
			act({ command: "IssueFile", input: { title: SECRET, by: ADA } }, call),
		)
		assert.strictEqual(
			refused._tag === "Failure" ? refused.failure.refused : "ran",
			"StampNotYours",
		)
		const { line, leaks } = lastNoted(board)
		assert.deepStrictEqual(
			[line?.command, line?.refused, line?.by],
			["IssueFile", "StampNotYours", AGENT],
		)
		assert.isFalse(leaks)
		assert.isUndefined(board.issues.get("issue_1"))
	})

	it("check 6 at the door: a read-only agent changes nothing, and it is noted", () => {
		const board = joined()
		board.bots.set(AGENT, "mayWrite", false, person(ADA, 4))
		const { act } = makeDoor(board, false)
		const refused = answering(() =>
			act({ command: "IssueRename", input: { issue: "KIR-1", title: SECRET } }, call),
		)
		assert.strictEqual(
			refused._tag === "Failure" ? refused.failure.refused : "ran",
			"ReadOnlyAgent",
		)
		const { line, leaks } = lastNoted(board)
		assert.deepStrictEqual([line?.command, line?.refused], ["IssueRename", "ReadOnlyAgent"])
		assert.isFalse(leaks)
	})

	it.effect("check 6 on the screens' side too: a read-only agent reads but changes nothing", () =>
		Effect.gen(function* () {
			const board = joined()
			board.bots.set(AGENT, "mayWrite", false, person(ADA, 4))
			const api = yield* clientOf(board)
			const edit = yield* Effect.flip(
				api.IssueEdit({ id: "t", field: "title", was: "Ship", to: SECRET, key: "e" }, CLAUDE),
			)
			assert.strictEqual(edit.tag, "ReadOnlyAgent")
			const { line, leaks } = lastNoted(board)
			assert.deepStrictEqual([line?.command, line?.refused], ["IssueEdit", "ReadOnlyAgent"])
			assert.isFalse(leaks)
			assert.strictEqual(board.issues.get("t")?.title, "Ship")
			// reading is still its own to do
			assert.isDefined(yield* api.AutomationsPaused(undefined, CLAUDE))
		}),
	)

	it.effect(
		"check 3: a person's own command from an agent is refused before it runs, and noted",
		() =>
			Effect.gen(function* () {
				const board = joined()
				const api = yield* clientOf(board)
				const follow = yield* Effect.flip(
					api.FollowSet({ type: "issue", id: "t", on: false }, CLAUDE),
				)
				assert.strictEqual(follow.tag, "PeopleOnly")
				const { line } = lastNoted(board)
				assert.deepStrictEqual(
					[line?.command, line?.refused, line?.kind],
					["FollowSet", "PeopleOnly", "agent"],
				)
			}),
	)
})
