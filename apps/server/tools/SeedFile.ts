import { readFileSync, writeFileSync, openSync, closeSync } from "node:fs"
import { join } from "node:path"
import { Schema } from "effect"
import { Backup } from "@kira/board/Backup"
import { makeBoard } from "@kira/board/Board"
import { databaseAt } from "../../../packages/board/tools/DatabaseAt.ts"

/** Always replace the line seed. The workspace reads it first, even if a newer JSON seed exists. */
export const seedFile = (path: string, folder: string): string => {
	if (!path.endsWith(".json")) {
		return path
	}
	const board = makeBoard(databaseAt(join(folder, "legacy.sqlite")))
	board.restore(Schema.decodeSync(Schema.fromJsonString(Backup))(readFileSync(path, "utf8")))
	const seed = join(folder, "seed.ndjson")
	const file = openSync(seed, "wx")
	try {
		const lines = board.backupLines(0)
		try {
			for (let part = lines.next(0); part !== undefined; part = lines.next(0)) {
				writeFileSync(file, part)
			}
		} finally {
			lines.close()
		}
	} finally {
		closeSync(file)
	}
	return seed
}
