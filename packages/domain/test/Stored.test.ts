import { createHash } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { expect, it } from "@effect/vitest"
import { PROJECT_CARDS_VERSION } from "@kira/core/Project/ProjectCards.projection"
import { ProjectCard } from "@kira/core/Project/ProjectCard"
import { TaskCard } from "@kira/tasks/TaskCard"
import { TASK_CARDS_VERSION } from "@kira/tasks/TaskCards.projection"
import * as Schema from "effect/Schema"
import { Kira } from "../src/Kira.model.ts"

/**
 * What a deployed board keeps, and reads back with the schemas in this code:
 * each aggregate's state and events as they were written, each view's state,
 * each projection's rows. A schema that no longer reads what is stored fails
 * where it is read, and a failed delivery holds up every delivery behind it.
 *
 * Stored.lock.json holds each shape as it was last agreed. This test fails
 * when a shape differs from its lock:
 *
 * - A view's state or a projection's row: bump its `version`. The deploy
 *   then builds it again from the events, and nothing reads the old shape.
 * - An aggregate's state or an event: nothing rebuilds these, so the new
 *   schema has to read the old data. Add a state field with
 *   `Schema.withDecodingDefaultKey`, an event field with `Schema.optionalKey`,
 *   and put what older records lack in a new event.
 *
 * Then run the test once with UPDATE_STORED_LOCK=1 to agree the new shapes.
 * It does not relock a view or projection whose version stayed the same.
 */

const LOCK = new URL("./Stored.lock.json", import.meta.url)

const Locked = Schema.Struct({
	version: Schema.optional(Schema.Int),
	/** A digest of the schema as JSON Schema: the code holds the schema itself. */
	shape: Schema.String,
})
type Locked = typeof Locked.Type

const decodeLock = Schema.decodeUnknownSync(
	Schema.fromJsonString(Schema.Record(Schema.String, Locked)),
)

const shapeOf = (schema: Schema.Top) => {
	const document = Schema.toJsonSchemaDocument(schema)
	return createHash("sha256")
		.update(JSON.stringify({ schema: document.schema, definitions: document.definitions }))
		.digest("hex")
		.slice(0, 16)
}

/** Every stored shape of the model, by a name that says what kind it is. */
const stored = (): Record<string, Locked> => {
	const entries: Array<readonly [string, Locked]> = []
	for (const aggregate of Kira.aggregates) {
		entries.push([
			`aggregate ${aggregate.aggregateName}`,
			{ shape: shapeOf(aggregate.definition.state) },
		])
		for (const event of aggregate.definition.events) {
			entries.push([`event ${event.tag}`, { shape: shapeOf(event) }])
		}
	}
	for (const view of Kira.views) {
		if (view.definition.state !== undefined) {
			entries.push([
				`view ${view.viewName}`,
				{ version: view.definition.version ?? 0, shape: shapeOf(view.definition.state) },
			])
		}
	}
	entries.push(
		["projection TaskCards", { version: TASK_CARDS_VERSION, shape: shapeOf(TaskCard) }],
		["projection ProjectCards", { version: PROJECT_CARDS_VERSION, shape: shapeOf(ProjectCard) }],
	)
	return Object.fromEntries(entries.toSorted(([a], [b]) => a.localeCompare(b)))
}

const rebuilt = (name: string) => name.startsWith("view ") || name.startsWith("projection ")

it("what is stored still reads", () => {
	const now = stored()
	const locked: Record<string, Locked> = existsSync(LOCK)
		? decodeLock(readFileSync(LOCK, "utf8"))
		: {}
	const update = process.env["UPDATE_STORED_LOCK"] === "1"

	const fallen: Array<string> = []
	for (const [name, was] of Object.entries(locked)) {
		const is = now[name]
		if (is === undefined || is.shape === was.shape) {
			// Gone, or as it was. A kind that is gone leaves its stored data unread.
			continue
		}
		if (rebuilt(name)) {
			if ((is.version ?? 0) <= (was.version ?? 0)) {
				fallen.push(
					`${name} changed shape at version ${was.version ?? 0}: bump its version, so the deploy builds it again`,
				)
			}
		} else if (!update) {
			fallen.push(
				`${name} changed shape, and nothing rebuilds it: make the new schema read the old data, then run once with UPDATE_STORED_LOCK=1`,
			)
		}
	}
	if (!update) {
		for (const name of Object.keys(now)) {
			if (locked[name] === undefined) {
				fallen.push(`${name} is new: run once with UPDATE_STORED_LOCK=1 to lock its shape`)
			}
		}
	}
	expect(fallen).toEqual([])

	if (update) {
		writeFileSync(LOCK, `${JSON.stringify(now, null, "\t")}\n`)
	}
})
