import { spawnSync } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { assert, describe, it } from "vitest"

// What a deploy rests on and nothing else would notice moving: the date each Worker's runtime
// behaves as of, the code of the actions that hold the deploy's keys, and which stages the
// destroy workflow can reach.

const ROOT = resolve(import.meta.dirname, "../../..")
const read = (path: string) => readFileSync(join(ROOT, path), "utf8")

/** Where a Worker is declared: its library's call, or this repo's one tag for the server. */
const WORKER =
	/Cloudflare\.(?:Worker(?:<\w+>\(\))?\(\s*"|Website\.\w+\(\s*"|Worker<\w+>\(\)\()|KiraServer\.make\(/gu

const sources = [
	"alchemy.run.ts",
	...["apps/app", "apps/app/src", "apps/server/src", "apps/door/src"].flatMap((dir) =>
		readdirSync(join(ROOT, dir))
			.filter((name) => name.endsWith(".ts"))
			.map((name) => `${dir}/${name}`),
	),
]

describe("the date the Workers' runtime behaves as of", () => {
	const declared = sources
		.map((path) => ({ path, text: read(path) }))
		.map(({ path, text }) => ({
			path,
			workers: text.match(WORKER)?.length ?? 0,
			dated: text.match(/compatibility: \{\s*date: COMPATIBILITY_DATE\b/gu)?.length ?? 0,
		}))
		.filter(({ workers, dated }) => workers + dated > 0)

	it("is named by each Worker, so the deploy library's own default moves none", () => {
		assert.deepStrictEqual(
			declared.filter(({ workers, dated }) => workers !== dated),
			[],
		)
	})

	it("is read from all five", () => {
		assert.strictEqual(
			declared.reduce((sum, { workers }) => sum + workers, 0),
			5,
		)
	})
})

describe("the workflows' actions", () => {
	it("are each a commit, with its version beside it: a tag can be moved to other code", () => {
		const used = readdirSync(join(ROOT, ".github/workflows")).flatMap((name) =>
			[...read(`.github/workflows/${name}`).matchAll(/^\s*(?:- )?uses: (.+)$/gmu)].map(
				([, action = ""]) => `${name}: ${action}`,
			),
		)
		assert.isAbove(used.length, 0)
		assert.deepStrictEqual(
			used.filter((line) => !/@[0-9a-f]{40} # v\d+\.\d+\.\d+$/u.test(line)),
			[],
		)
	})
})

describe("the stage a rehearsal's name stands for", () => {
	const stageOf = (name: string) => {
		const { status, stdout } = spawnSync("sh", [join(ROOT, ".github/rehearsal-stage.sh"), name], {
			encoding: "utf8",
		})
		return status === 0 ? stdout.trim() : null
	}

	it("always starts with rehearsal_, so no name reaches the live board", () => {
		assert.strictEqual(stageOf("try1"), "rehearsal_try1")
		assert.strictEqual(stageOf("live"), "rehearsal_live")
		for (const refused of ["", "live_you", "rehearsal_try1", "a b", "try1\nlive", "../x", "Try"]) {
			assert.isNull(stageOf(refused), refused)
		}
	})
})
