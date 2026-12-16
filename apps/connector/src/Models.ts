import { ModelName } from "@kira/wire/MachineApi"
import type { NamedTool } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Schema from "effect/Schema"
import { paths } from "./Paths.ts"
import { FoldersError } from "./Folders.ts"
import { keptPath } from "./SignIn.ts"

const { dirname, join } = paths

// The model each coding tool starts on here, as this machine's owner set it: in `models.json`, beside
// the folders. One set here goes before the one the connector was started with. A name is checked as
// it is read, not only as it is set: it goes to the tool as an argument.

const Models = Schema.Struct({
	"claude-code": Schema.optionalKey(ModelName),
	codex: Schema.optionalKey(ModelName),
})
export type Models = typeof Models.Type

export const modelsPath = () => join(dirname(keptPath()), "models.json")

const notKept = () => new FoldersError({ message: `Could not read or write ${modelsPath()}` })

/** The models kept, to change them: a file that can't be read fails, and is never written over. */
export const keptModels = Effect.gen(function* () {
	const files = yield* FileSystem.FileSystem
	if (!(yield* files.exists(modelsPath()))) {
		return {} satisfies Models
	}
	return yield* Schema.decodeEffect(Schema.fromJsonString(Models))(
		yield* files.readFileString(modelsPath()),
	)
}).pipe(Effect.mapError(notKept))

/** The models kept. A file that can't be read is none: each tool then starts on its usual one. */
export const readModels = Effect.orElseSucceed(keptModels, (): Models => ({}))

/** Keeps a model for a tool, or none. */
export const keepModel = (tool: NamedTool, model: string | null) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const { [tool]: _, ...others } = yield* keptModels
		const to = modelsPath()
		const models: Models = model === null ? others : { ...others, [tool]: model }
		yield* files.makeDirectory(dirname(to), { recursive: true, mode: 0o700 })
		yield* files.writeFileString(`${to}.new`, `${JSON.stringify(models, null, "\t")}\n`, {
			mode: 0o600,
		})
		yield* files.rename(`${to}.new`, to)
	}).pipe(Effect.mapError(notKept))
