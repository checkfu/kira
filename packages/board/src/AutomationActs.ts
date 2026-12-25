import { Result, Schema } from "effect"
import { Acts, COMMANDS, fieldsOf } from "./DoorSchemas.ts"
import type { Command } from "./DoorSchemas.ts"
export * from "./AutomationActWire.ts"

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
	// its link is shown to the person who says yes, which nobody does in a run
	"DesignShare",
	// the page is read and laid out before the command runs, for the agent that waits on the call
	"DesignCapture",
	"TaskAdd",
	// a card in a bot's conversation with its person, made from there
	"TaskSuggest",
	"WorkOffer",
	// what a bot should do is its person's to say, in a chat with it, not a run's
	"InstructionsSet",
	"SelfSet",
	// nor is setting up its person's other bots, which waits for their yes
	"BotMake",
	"BotChange",
	"BotRetire",
	// a secret, or an app to use, is asked of a person in their chat, not by a run
	"SecretAsk",
	"ConnectionOffer",
	// a bot hands work on from its own chat, not from a run
	"Handoff",
	"HelpersStart",
	// for an app outside kira: a run has its own way to a bot, a chat step
	"BotAsk",
	"BotSay",
	// kept in the conversation it is made in, which a run has none of
	"PictureMake",
	// a bot works on its person's computer only while they are in a conversation with it
	"MachineRead",
	"MachineWrite",
	"MachineRun",
	"Propose",
	// a bot's notes are its own, kept in its conversations
	"Remember",
	"Forget",
	"Recall",
	"SkillPropose",
	"ProposeShared",
	// a run may not switch automations off or archive them: that is a person's call, as only a
	// person turns one on
	"AutomationTurnOff",
	"AutomationArchive",
	// only an agent stops a session, one it started itself
	"CodeStop",
])

/** The commands an act step may take: every door command but those. */
export const ACTS_ALLOWED: ReadonlyArray<Command> = COMMANDS.filter(
	(command) => !ACTS_EXCLUDED.has(command),
)

/** A command by its name, when an act step may take it. */
export const actOf = (command: string): Command | undefined =>
	ACTS_ALLOWED.find((each) => each === command)

/** Whether a value is a schema that reads any input to any output, as a command's field does. */
const isCodec = (shape: unknown): shape is Schema.Codec<unknown, unknown> => Schema.isSchema(shape)

/** Where a message may go: a step that posts one names one of these. */
const MESSAGE_HOMES = ["channel", "issue", "project", "doc"]

// looked for from its end: from each "{{" of a text of them, it would take time by the square of it
const TEMPLATE = /(?<=\{\{[^}]*)\}\}/u

/** Whether a value is, or holds, a string with a template in it. */
const hasTemplate = (value: unknown): boolean =>
	typeof value === "string"
		? TEMPLATE.test(value)
		: Array.isArray(value)
			? value.some(hasTemplate)
			: typeof value === "object" && value !== null
				? Object.values(value).some(hasTemplate)
				: false

/** A field's name inside a sentence: "replyTo" is "reply to". */
const inWords = (name: string): string =>
	name === "rows" || name === "set"
		? "cells"
		: name.replaceAll(/([a-z0-9])([A-Z])/gu, "$1 $2").toLowerCase()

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
			: `${command} is not a command kira has.`
	}
	if (typeof input !== "object" || input === null || Array.isArray(input)) {
		return `${command} takes its input as an object of named fields.`
	}
	const schema = Acts[named].input
	const fields = fieldsOf(schema)
	const held: ReadonlyArray<readonly [string, unknown]> = Object.entries(input)
	const given = held.map(([key]) => key)
	const unknown = given.filter((key) => !fields.some((field) => field.name === key))
	if (unknown.length > 0) {
		return `${command} takes no ${unknown.map((key) => `"${key}"`).join(", ")}.`
	}
	const missing = fields.filter((field) => !field.optional && !given.includes(field.name))
	if (missing.length > 0) {
		// read on the step's own card, beside the field it names. SEEN: "MessagePost needs body."
		const fields_ = missing.map((field) => inWords(field.name))
		return `Fill in its ${fields_.slice(0, -1).join(", ")}${fields_.length > 1 ? " and " : ""}${fields_.at(-1) ?? ""}.`
	}
	if (named === "MessagePost" && !MESSAGE_HOMES.some((home) => given.includes(home))) {
		return "Say where it is posted: a channel, an issue, a project or a doc."
	}
	const shapes = "fields" in schema ? Object.entries<Schema.Top>(schema.fields) : []
	for (const [key, value] of held) {
		const shape = shapes.find(([name]) => name === key)?.[1]
		if (!isCodec(shape) || hasTemplate(value)) {
			continue
		}
		const read = Schema.decodeUnknownResult(shape)(value)
		if (Result.isFailure(read)) {
			return `${command}: ${key} ${read.failure.message}`
		}
	}
	return null
}
