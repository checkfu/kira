import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Schema from "effect/Schema"
import { paths } from "./Paths.ts"
import { keptPath } from "./SignIn.ts"

const { dirname, join, sep } = paths

/**
 * The folders this machine keeps for projects: a project's sessions start
 * in its folder, and every other session in the folder the connector was
 * started with. Kept here, beside the sign-in, and nowhere in kira: kira
 * knows nothing of this machine's disk.
 *
 * A folder is kept under the project's id, so renaming a project in kira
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

/** Where each bot that runs here has a folder of its own, beside the sign-in and named by its id. */
export const botFoldersPath = () => join(dirname(keptPath()), "bots")

const notKept = () => new FoldersError({ message: `Could not read or write ${foldersPath()}` })

/**
 * The folders kept, to change them: none where there is no file yet. A file that is there and can't
 * be read as them fails, so it is never written over with less than it held.
 */
export const keptFolders = Effect.gen(function* () {
	const files = yield* FileSystem.FileSystem
	if (!(yield* files.exists(foldersPath()))) {
		return {} satisfies Folders
	}
	const stored = yield* files.readFileString(foldersPath())
	return yield* Schema.decodeEffect(Schema.fromJsonString(Folders))(stored)
}).pipe(Effect.mapError(notKept))

/** Writes them whole beside the file first, so one cut off on the way leaves the file as it was. */
const writeFolders = (folders: Folders) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const to = foldersPath()
		yield* files.makeDirectory(dirname(to), { recursive: true, mode: 0o700 })
		yield* files.writeFileString(`${to}.new`, `${JSON.stringify(folders, null, "\t")}\n`, {
			mode: 0o600,
		})
		yield* files.rename(`${to}.new`, to)
	}).pipe(Effect.mapError(notKept))

/** Keeps a folder for a project, in place of any kept for it before. */
export const keepFolder = (
	project: { readonly id: string; readonly title: string },
	path: string,
) =>
	Effect.flatMap(keptFolders, (folders) =>
		writeFolders({ ...folders, [project.id]: { title: project.title, path } }),
	)

/** Keeps none for a project: its sessions start where every other session does. */
export const dropFolder = (project: string) =>
	Effect.flatMap(keptFolders, ({ [project]: _, ...others }) => writeFolders(others))

/** The folder kept for a project, if one is. Read each time, so a folder kept while this runs is used. */
export const folderOf = (project: string) =>
	Effect.map(keptFolders, (folders: Folders): string | undefined => folders[project]?.path)

/** The projects whose folder this one is, or is in: the nearest folder's, more than one where they share it. */
export const projectsAt = (folder: string) =>
	Effect.map(keptFolders, (folders: Folders): ReadonlyArray<string> => {
		const around = Object.entries(folders).filter(
			([, { path }]) => folder === path || folder.startsWith(join(path, sep)),
		)
		const nearest = Math.max(...around.map(([, { path }]) => path.length))
		return around.flatMap(([project, { path }]) => (path.length === nearest ? [project] : []))
	})
