import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { pageOfRows } from "../src/Rows.ts"

/** A row reads as its number, and "bad" as a row in a shape no longer known. */
const read = (row: string) => (row === "bad" ? Option.none() : Option.some(Number(row)))
const page = (rows: ReadonlyArray<string>, take: number) =>
	pageOfRows("cards", rows, take, read, String)

describe("a page of stored rows", () => {
	it.effect("holds what was asked for, and a cursor when more follow", () =>
		Effect.gen(function* () {
			expect(yield* page(["5", "4", "3"], 2)).toEqual({ entries: [5, 4], cursor: "4" })
			expect(yield* page(["5", "4"], 2)).toEqual({ entries: [5, 4], cursor: null })
		}),
	)

	it.effect("leaves out a row it cannot read, and still says more follow", () =>
		Effect.gen(function* () {
			expect(yield* page(["5", "bad", "3", "2"], 3)).toEqual({ entries: [5, 3], cursor: "3" })
			expect(yield* page(["5", "bad", "2"], 2)).toEqual({ entries: [5], cursor: "5" })
		}),
	)

	it.effect("ends at a page with no row it can read", () =>
		Effect.gen(function* () {
			expect(yield* page(["bad", "bad", "2"], 2)).toEqual({ entries: [], cursor: null })
		}),
	)
})
