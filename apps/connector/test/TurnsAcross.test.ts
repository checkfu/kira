import { assert, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import type { Moved } from "../src/Checkpoints.ts"
import { turnsAcross } from "../src/TurnsAcross.ts"
import type { RepoTurns } from "../src/TurnsAcross.ts"

// What git can be stopped in only by chance: each repository here is one name for its files, and
// says for itself how a move of them goes. The rest is against git (SessionPlaces.test.ts).

const THEN = "then"
const NOW = "now"

const repo = (
	name: string,
	goes: (target: string) => Moved = (target) => ({ _tag: "Moved", now: target }),
) => {
	const files = { are: NOW }
	const kept: Array<readonly [string, number | undefined]> = []
	const turns: RepoTurns = {
		name,
		list: Effect.succeed([{ number: 3, at: 1, why: "turn", said: 1 }]),
		read: () => Effect.sync(() => ({ _tag: "Look", work: { files: [], more: 0 }, now: files.are })),
		treeOf: () => Effect.succeed(THEN),
		treeNow: Effect.sync(() => files.are),
		against: () => Effect.undefined,
		keep: (tree, as) =>
			Effect.sync(() => {
				kept.push([tree, as])
				return as ?? 5
			}),
		unkeep: (number) =>
			Effect.sync(() => {
				kept.splice(0, kept.length, ...kept.filter(([, as]) => as !== number))
			}),
		move: (target) =>
			Effect.sync(() => {
				const came = goes(target)
				files.are =
					came._tag === "Moved" ? came.now : came._tag === "Broke" ? "half way" : files.are
				return came
			}),
	}
	return { turns, files, kept }
}

const back = (repos: ReadonlyArray<RepoTurns>) =>
	Effect.gen(function* () {
		const seen = yield* turnsAcross(repos, { _tag: "Look", turn: 3 })
		const now = seen._tag === "Look" ? seen.now : ""
		return yield* turnsAcross(repos, { _tag: "PutBack", turn: 3, now })
	})
const breaks = (target: string): Moved =>
	target === THEN ? { _tag: "Broke" } : { _tag: "Moved", now: target }

it.effect("keeps every repository's files before it changes any", () =>
	Effect.gen(function* () {
		const [api, web] = [repo("api"), repo("web")]
		assert.deepInclude(yield* back([api.turns, web.turns]), { _tag: "PutBack", kept: 4 })
		assert.deepStrictEqual([api.kept, web.kept], [[[NOW, 4]], [[NOW, 4]]])
		assert.deepStrictEqual([api.files.are, web.files.are], [THEN, THEN])
	}),
)

it.effect(
	"brings back the one git stopped in, with what it had come to kept, and those before",
	() =>
		Effect.gen(function* () {
			const [api, web] = [repo("api"), repo("web", breaks)]
			assert.deepStrictEqual(yield* back([api.turns, web.turns]), { _tag: "Not", why: "failed" })
			assert.deepStrictEqual([api.files.are, web.files.are], [NOW, NOW])
			// what is as it was says nothing of files put back
			assert.deepStrictEqual(api.kept, [])
			assert.deepStrictEqual(web.kept, [
				[NOW, 4],
				["half way", undefined],
			])
		}),
)

it.effect("names one that was written to meanwhile, and leaves it as it is", () =>
	Effect.gen(function* () {
		const api = repo("api", (target) =>
			target === THEN ? { _tag: "Moved", now: THEN } : { _tag: "Not", why: "changed" },
		)
		const web = repo("web", breaks)
		assert.deepStrictEqual(yield* back([api.turns, web.turns]), {
			_tag: "Not",
			why: "failed",
			left: ["api"],
		})
		assert.deepStrictEqual([api.files.are, web.files.are], [THEN, NOW])
		assert.deepStrictEqual(api.kept, [[NOW, 4]])
	}),
)
