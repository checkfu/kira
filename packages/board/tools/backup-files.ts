import { Schema } from "effect"
import type { Sql } from "../src/Sql.ts"
import { rows } from "../src/Sql.ts"

const Attachment = Schema.Struct({ blob: Schema.String, size: Schema.Int })

interface Inventory {
	readonly complete: boolean
	readonly asOf: number
	readonly objects: ReadonlyArray<{ readonly key: string; readonly size: number }>
}

/** Run against the restored database. Even a full size match says nothing about byte integrity. */
export const compareFiles = (sql: Sql, inventory: Inventory, asOf: number) => {
	const files = rows(sql, Attachment, "SELECT blob,size FROM files WHERE home IS NOT NULL")
	const counts = {
		referenced: files.length,
		matchingSize: 0,
		missing: 0,
		mismatched: 0,
		unknown: 0,
	}
	if (!inventory.complete || inventory.asOf !== asOf) {
		return { ...counts, unknown: files.length }
	}
	const sizes = new Map<string, number | null>()
	for (const { key, size } of inventory.objects) {
		const previous = sizes.get(key)
		sizes.set(key, previous === undefined || previous === size ? size : null)
	}
	for (const { blob, size } of files) {
		const seen = sizes.get(blob)
		if (seen === undefined) {
			counts.missing += 1
		} else if (seen === null) {
			counts.unknown += 1
		} else if (seen === size) {
			counts.matchingSize += 1
		} else {
			counts.mismatched += 1
		}
	}
	return counts
}
