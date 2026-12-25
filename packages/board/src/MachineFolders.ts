import { Schema } from "effect"
import { MachineId } from "./Machines.ts"
import { Id } from "./Values.ts"

// The folders on its person's own computers that a bot may work in: none until they give it one, on
// its page. A folder is one that computer keeps for a project. kira keeps the project and never the
// path, and the computer finds the folder by it each time.

/** Whether the bot may change files there, and what waits for its person's yes. A command always does. */
export const FolderWrites = Schema.Literals([
	/** it only reads */
	"no",
	/** it asks before each file it writes, and may ask to run a command */
	"each",
	/** it writes files without asking, but for one that something runs later, and may ask to run a command */
	"always",
])
export type FolderWrites = typeof FolderWrites.Type

const MachineFolder = Schema.Struct({
	machine: MachineId,
	project: Id,
	/** what the bot and its person call it: the project's name as it was when they gave it, as anyone may rename a project */
	name: Schema.String,
	writes: FolderWrites,
})
export type MachineFolder = typeof MachineFolder.Type

export const MACHINE_FOLDERS_MOST = 20

type Named = Pick<MachineFolder, "machine" | "project">
export const isFolder =
	(one: Named) =>
	(other: Named): boolean =>
		other.machine === one.machine && other.project === one.project

export const MachineFolders = Schema.Array(MachineFolder).check(
	Schema.isMaxLength(MACHINE_FOLDERS_MOST),
	Schema.makeFilter(
		(folders: ReadonlyArray<MachineFolder>) =>
			folders.every((folder, at) => folders.findIndex(isFolder(folder)) === at) ||
			"Each folder is listed once",
	),
)
export type MachineFolders = typeof MachineFolders.Type

/** Folders as they stand once others could change what the bot is told: a file it would write unasked is asked for. */
export const askingEach = (folders: MachineFolders): MachineFolders =>
	folders.map((folder) =>
		folder.writes === "always" ? { ...folder, writes: "each" as const } : folder,
	)

/** Whether one of these lets the bot write files unasked where it was not let before. */
export const letsMore = (had: MachineFolders, has: MachineFolders): boolean =>
	has.some(
		(folder) =>
			folder.writes === "always" &&
			!had.some((each) => isFolder(folder)(each) && each.writes === "always"),
	)

/** One folder given, changed, or with `writes` null taken away. The others stay as they are. */
export const MachineFolderChange = Schema.Struct({
	machine: MachineId,
	project: Id,
	writes: Schema.NullOr(FolderWrites),
})

const FoldersJson = Schema.fromJsonString(MachineFolders)
/** The field of a bot's record that holds them. */
export const MachineFoldersText = Schema.String.check(
	Schema.makeFilter((text: string) => Schema.decodeOption(FoldersJson)(text)._tag === "Some"),
)
export const machineFoldersText = Schema.encodeSync(FoldersJson)
/** None where what is kept can't be read. */
export const machineFoldersOf = (text: string): MachineFolders => {
	const read = Schema.decodeOption(FoldersJson)(text)
	return read._tag === "Some" ? read.value : []
}
