import { assert, describe, it } from "@effect/vitest"
import { Effect, Option } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { ACTOR_HEADER, DOOR_URL_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { FIRST_PAGE } from "../src/Designs.ts"
import { digestOf } from "../src/HookSecret.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// An agent asks to show a design to people outside. A person says yes, and the link is theirs: the
// agent, the approval and the database never hold it.

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const AT = "https://door.example"

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 1), { trusted: true })
	board.docs.create({ id: "home", kind: "design", title: "Home screen" }, person(ADA, 2), "k")
	const door = makeDoor(board)
	let ids = 0
	const call = (): DoorCall => {
		ids += 1
		const seed = ids
		return {
			actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: Date.now() },
			link: (path) => path,
			newId: (type) => `${type}_${seed}`,
		}
	}
	const act = (command: "DesignShare" | "DesignUnshare" | "DesignNameVersion", input: object) =>
		answering(() => door.act({ command, input: { design: "home", ...input } }, call()))
	const why = (command: "DesignShare" | "DesignUnshare", input: object = {}) => {
		const said = act(command, input)
		return said._tag === "Failure" ? said.failure.refused : said.success.done
	}
	const waiting = () => board.approvals.open(Date.now())
	const answered = (yes: boolean, headers: Record<string, string> = { [DOOR_URL_HEADER]: AT }) =>
		Effect.gen(function* () {
			const api = yield* RpcTest.makeClient(Api)
			return yield* api.ApprovalAnswer(
				{ id: waiting()[0]?.id ?? "", yes },
				{ headers: { [ACTOR_HEADER]: ADA, ...headers } },
			)
		}).pipe(Effect.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS)))))
	const opens = (link: string) =>
		Effect.map(digestOf(link.slice(`${AT}/s/`.length)), (digest) =>
			Option.isSome(board.publicLinks.view(digest, Date.now(), (file) => file)),
		)
	const links = () => board.publicLinks.list(Date.now())
	return { board, door, call, act, why, waiting, answered, opens, links }
}

describe("a public link an agent asks for", () => {
	it.effect(
		"waits for a yes though it is trusted, and only the person's answer holds the link",
		() =>
			Effect.gen(function* () {
				const { board, door, call, act, why, waiting, answered, opens, links } = setUp()
				board.designs.edit(
					"home",
					0,
					[
						{
							id: "o",
							_tag: "AddLayer",
							layer: "card",
							kind: "frame",
							home: { page: FIRST_PAGE },
							place: "i",
							name: "Card",
						},
					],
					person(ADA, 3),
				)
				const named = act("DesignNameVersion", { label: "For the client" })
				assert.strictEqual(named._tag, "Success")
				const mark = board.designs.history("home").find(({ label }) => label !== null)?.mark
				assert.strictEqual(why("DesignShare", { days: 7, version: mark }), "NeedsApproval")
				assert.deepStrictEqual(links(), [])
				const [ask] = waiting()
				assert.deepStrictEqual(ask?.shown.split("\n"), [
					"Design: Home screen",
					"Shows: Only the version “For the client”",
					"Stops working: In 7 days",
				])
				const settled = yield* answered(true)
				assert.strictEqual(settled.state, "used", settled.result ?? "")
				assert.match(settled.link ?? "", /^https:\/\/door\.example\/s\/[0-9a-f]{64}$/u)
				assert.isTrue(yield* opens(settled.link ?? ""))
				const [link] = links()
				assert.strictEqual(link?.madeBy, ADA)
				assert.strictEqual(link?.version, String(mark))
				assert.isAbove(link?.expiresAt ?? 0, Date.now())
				// what the agent can read of it afterwards
				const told = JSON.stringify([
					door.approvals(call()),
					board.approvals.list(Date.now(), 50),
					links(),
				])
				assert.notInclude(told, (settled.link ?? "").slice(-64))
				assert.strictEqual(why("DesignUnshare"), "Turned off the public link to Home screen")
				assert.isFalse(yield* opens(settled.link ?? ""))
				assert.strictEqual(why("DesignUnshare"), "No public link to Home screen was open")
			}),
	)

	it.effect("makes none on a no, in a batch, or where links are off, and then asks nobody", () =>
		Effect.gen(function* () {
			const { board, door, call, why, waiting, answered, links } = setUp()
			assert.strictEqual(why("DesignShare"), "NeedsApproval")
			const denied = yield* answered(false)
			assert.deepStrictEqual([denied.state, denied.link], ["denied", undefined])
			const many = door.actMany(
				{ commands: [{ command: "DesignShare", input: { design: "home" } }] },
				call(),
			)
			assert.strictEqual(many[0]?.refused, "NeedsApproval")
			yield* answered(false)
			assert.strictEqual(why("DesignShare", { version: 1 }), "NotFound")
			board.publicLinks.turn(false)
			assert.strictEqual(why("DesignShare"), "NotAllowedHere")
			assert.deepStrictEqual([waiting(), links()], [[], []])
		}),
	)

	it.effect("still waits when this deployment has no address to open links at", () =>
		Effect.gen(function* () {
			const { why, waiting, answered, links } = setUp()
			assert.strictEqual(why("DesignShare"), "NeedsApproval")
			const refused = yield* Effect.flip(answered(true, {}))
			assert.include(refused.message, "address")
			assert.strictEqual(waiting().length, 1)
			assert.deepStrictEqual(links(), [])
		}),
	)
})
