import { Result, Schema } from "effect"
import { Acts, COMMANDS, fieldsOf } from "./DoorSchemas.ts"
import type { Command } from "./DoorSchemas.ts"

// A step of kind "act" runs one of the door's typed commands, with no model in between. Which
// commands may be taken, and whether a step's input fits its command, are decided here, at save
// time; the run itself is the door route's (apps/server), which reads the input again strictly.
//
// An input may hold templates, "{{trigger.body.x}}" or "{{nodes.<step>.output.x}}": they are filled
// in when the run reaches the step, so at save they stand for any value.

/**
 * The commands that make no sense in a run: undoing a change, and making or filling other
 * automations, watches or tasks (those are for a person to set up).
 */
export const ACTS_EXCLUDED: ReadonlySet<string> = new Set([
	"Undo",
	"UndoSession",
	"AutomationCreate",
	"AutomationSaveDraft",
	"WatchAdd",
	"TaskAdd",
])

/** The commands an act step may take: every door command but those. */
export const ACTS_ALLOWED: ReadonlyArray<Command> = COMMANDS.filter(
	(command) => !ACTS_EXCLUDED.has(command),
)

const allowed: ReadonlySet<string> = new Set(ACTS_ALLOWED)

/** A command by its name, when an act step may take it. */
export const actOf = (command: string): Command | undefined =>
	allowed.has(command) ? (command as Command) : undefined

const TEMPLATE = /\{\{[^}]*\}\}/u

/** Whether a value is, or holds, a string with a template in it. */
const hasTemplate = (value: unknown): boolean =>
	typeof value === "string"
		? TEMPLATE.test(value)
		: Array.isArray(value)
			? value.some(hasTemplate)
			: typeof value === "object" && value !== null
				? Object.values(value).some(hasTemplate)
				: false

/**
 * Why a step's input does not fit its command, in words; null when it does, or when all that is
 * unknown is what a template will say. A field given a template is left to the run; every other
 * field must read as the command's schema says, none may be a field the command does not take, and
 * every field it needs must be there.
 */
export const actProblem = (command: string, input: unknown): string | null => {
	const named = actOf(command)
	if (named === undefined) {
		return ACTS_EXCLUDED.has(command)
			? `${command} is not something an automation can do.`
			: `${command} is not a command Kira has.`
	}
	if (typeof input !== "object" || input === null || Array.isArray(input)) {
		return `${command} takes its input as an object of named fields.`
	}
	const schema = Acts[named].input
	const fields = fieldsOf(schema)
	const given = Object.keys(input)
	const unknown = given.filter((key) => !fields.some((field) => field.name === key))
	if (unknown.length > 0) {
		return `${command} takes no ${unknown.map((key) => `"${key}"`).join(", ")}.`
	}
	const missing = fields.filter((field) => !field.optional && !given.includes(field.name))
	if (missing.length > 0) {
		return `${command} needs ${missing.map((field) => field.name).join(", ")}.`
	}
	const shapes = "fields" in schema ? (schema.fields as Readonly<Record<string, Schema.Top>>) : {}
	for (const [key, value] of Object.entries(input)) {
		const shape = shapes[key]
		if (shape === undefined || hasTemplate(value)) {
			continue
		}
		const read = Schema.decodeUnknownResult(shape as Schema.Codec<unknown, unknown>)(value)
		if (Result.isFailure(read)) {
			return `${command}: ${key} ${read.failure.message}`
		}
	}
	return null
}
