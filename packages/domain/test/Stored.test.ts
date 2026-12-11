import { createHash } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { describe, expect, it } from "@effect/vitest"
import { ProjectState } from "@kira/core/Project/Project.aggregate"
import { PROJECT_CARDS_VERSION } from "@kira/core/Project/ProjectCards.projection"
import { ProjectCard } from "@kira/core/Project/ProjectCard"
import { TaskState } from "@kira/tasks/Task.aggregate"
import { TaskCard } from "@kira/tasks/TaskCard"
import { TASK_CARDS_VERSION } from "@kira/tasks/TaskCards.projection"
import type * as JsonSchema from "effect/JsonSchema"
import { HISTORY_VERSION, HistoryEvent, HistoryRecord } from "@kira/core/History/HistoryRow"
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
 *   and put what older records lack in a new event. EventsOnlyGrow, below,
 *   holds every event to its last released shape as well.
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
		entries.push(
			[`aggregate ${aggregate.aggregateName}`, { shape: shapeOf(aggregate.definition.state) }],
			// The id too: every record ever stored is found by its id, and a consumer fed by
			// every record (History) stops at the first id the schema no longer reads. A
			// counter kept under "issue" stopped a deploy that way once its key read only "task".
			[`id ${aggregate.aggregateName}`, { shape: shapeOf(aggregate.definition.id) }],
		)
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
		[
			"projection History",
			{
				version: HISTORY_VERSION,
				shape: shapeOf(Schema.Struct({ events: HistoryEvent, records: HistoryRecord })),
			},
		],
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

/**
 * EventsOnlyGrow: an event, once stored, is read for as long as the board
 * lives. Events.baseline.json holds each event's fields as they were at the
 * last release. Against it an event may only grow: a new event, a new
 * optional field, a choice with more options, a field that may now be null.
 * Removing or renaming an event or a field, making a field required, or
 * changing what a field holds fails, whatever the stored lock says.
 *
 * The baseline moves only on purpose, at a release, once what is deployed
 * reads the new shapes: run this test once with UPDATE_EVENTS_BASELINE=1.
 */

const BASELINE = new URL("./Events.baseline.json", import.meta.url)

/**
 * A field's type, small enough to read in the baseline. A plain type with its
 * checks ("string minLength=1"), a value ("\"done\""), or a union of them
 * ("\"a\" | \"b\" | null") is a string. An object lists its fields (an
 * optional one ends in "?"), a list its items, and a union with an object in
 * it its branches.
 */
export type Shape =
	| string
	| { readonly anyOf: ReadonlyArray<Shape> }
	| { readonly fields: { readonly [name: string]: Shape } }
	| { readonly items: Shape }

const Shape: Schema.Codec<Shape> = Schema.Union([
	Schema.String,
	Schema.Struct({ anyOf: Schema.Array(Schema.suspend(() => Shape)) }),
	Schema.Struct({
		fields: Schema.Record(
			Schema.String,
			Schema.suspend(() => Shape),
		),
	}),
	Schema.Struct({ items: Schema.suspend(() => Shape) }),
])

const decodeBaseline = Schema.decodeUnknownSync(
	Schema.fromJsonString(Schema.Record(Schema.String, Shape)),
)

/** A JSON Schema, as Effect writes one, read field by field. */
const JsonSchemaNode = Schema.Struct({
	$ref: Schema.optional(Schema.String),
	type: Schema.optional(Schema.String),
	enum: Schema.optional(Schema.Array(Schema.Unknown)),
	anyOf: Schema.optional(Schema.Array(Schema.Unknown)),
	properties: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
	required: Schema.optional(Schema.Array(Schema.String)),
	items: Schema.optional(Schema.Unknown),
})
const readJsonSchema = Schema.decodeUnknownSync(JsonSchemaNode)

/** What JSON Schema says of every type and object: not a check of the field's own. */
const UNSAID = new Set(["type", "additionalProperties", "description", "title"])

/** The bounds JSON Schema gives every Int: not a check of the field's own either. */
const isSafeIntegerBound = (key: string, value: unknown) =>
	(key === "minimum" && value === Number.MIN_SAFE_INTEGER) ||
	(key === "maximum" && value === Number.MAX_SAFE_INTEGER)

