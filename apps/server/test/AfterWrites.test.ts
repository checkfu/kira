import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeWrites } from "../src/AfterWrites.ts"

// What the workspace does after a call (tells the pages, tends machines, runs and bots, moves the
// alarm) is for what a call wrote. Pages read again on every change, so a read that did it all
// would cost every open tab times all of that.

const ADA = "ada@example.com"

describe("what is owed after a write", () => {
	it.effect("runs once for what was written, and not at all after a read", () =>
		Effect.gen(function* () {
			const writes = makeWrites()
			let ran = 0
			const after = writes.after(Effect.sync(() => void ran++))
			// before anything is known of, it runs: the object just woke
			yield* after
			yield* after
			assert.strictEqual(ran, 1)
			writes.wrote()
			writes.wrote()
			yield* after
			yield* after
			assert.strictEqual(ran, 2)
		}),
	)

	it.effect("runs again for what it wrote itself, until it writes nothing", () =>
		Effect.gen(function* () {
			const writes = makeWrites()
			let left = 2
			let ran = 0
			const after = writes.after(
				Effect.sync(() => {
					ran += 1
					if (left > 0) {
						left -= 1
						writes.wrote()
					}
				}),
			)
			for (let call = 0; call < 6; call += 1) {
				yield* after
			}
			assert.strictEqual(ran, 3)
		}),
	)

	// removing a member moved no line of history once: what closes their pages must still run
	it.effect("runs after a member is removed, and after no reading of the board", () =>
		Effect.gen(function* () {
			const writes = makeWrites()
			const sql = memory()
			const board = makeBoard({
				...sql,
				run: (query, ...binds) => {
					sql.run(query, ...binds)
					writes.wrote()
				},
			})
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.people.invite("ben@example.com", person(ADA, 2))
			board.people.join("ben@example.com", "Ben", person("ben@example.com", 3))
			board.docs.create({ id: "d1", title: "Plan", text: "Long" }, person(ADA, 4), "k1")
			let ran = 0
			const after = writes.after(Effect.sync(() => void ran++))
			yield* after
			board.docs.get("d1")
			board.people.list()
			board.pulse()
			yield* after
			assert.strictEqual(ran, 1)
			board.people.remove("ben@example.com", person(ADA, 5))
			yield* after
			assert.strictEqual(ran, 2)
		}),
	)
})
