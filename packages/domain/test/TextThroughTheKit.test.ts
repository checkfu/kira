import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "@effect/vitest"

/**
 * TextThroughTheKit: free text lives in one text table, and only the kit
 * (packages/kit/src/Text.ts) and its one server adapter (TextDatabase.ts and
 * the migrations that make the table) name it. Every app and projection reads
 * and writes text by reference, through the kit, so purge can erase a
 * record's text in one place.
 */

const ROOT = fileURLToPath(new URL("../../../", import.meta.url))

/** The files that may name the text table, relative to the repository. */
const ALLOWED = new Set([
	"packages/kit/src/Text.ts",
	"apps/server/src/TextDatabase.ts",
	"apps/server/test/Migrations.test.ts",
	// This test, for the SQL it plants.
	"packages/domain/test/TextThroughTheKit.test.ts",
])
const ALLOWED_FOLDERS = ["apps/server/migrations/"]

/** SQL that names the text table: a statement on it, or one of its columns by the table's name. */
const NAMES_TEXT_TABLE =
	/\b(?:FROM|INTO|UPDATE|JOIN|TABLE|EXISTS|ON)\s+text\b|\btext\.(?:record|digest)\b/

/** The source files under a folder, relative to the repository, leaving out what is installed or built. */
const sourcesIn = (root: string, folder: string): ReadonlyArray<string> =>
	readdirSync(join(root, folder), { withFileTypes: true }).flatMap((entry) => {
		const path = `${folder}/${entry.name}`
		if (entry.isDirectory()) {
			return entry.name === "node_modules" || entry.name.startsWith(".") || entry.name === "dist"
				? []
				: sourcesIn(root, path)
		}
		return /\.(?:tsx?|sql)$/.test(entry.name) ? [path] : []
	})

/** Every file under these folders that names the text table, but may not. */
export const textTableReaders = (root: string, folders: ReadonlyArray<string>) =>
	folders
		.flatMap((folder) => sourcesIn(root, folder))
		.filter(
			(file) => !ALLOWED.has(file) && !ALLOWED_FOLDERS.some((allowed) => file.startsWith(allowed)),
		)
		.filter((file) => NAMES_TEXT_TABLE.test(readFileSync(join(root, file), "utf8")))

describe("TextThroughTheKit", () => {
	it("no file outside the kit and its server adapter names the text table", () => {
		expect(textTableReaders(ROOT, ["apps", "packages"])).toEqual([])
	})

	it("finds the text table named in SQL, and passes prose about text", () => {
		for (const sql of [
			"SELECT body FROM text WHERE record = ?",
			"INSERT INTO text (record, digest, body) VALUES (?, ?, ?)",
			"DELETE FROM text WHERE record = ?",
			"CREATE TABLE IF NOT EXISTS text (",
			"AFTER DELETE ON text BEGIN",
			"WHERE text.record = task_cards.id",
		]) {
			expect(NAMES_TEXT_TABLE.test(sql), sql).toBe(true)
		}
		for (const prose of [
			"Free text is never in an event",
			"reads text by reference",
			"const text = yield* openText(card.title)",
			"from the text the kit opened",
			"fontSize: text.body,",
		]) {
			expect(NAMES_TEXT_TABLE.test(prose), prose).toBe(false)
		}
	})
})