const branchesOf = (shape: Shape): ReadonlyArray<Shape> =>
	typeof shape === "string"
		? shape.split(" | ")
		: "anyOf" in shape
			? shape.anyOf.flatMap(branchesOf)
			: [shape]

/** The shape of a JSON Schema, with its references followed into `definitions`. */
export const shapeOfJson = (json: unknown, definitions: JsonSchema.Definitions): Shape => {
	const node = readJsonSchema(json)
	if (node.$ref !== undefined) {
		return shapeOfJson(definitions[node.$ref.replace("#/$defs/", "")], definitions)
	}
	if (node.enum !== undefined) {
		return node.enum.map((value) => JSON.stringify(value)).join(" | ")
	}
	if (node.anyOf !== undefined) {
		const branches = node.anyOf.flatMap((branch) => branchesOf(shapeOfJson(branch, definitions)))
		return branches.every((branch) => typeof branch === "string")
			? branches.join(" | ")
			: { anyOf: branches }
	}
	if (node.properties !== undefined) {
		const required = new Set(node.required ?? [])
		return {
			fields: Object.fromEntries(
				Object.entries(node.properties).map(([name, field]) => [
					required.has(name) ? name : `${name}?`,
					shapeOfJson(field, definitions),
				]),
			),
		}
	}
	if (node.items !== undefined) {
		return { items: shapeOfJson(node.items, definitions) }
	}
	const checks = Object.entries(typeof json === "object" && json !== null ? json : {}).flatMap(
		([key, value]) =>
			UNSAID.has(key) || (node.type === "integer" && isSafeIntegerBound(key, value))
				? []
				: [`${key}=${JSON.stringify(value)}`],
	)
	return [node.type ?? "unknown", ...checks.toSorted()].join(" ")
}

const shapeOfEvent = (event: Schema.Top): Shape => {
	const document = Schema.toJsonSchemaDocument(event)
	return shapeOfJson(document.schema, document.definitions)
}

/** Every event of the model and its shape, by tag. */
const eventShapes = (): Record<string, Shape> => {
	const entries: Array<readonly [string, Shape]> = []
	for (const aggregate of Kira.aggregates) {
		for (const event of aggregate.definition.events) {
			entries.push([event.tag, shapeOfEvent(event)])
		}
	}
	return Object.fromEntries(entries.toSorted(([a], [b]) => a.localeCompare(b)))
}

/** The plain type a value is of: "\"done\"" is a string. Undefined for a type. */
const typeOfValue = (branch: string) =>
	branch.startsWith('"')
		? "string"
		: branch === "true" || branch === "false"
			? "boolean"
			: /^-?\d/.test(branch)
				? "number"
				: undefined

type Fields = { readonly fields: { readonly [name: string]: Shape } }

const fieldsShrunk = (was: Fields, now: Fields, at: string): ReadonlyArray<string> => {
	const byName = (shape: Fields) =>
		new Map(
			Object.entries(shape.fields).map(([key, field]) => [
				key.replace(/\?$/, ""),
				{ optional: key.endsWith("?"), field },
			]),
		)
	const before = byName(was)
	const after = byName(now)
	return [
		...[...before].flatMap(([name, old]) => {
			const field = after.get(name)
			if (field === undefined) {
				return [`${at}.${name} was removed`]
			}
			return [
				...(old.optional && !field.optional ? [`${at}.${name} became required`] : []),
				...shrunk(old.field, field.field, `${at}.${name}`),
			]
		}),
		...[...after].flatMap(([name, field]) =>
			before.has(name) || field.optional ? [] : [`${at}.${name} is new, and required`],
		),
	]
}

/**
 * Where `now` reads less than `was` did: each place a stored value of the old
 * shape might no longer read. Empty when `now` only grew.
 */
export const shrunk = (was: Shape, now: Shape, at: string): ReadonlyArray<string> => {
	const before = branchesOf(was)
	const after = branchesOf(now)
	const [one] = before
	const [other] = after
	if (before.length === 1 && after.length === 1 && one !== undefined && other !== undefined) {
		if (
			typeof one === "object" &&
			"fields" in one &&
			typeof other === "object" &&
			"fields" in other
		) {
			return fieldsShrunk(one, other, at)
		}
		if (
			typeof one === "object" &&
			"items" in one &&
			typeof other === "object" &&
			"items" in other
		) {
			return shrunk(one.items, other.items, `${at}[]`)
		}
	}
	return before.flatMap((branch) => {
		const reads = after.some((into) =>
			typeof branch === "string"
				? branch === into || typeOfValue(branch) === into
				: typeof into === "object" && shrunk(branch, into, at).length === 0,
		)
		return reads
			? []
			: [`${at} no longer takes ${typeof branch === "string" ? branch : JSON.stringify(branch)}`]
	})
}

