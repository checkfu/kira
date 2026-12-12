import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { dirname, join } from "node:path"
import { keptPath } from "./SignIn.ts"

/**
 * The folders this machine keeps for projects: a project's sessions start
 * in its folder, and every other session in the folder the connector was
 * started with. Kept here, beside the sign-in, and nowhere in Kira: Kira
 * knows nothing of this machine's disk.
 *
 * A folder is kept under the project's id, so renaming a project in Kira
 * never sends a session into another project's folder. The title is a label
 * for the person reading the file.
 */
const Folders = Schema.Record(
	Schema.String,
	Schema.Struct({ title: Schema.String, path: Schema.String }),
)
export type Folders = typeof Folders.Type

export class FoldersError extends Data.TaggedError("FoldersError")<{
	readonly message: string
}> {}

/** Where the folders are kept: `folders.json`, beside the sign-in. */
export const foldersPath = () => join(dirname(keptPath()), "folders.json")

/** The folders kept. None kept, or a file that cannot be read as them, is none. */
export const readFolders = Effect.gen(function* () {
	const files = yield* FileSystem.FileSystem
	const stored = yield* Effect.option(files.readFileString(foldersPath()))
	return Option.getOrElse(
		Option.flatMap(stored, Schema.decodeOption(Schema.fromJsonString(Folders))),
		(): Folders => ({}),
	)
})

/** Keeps a folder for a project, in place of any kept for it before. */
export const keepFolder = (
	project: { readonly id: string; readonly title: string },
	path: string,
) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const folders = yield* readFolders
		const to = foldersPath()
		yield* files.makeDirectory(dirname(to), { recursive: true })
		yield* files.writeFileString(
			to,
			`${JSON.stringify({ ...folders, [project.id]: { title: project.title, path } }, null, "\t")}\n`,
		)
	}).pipe(Effect.mapError(() => new FoldersError({ message: `Could not write ${foldersPath()}` })))

/** The folder kept for a project, if one is. Read each time, so a folder kept while this runs is used. */
export const folderOf = (project: string) =>
	Effect.map(readFolders, (folders): string | undefined => folders[project]?.path)
