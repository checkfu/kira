import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { makeRewindRoute, REWIND_KEY } from "../src/RewindRoute.ts"
import type { Rewinding } from "../src/RewindRoute.ts"
import { rewind } from "../tools/RewindStep.ts"

// KIR-539, as far as it can be run without the platform: the deployer's own step leaves its request in the
// bucket and asks the door; the door's route does it, once, and notes the way back before the object ends;
// the object starts again where it was sent, and its clocks are asked to run. The database here keeps what
// it held at each bookmark, as the platform keeps thirty days of it, and a restart brings back the one it was
// told to start at. Nothing here is deployed.

/** A database that holds words, keeps each state under a bookmark, and is taken back at its next start. */
const makeDatabase = () => {
	const states = new Map<string, ReadonlyArray<string>>()
	const marked: Array<{ readonly time: number; readonly mark: string }> = []
	let words: ReadonlyArray<string> = []
	let restoreAt: string | undefined
	const keep = () => {
		const mark = `mark-${states.size + 1}`
		states.set(mark, words)
		return mark
	}
	const database: Rewinding = {
		current: () => Promise.resolve(keep()),
		at: (time) => {
			const found = marked
				.filter((each) => each.time <= time)
				.toSorted((a, b) => b.time - a.time)
				.at(0)
			return found === undefined
				? Promise.reject(new Error("no such moment"))
				: Promise.resolve(found.mark)
		},
		// what undoes it is where the database stands now; the restore is set for its next start
		next: (bookmark) => {
			restoreAt = bookmark
			return Promise.resolve(keep())
		},
		// the object ends and starts again: at the bookmark it was told to
		restart: Effect.sync(() => {
			const back = restoreAt === undefined ? undefined : states.get(restoreAt)
			if (back !== undefined) {
				words = back
			}
			restoreAt = undefined
		}),
	}
	return {
		database,
		words: () => words,
		write: (more: ReadonlyArray<string>) => {
			words = [...words, ...more]
		},
		/** the platform's own record of the moment, taken as time passes */
		stoodAt: (time: number) => void marked.push({ time, mark: keep() }),
	}
}

describe("rewinding a workspace, from the deployer's step to its clocks", () => {
	it("takes the data back to a moment, then forward again by the way back it noted, each once", async () => {
		const kept = new Map<string, string>()
		const wakes: Array<string> = []
		const db = makeDatabase()
		const route = makeRewindRoute<never, never>(
			{
				get: (key) =>
					Effect.sync(() => {
						const text = kept.get(key)
						return text === undefined ? null : { text: () => Effect.succeed(text) }
					}),
				put: (key, text) => Effect.sync(() => void kept.set(key, text)),
				delete: (key) => Effect.sync(() => void kept.delete(key)),
			},
			db.database,
			Effect.sync(() => void wakes.push("wake")),
		)
		const asked = async () => {
			const response = await Effect.runPromise(route)
			return { status: response.status, text: await HttpServerResponse.toWeb(response).text() }
		}
		const said: Array<string> = []
		const world = {
			put: (key: string, text: string) => Promise.resolve(void kept.set(key, text)),
			ask: asked,
			pause: () => Promise.resolve(),
			say: (line: string) => void said.push(line),
		}

		// three things, a moment after them, then changes: one renamed, one new
		db.write(["one", "two", "three"])
		const moment = Date.now() - 60_000
		db.stoodAt(moment)
		db.write(["two renamed", "four"])
		assert.deepStrictEqual(db.words(), ["one", "two", "three", "two renamed", "four"])

		// the step: the data is as it was at that moment, and the clocks were asked to run
		assert.isTrue(await rewind({ at: moment + 1000 }, world))
		assert.deepStrictEqual(db.words(), ["one", "two", "three"])
		assert.strictEqual(wakes.length, 1)
		assert.include(said.join("\n"), "clocks are running")
		// the request was taken out of the bucket before anything was done: asked again, nothing is
		// rewound again, and the clocks are started once more
		assert.isFalse(kept.has(REWIND_KEY))
		assert.strictEqual((await asked()).status, 404)
		assert.deepStrictEqual(db.words(), ["one", "two", "three"])
		assert.strictEqual(wakes.length, 2)

		// the way back was noted in the bucket, where the answer said it was
		const notes = [...kept].filter(([key]) => key.endsWith("-before-rewind.txt"))
		assert.strictEqual(notes.length, 1)
		const [noteKey, undo] = notes[0] ?? ["", ""]
		assert.match(noteKey, /^bookmarks\/\d+-before-rewind\.txt$/u)
		assert.include(said.join("\n"), noteKey)

		// forward again by it: what was changed is there
		assert.isTrue(await rewind({ bookmark: undo }, world))
		assert.deepStrictEqual(db.words(), ["one", "two", "three", "two renamed", "four"])
	})

	it("goes nowhere when the moment is not one the database kept", async () => {
		const kept = new Map<string, string>()
		const db = makeDatabase()
		db.write(["one"])
		const route = makeRewindRoute<never, never>(
			{
				get: (key) =>
					Effect.sync(() => {
						const text = kept.get(key)
						return text === undefined ? null : { text: () => Effect.succeed(text) }
					}),
				put: (key, text) => Effect.sync(() => void kept.set(key, text)),
				delete: (key) => Effect.sync(() => void kept.delete(key)),
			},
			db.database,
			Effect.void,
		)
		const said: Array<string> = []
		const done = await rewind(
			{ at: Date.now() - 60_000 },
			{
				put: (key, text) => Promise.resolve(void kept.set(key, text)),
				ask: async () => {
					const response = await Effect.runPromise(route)
					return { status: response.status, text: await HttpServerResponse.toWeb(response).text() }
				},
				pause: () => Promise.resolve(),
				say: (line) => void said.push(line),
			},
		)
		assert.isFalse(done)
		assert.deepStrictEqual(db.words(), ["one"])
		assert.include(said.join("\n"), "Not rewound (502)")
		// the request is not left to be done by the next call
		assert.isFalse(kept.has(REWIND_KEY))
	})
})