/** Every way the events of `now` read less than those of the baseline. */
export const eventsShrunk = (
	baseline: Readonly<Record<string, Shape>>,
	now: Readonly<Record<string, Shape>>,
): ReadonlyArray<string> =>
	Object.entries(baseline).flatMap(([tag, was]) => {
		const is = now[tag]
		return is === undefined ? [`${tag} was removed`] : shrunk(was, is, tag)
	})

describe("EventsOnlyGrow", () => {
	it("every event only grew since the baseline", () => {
		const now = eventShapes()
		if (process.env["UPDATE_EVENTS_BASELINE"] === "1") {
			writeFileSync(BASELINE, `${JSON.stringify(now, null, "\t")}\n`)
		}
		expect(eventsShrunk(decodeBaseline(readFileSync(BASELINE, "utf8")), now)).toEqual([])
	})

	it("reads an event's fields, choices and checks", () => {
		class Planted extends Schema.Class<Planted, { readonly brand: unique symbol }>("Planted")({
			to: Schema.NullOr(Schema.Literals(["a", "b"])),
			size: Schema.Int,
			name: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1))),
			by: Schema.NullOr(Schema.Struct({ who: Schema.String })),
		}) {}
		expect(shapeOfEvent(Planted)).toEqual({
			fields: {
				to: '"a" | "b" | null',
				size: "integer",
				"name?": "string minLength=1",
				by: { anyOf: [{ fields: { who: "string" } }, "null"] },
			},
		})
	})

	it("passes a planted event that grew", () => {
		const was = {
			Moved: { fields: { to: '"a" | "b"', by: "string", at: { fields: { day: "integer" } } } },
		} satisfies Record<string, Shape>
		const now = {
			Moved: {
				fields: {
					to: '"a" | "b" | "c" | null',
					by: "string",
					at: { anyOf: [{ fields: { day: "integer", "hour?": "integer" } }, "null"] },
					"note?": "string",
				},
			},
			Added: { fields: { at: "integer" } },
		} satisfies Record<string, Shape>
		expect(eventsShrunk(was, now)).toEqual([])
	})

	it("finds a planted event removed, a field removed, renamed, required or retyped", () => {
		const was = {
			Moved: {
				fields: {
					from: "string",
					to: '"a" | "b"',
					size: "integer",
					"note?": "string",
					by: { fields: { who: "string" } },
				},
			},
			Gone: { fields: {} },
		} satisfies Record<string, Shape>
		const now = {
			Moved: {
				fields: {
					previous: "string",
					to: '"a"',
					size: "string",
					note: "string",
					by: { fields: { who: "string minLength=1" } },
				},
			},
		} satisfies Record<string, Shape>
		expect(eventsShrunk(was, now)).toEqual([
			"Moved.from was removed",
			'Moved.to no longer takes "b"',
			"Moved.size no longer takes integer",
			"Moved.note became required",
			"Moved.by.who no longer takes string",
			"Moved.previous is new, and required",
			"Gone was removed",
		])
	})
})

it("a project and a task kept from before records had a type, a home and a version still read", () => {
	const project = Schema.decodeSync(ProjectState)({
		_tag: "Archived",
		title: "text.a",
		description: "text.b",
		status: "planned",
		priority: "none",
		lead: null,
		start: null,
		target: null,
	})
	expect(project).toMatchObject({ _tag: "Archived", type: "Project", home: null, changedAt: 0 })
	const task = Schema.decodeSync(TaskState)({
		_tag: "Live",
		counter: "task",
		number: 3,
		title: "text.a",
		description: "text.b",
		status: "backlog",
		priority: "none",
		assignee: null,
	})
	expect(task).toMatchObject({ _tag: "Live", type: "Task", home: null, changedAt: 0 })
})
