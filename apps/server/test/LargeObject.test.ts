import { TURN_MOST } from "@kira/board/BackupLines"
import { makeBoard } from "@kira/board/Board"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { PART, writeLarge } from "../src/LargeObject.ts"

const MB = 1024 ** 2

/** A bucket as the platform's is: parts all of a size but the last, and nothing there until they are complete. */
const bucketOf = (failsAt = Number.POSITIVE_INFINITY) => {
	const held = new Map<string, number>()
	const parts: Array<number> = []
	const said: Array<string> = []
	return {
		held,
		parts,
		said,
		bucket: {
			put: (key: string, bytes: Uint8Array) =>
				Effect.sync(() => void held.set(key, bytes.byteLength)),
			createMultipartUpload: (key: string) =>
				Effect.sync(() => {
					said.push("begun")
					return {
						uploadPart: (number: number, bytes: Uint8Array) =>
							Effect.suspend(() => {
								if (number >= failsAt) {
									return Effect.fail("the bucket went away")
								}
								parts.push(bytes.byteLength)
								return Effect.succeed(number)
							}),
						complete: (numbers: Array<number>) =>
							Effect.sync(() => {
								assert.deepStrictEqual(
									numbers,
									parts.map((_, at) => at + 1),
								)
								assert.isTrue(parts.slice(0, -1).every((size) => size === PART))
								held.set(
									key,
									parts.reduce((sum, size) => sum + size, 0),
								)
							}),
						abort: () => Effect.sync(() => void said.push("let go")),
					}
				}),
		},
	}
}

/** Texts one after another, and then no more. */
const texts = (all: ReadonlyArray<string>) => {
	let at = -1
	return Effect.sync(() => all[(at += 1)])
}

describe("writing a large object", () => {
	it.effect("is one write when it is small, and parts of one size when it is not", () =>
		Effect.gen(function* () {
			for (const sizes of [[], [3], [PART], [PART - 1, 1], [MB, PART, 3 * PART + 5], [2 * PART]]) {
				const { bucket, held, parts } = bucketOf()
				const whole = sizes.reduce((sum, size) => sum + size, 0)
				const wrote = yield* writeLarge(bucket, "k", texts(sizes.map((size) => "x".repeat(size))))
				assert.strictEqual(wrote, whole)
				assert.strictEqual(held.get("k"), whole)
				assert.strictEqual(parts.length > 0, whole > PART)
			}
		}),
	)

	it.effect("leaves nothing under the key when it stops half way", () =>
		Effect.gen(function* () {
			const { bucket, held, said } = bucketOf(3)
			const failed = yield* Effect.flip(writeLarge(bucket, "k", texts(["x".repeat(4 * PART)])))
			assert.strictEqual(failed, "the bucket went away")
			assert.strictEqual(held.size, 0)
			assert.deepStrictEqual(said, ["begun", "let go"])
		}),
	)

	it.effect("holds about a part of a workspace far larger than one", () =>
		Effect.gen(function* () {
			const sql = memory()
			const board = makeBoard(sql)
			for (let copy = 0; copy < 40; copy += 1) {
				sql.run(
					"INSERT INTO doc_versions (doc, digest, body, by, at) VALUES ('d', ?, ?, 'ada', 1)",
					String(copy),
					"x".repeat(MB),
				)
			}
			const lines = board.backupLines(1)
			let most = 0
			const next = Effect.sync(() => {
				const text = lines.next(1)
				most = Math.max(most, text?.length ?? 0)
				return text
			})
			const { bucket, parts } = bucketOf()
			assert.isAbove(yield* writeLarge(bucket, "k", next), 40 * MB)
			assert.isAtLeast(parts.length, 5)
			// what is read in one go, and what is kept until it makes a part
			assert.isAtMost(most, TURN_MOST + MB)
			assert.isAtMost(Math.max(...parts), PART)
		}),
	)
})
