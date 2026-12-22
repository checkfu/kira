import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, Schema } from "effect"
import type { PlatformError } from "effect"
import { fileURLToPath, pathToFileURL } from "node:url"
import { parseArgs } from "node:util"
import type { Page } from "playwright-core"
import { SCENES } from "../apps/app/scenes/index.ts"
import { AppRoute } from "../apps/app/src/routes.ts"
import { browser, isFault, looked, SIZES, written } from "./Camera.ts"
import type { Said, Size } from "./Camera.ts"
import { LookFailed, staged } from "./Stage.ts"

// `bun run look <scene> [path]`: the page in a browser, on a workspace of its own that holds the
// scene, as pictures and its console under .look/<scene>. It fails when the page meets an error.

const USAGE = `bun run look <scene> [path] [--do <file>] [--standin]
bun run look --list

--standin runs the agent service stand-in beside the stage, so pages that read a workspace's
model keys show them as the stand-in holds them (one key for OpenAI, none for the rest).`
const OUT = fileURLToPath(new URL("../.look", import.meta.url))

const { positionals, values } = parseArgs({
	allowPositionals: true,
	options: {
		list: { type: "boolean" },
		do: { type: "string" },
		help: { type: "boolean" },
		standin: { type: "boolean" },
	},
})
const listed = [
	"Scenes:",
	...[...SCENES].map(([name, { path }]) => `  ${name}  ${path}`),
	"",
	"Pages:",
	...Object.entries(AppRoute.routes).map(([name, route]) => `  ${name}  ${route.path}`),
].join("\n")

type Act = (page: Page) => void | Promise<void>

/** A script's module: it exports by default what to do to the page. */
const isScript = Schema.is(
	Schema.Struct({ default: Schema.declare((held): held is Act => typeof held === "function") }),
)

/** What to do to the page first, from the file named. */
const script = (file: string) =>
	Effect.tryPromise({
		try: async () => {
			const held: unknown = await import(pathToFileURL(file).href)
			if (!isScript(held)) {
				throw new Error("it exports no function by default")
			}
			const act = held.default
			return async (page: Page) => {
				await act(page)
			}
		},
		catch: (error) =>
			new LookFailed({ message: `${file} is not a script for a page: ${String(error)}` }),
	})

const look = (name: string, path: string | undefined) =>
	Effect.gen(function* () {
		const scene = SCENES.get(name)
		if (scene === undefined) {
			return yield* new LookFailed({ message: `No scene is called ${name}.\n\n${listed}` })
		}
		const act = values.do === undefined ? undefined : yield* script(values.do)
		const open = yield* browser
		const app = yield* staged(name, [scene], { standin: values.standin === true })
		const said: Array<Said> = []
		const sizes: ReadonlyArray<Size> = ["wide", "phone"]
		for (const size of sizes) {
			const seen = yield* looked(open, new URL(path ?? scene.path, app).href, size, {
				act,
				ready: path === undefined || path === scene.path ? scene.ready : undefined,
				diagnostics: `${OUT}/${name}`,
			})
			said.push(...seen.said)
			const { width, height } = SIZES[size]
			yield* Console.log(yield* written(`${OUT}/${name}`, `${width}x${height}.png`, seen.picture))
		}
		yield* Console.log(
			yield* written(`${OUT}/${name}`, "console.json", JSON.stringify(said, null, "\t")),
		)
		const faults = said.filter(isFault)
		if (faults.length > 0) {
			return yield* new LookFailed({
				message: `The page met ${faults.length} errors:\n${faults.map((each) => each.text).join("\n")}`,
			})
		}
	}).pipe(Effect.scoped)

const [name, path] = positionals
const main: Effect.Effect<
	void,
	LookFailed | PlatformError.PlatformError,
	NodeServices.NodeServices
> =
	values.list === true
		? Console.log(listed)
		: name === undefined || values.help === true
			? Console.log(USAGE)
			: look(name, path)

NodeRuntime.runMain(
	main.pipe(
		Effect.tapError((error) => Console.error(error.message)),
		Effect.provide(NodeServices.layer),
	),
	{ disableErrorReporting: true },
)
