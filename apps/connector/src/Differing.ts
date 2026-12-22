import { holdsSecret } from "@kira/wire/MachineApi"
import type { SessionWork } from "@kira/wire/MachineApi"

// What git says differs, read as files.

type WorkFile = SessionWork["files"][number]

/** The exit code a git that printed more than is read is given. */
export const SAID_TOO_MUCH = -2

/**
 * What `git diff --numstat -z -M <base>` and `git diff --name-status -z -M <base>` say, as
 * files: each path with its kind and its line counts. A binary file has no counts.
 */
export const filesOf = (numstat: string, nameStatus: string): ReadonlyArray<WorkFile> => {
	const lines = new Map<string, WorkFile["lines"]>()
	const counts = numstat.split("\0")
	for (let at = 0; at < counts.length; at += 1) {
		// Only the first two tabs delimit fields. A path may contain tabs and newlines.
		const [, added, removed, path] = /^(\d+|-)\t(\d+|-)\t(.*)$/su.exec(counts[at] ?? "") ?? []
		if (added === undefined || removed === undefined || path === undefined) {
			continue
		}
		// a renamed file's two names follow, each on its own
		const name = path === "" ? (counts[(at += 2)] ?? "") : path
		lines.set(
			name,
			added === "-" || removed === "-" ? null : { added: Number(added), removed: Number(removed) },
		)
	}
	const files: Array<WorkFile> = []
	const names = nameStatus.split("\0")
	for (let at = 0; at + 1 < names.length; at += 2) {
		const status = names[at] ?? ""
		const first = names[at + 1] ?? ""
		const renamed = status.startsWith("R") || status.startsWith("C")
		const path = renamed ? (names[(at += 1) + 1] ?? "") : first
		if (path === "") {
			continue
		}
		const counted = lines.get(path) ?? null
		files.push({
			path,
			kind: status.startsWith("A")
				? "added"
				: status.startsWith("D")
					? "removed"
					: status.startsWith("R")
						? "renamed"
						: status.startsWith("C")
							? "added"
							: "changed",
			...(status.startsWith("R") ? { from: first } : {}),
			lines: holdsSecret(path) ? null : counted,
		})
	}
	return files
}
