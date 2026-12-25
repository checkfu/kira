import { holdsSecret, trackedName } from "@kira/board/MachineWords"
import type { FilesFound, FolderRead, WorkFile } from "@kira/board/MachineWords"
import { valueOr } from "./kira/Selectors.ts"
import type { Loaded } from "./kira/Selectors.ts"
import type { NameOffered } from "./ui/uicontext/components/MentionMenu.ts"

// What "@" offers in a session's message: its files, by path. What its agent changed comes first,
// from anywhere in its work. On the agents' host the saved files follow: a folder at a time, as the
// path is typed, and the files whose text holds the words. A machine offers matching tracked paths in its worktree.
// A file whose name says it holds a secret is never offered, as the Files panel never lists one.

/** The most of each kind offered: enough to pick from, few enough to read. */
const OFFERED = 6
/** The fewest letters searched for inside files: one or two are in nearly every file. */
const SEARCHED_FROM = 3

/** The place of a path's parent folder: "/src/a.ts" is "/src", "/a.ts" is "/". */
export const parentOf = (path: string): string => {
	const cut = path.lastIndexOf("/")
	return cut <= 0 ? "/" : path.slice(0, cut)
}

/** What is typed, as the folder it is in and the letters of the name begun there. */
const placeOf = (root: string, query: string) => {
	const cut = query.lastIndexOf("/")
	return cut === -1
		? { folder: root, begun: query }
		: { folder: `${root}/${query.slice(0, cut)}`, begun: query.slice(cut + 1) }
}

/** The folder to read for what is typed; none while no file is being named. */
export const folderNamed = (id: string, root: string | undefined, query: string | null) =>
	root === undefined || query === null
		? undefined
		: { kind: "code" as const, id, path: placeOf(root, query).folder, page: null }

/** The words to search the saved files for; none for a path, which its folder answers. */
export const wordsNamed = (id: string, root: string | undefined, query: string | null) =>
	root === undefined || query === null || query.length < SEARCHED_FROM || query.includes("/")
		? undefined
		: { kind: "code" as const, id, query }

/** A path as it is read in the list: from the project's root, which every one of them is under. */
const within = (root: string | undefined, path: string) =>
	root !== undefined && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path

const fileOffered = (
	group: string,
	path: string,
	root: string | undefined,
	detail?: string,
): NameOffered => ({
	id: path,
	group,
	label: within(root, path),
	...(detail === undefined ? {} : { detail }),
	figure: { _tag: "Icon", name: "doc" },
	text: path,
})

/** The files its work changed whose path holds the letters typed. One it removed is not there to name. */
const changedNamed = (
	files: ReadonlyArray<Pick<WorkFile, "path" | "kind">>,
	query: string | null,
	root?: string,
): ReadonlyArray<NameOffered> =>
	query === null
		? []
		: files
				.filter(
					(file) =>
						file.kind !== "removed" &&
						!holdsSecret(file.path) &&
						within(root, file.path).toLowerCase().includes(query.toLowerCase()),
				)
				.slice(0, OFFERED)
				.map((file) => fileOffered("Changed here", file.path, root))

/** What is typed, as it is looked for in one of a session's several repositories: past the folder that is in. */
export const askedIn = (folder: string | null, query: string): string =>
	folder !== null && query.toLowerCase().startsWith(`${folder}/`.toLowerCase())
		? query.slice(folder.length + 1)
		: query

export const localNames = (
	changed: ReadonlyArray<Pick<WorkFile, "path" | "kind">>,
	query: string | null,
	id: string,
	machine: string,
	read:
		| Loaded<{
				readonly id: string
				readonly machine: string
				readonly query: string
				readonly paths: ReadonlyArray<string>
		  }>
		| undefined,
	/** the folder the paths read are in, where they are of one of several repositories */
	folder: string | null = null,
) => {
	const first = changedNamed(changed, query)
	if (query === null || read === undefined) {
		return first
	}
	const asked = askedIn(folder, query)
	const paths = valueOr(read, [], (answer) =>
		answer.id === id && answer.machine === machine && answer.query === asked ? answer.paths : [],
	)
	const seen = new Set(changed.map(({ path }) => path))
	const names = [...new Set(paths)]
		.filter((path) => !seen.has(path) && trackedName(path, asked))
		.slice(0, OFFERED)
	return [
		...first,
		...names.map((path) =>
			fileOffered("Files", folder === null ? path : `${folder}/${path}`, undefined),
		),
	]
}

/** Everything "@" offers in a session on the agents' host. */
export const filesNamed = (
	reads: {
		readonly changed: ReadonlyArray<Pick<WorkFile, "path" | "kind">>
		readonly folder: Loaded<FolderRead>
		readonly found: Loaded<FilesFound>
	},
	root: string,
	query: string | null,
): ReadonlyArray<NameOffered> => {
	if (query === null) {
		return []
	}
	const { folder, begun } = placeOf(root, query)
	const changed = changedNamed(reads.changed, query, root)
	const seen = new Set(changed.map(({ id }) => id))
	const here = valueOr(reads.folder, [], ({ entries }) => entries)
		// the last folder read is held until the next is in: its files are not in this one
		.filter(
			(entry) =>
				parentOf(entry.path) === folder &&
				!seen.has(entry.path) &&
				(entry.kind === "folder" || !holdsSecret(entry.path)) &&
				entry.name.toLowerCase().startsWith(begun.toLowerCase()),
		)
		.slice(0, OFFERED)
		.map((entry): NameOffered =>
			entry.kind === "folder"
				? {
						id: entry.path,
						group: "Files",
						label: `${within(root, entry.path)}/`,
						figure: { _tag: "Icon", name: "folder" },
						// still being named: what is in it is offered next
						text: `@${within(root, entry.path)}/`,
					}
				: fileOffered("Files", entry.path, root),
		)
	for (const { id } of here) {
		seen.add(id)
	}
	const holding =
		wordsNamed("", root, query) === undefined
			? []
			: valueOr(reads.found, [], ({ matches }) => matches)
					.filter((match, at, all) => {
						const first = all.findIndex((other) => other.path === match.path) === at
						// one read for other words may be held a moment longer
						return (
							first &&
							!holdsSecret(match.path) &&
							match.text.includes(query) &&
							!seen.has(match.path)
						)
					})
					.slice(0, OFFERED)
					.map((match) => fileOffered("With these words", match.path, root, match.text.trim()))
	return [...changed, ...here, ...holding]
}
