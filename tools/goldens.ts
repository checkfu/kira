import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, FileSystem } from "effect"
import { parseArgs } from "node:util"
import pixelmatch from "pixelmatch"
import { PNG } from "pngjs"
import { DESIGNS } from "../apps/app/scenes/index.ts"
import { browser, isFault, looked, written } from "./Camera.ts"
import { LookFailed, staged } from "./Stage.ts"

// `bun run goldens`: each design scene's canvas in a browser, compared with the picture kept of it
// in apps/app/scenes/goldens. Letters are drawn differently by each system, so the kept pictures
// are the ones GitHub's runner takes; `--update` keeps what this run takes, on that runner.

const { values } = parseArgs({
	options: {
		update: { type: "boolean" },
		/** take every picture this many times, to see that a page draws the same each time */
		times: { type: "string", default: "1" },
	},
})

const KEPT = new URL("../apps/app/scenes/goldens", import.meta.url).pathname
const OUT = new URL("../.look/goldens", import.meta.url).pathname

const CANVAS = '[role="application"][aria-label="Canvas"]'

/** How unlike two dots' colors may be, from 0 to 1, before they count as different. */
const DOT_APART = 0.02
/** How many dots may differ: a few along a curve's edge, and fewer than any line's. */
const DOTS_APART = 20

/** How many dots of two pictures differ, and a picture of where; null when their sizes do. */
const compared = (kept: Uint8Array, taken: Uint8Array) => {
	const before = PNG.sync.read(Buffer.from(kept))
	const after = PNG.sync.read(Buffer.from(taken))
	if (before.width !== after.width || before.height !== after.height) {
		return null
	}
	const { width, height } = before
	const where = new PNG({ width, height })
	const apart = pixelmatch(before.data, after.data, where.data, width, height, {
		threshold: DOT_APART,
		// an edge's blended dots count too: a line a little wider changes little else
		includeAA: true,
	})
	return { apart, where: PNG.sync.write(where) }
}

/** One scene's picture against the kept one; answers what is wrong with it, if anything. */
const checked = (name: string, taken: Uint8Array) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		yield* written(`${OUT}/taken`, `${name}.png`, taken)
		const path = `${KEPT}/${name}.png`
		if (values.update === true) {
			yield* written(KEPT, `${name}.png`, taken)
			return []
		}
		if (!(yield* files.exists(path))) {
			return [`${name}: no picture is kept of it`]
		}
		const kept = yield* files.readFile(path)
		const found = compared(kept, taken)
		if (found !== null && found.apart <= DOTS_APART) {
			yield* Console.log(`${name}: the same (${found.apart} dots apart)`)
			return []
		}
		yield* written(`${OUT}/diff`, `${name}.kept.png`, kept)
		yield* written(`${OUT}/diff`, `${name}.taken.png`, taken)
		if (found === null) {
			return [`${name}: its canvas is another size`]
		}
		yield* written(`${OUT}/diff`, `${name}.diff.png`, found.where)
		return [`${name}: ${found.apart} dots differ`]
	})

const goldens = Effect.gen(function* () {
	const open = yield* browser
	const app = yield* staged("goldens", Object.values(DESIGNS))
	const wrong: Array<string> = []
	for (let n = 0; n < Number(values.times); n++) {
		for (const [name, scene] of Object.entries(DESIGNS)) {
			// one that could not be taken is said with the rest, so a run names everything wrong
			const found = yield* looked(open, new URL(scene.path, app).href, "wide", {
				part: CANVAS,
			}).pipe(
				Effect.flatMap(({ picture, said }) =>
					Effect.map(checked(name, picture), (apart) => [
						...said.filter(isFault).map((each) => `${name}: ${each.text}`),
						...apart,
					]),
				),
				Effect.catchTag("LookFailed", (error) => Effect.succeed([`${name}: ${error.message}`])),
			)
			wrong.push(...found)
		}
	}
	if (wrong.length > 0) {
		return yield* new LookFailed({
			message: `${wrong.join("\n")}\n\nThe pictures are in .look/goldens/diff. If the change is meant, keep the run's own: see CONTRIBUTING.md, Pictures.`,
		})
	}
}).pipe(Effect.scoped)

NodeRuntime.runMain(
	goldens.pipe(
		Effect.tapError((error) => Console.error(error.message)),
		Effect.provide(NodeServices.layer),
	),
	{ disableErrorReporting: true },
)
