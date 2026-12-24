import { scrubbed } from "@kira/board/Scrubbed"
import { Option, Schema } from "effect"
import { saidIn, textOf } from "../src/CheckfuEvents.ts"
import type { StoredEvent } from "../src/CheckfuEvents.ts"
import { DoorTools } from "../src/DoorTools.ts"
import type { BotScript } from "../test/BotScript.ts"

// A conversation that happened, made into a script a test plays (test/BotScript.ts): what was
// said, what the bot called at kira's door, and what it answered. Nothing of the workspace it came
// from is kept but the words, and those are scrubbed. Its issues become KIR-1 and on, and an id
// the door gave out becomes `{{n}}`, the id the nth call answers when it is played.

type Stored = typeof StoredEvent.Type
type Turn = { calls: Array<BotScript["turns"][number]["calls"][number]>; text: string }

/** An issue's key, or the id of any other record. */
const NAMED = /\b(?:[A-Z]{1,5}-\d+|[a-z]+_[0-9a-z_]{8,})\b/gu
/** The id of a record other than an issue, as the door makes them. */
const RECORD = /\b[a-z]+_[0-9a-z_]{16,}\b/gu
const ISSUE = /^([A-Z]{1,5})-\d+$/u

const Input = Schema.Record(Schema.String, Schema.Json)
const readInput = Schema.decodeUnknownOption(Input)

/** Every text in a call's input, scrubbed. */
const clean = (value: Schema.Json): Schema.Json =>
	typeof value === "string"
		? scrubbed(value)
		: Array.isArray(value)
			? value.map(clean)
			: typeof value === "object" && value !== null
				? Object.fromEntries(Object.entries(value).map(([key, each]) => [key, clean(each)]))
				: value

/** The door's name for a tool: an older service puts the server's before it. */
const doorName = (name: string | undefined) => (name ?? "").replace(/^mcp__kira__/u, "")

/**
 * The script of a conversation's events, oldest first, and how many calls it leaves out: those of
 * other tools, and those that name a record from before the conversation, which no script has.
 */
export const scriptOf = (events: ReadonlyArray<Stored>) => {
	const answers = new Map(
		events.flatMap((event) =>
			event.type === "agent.mcp_tool_result" && event.mcp_tool_use_id !== undefined
				? [[event.mcp_tool_use_id, textOf(event.content)] as const]
				: [],
		),
	)
	// the workspace's own letters, so that "UTF-8" in a sentence is no issue: a call names an issue
	// by its key alone, and an act that files one answers with it first
	const letters = new Set(
		events
			.flatMap((event) =>
				event.type === "agent.mcp_tool_use"
					? [...JSON.stringify(event.input ?? null).matchAll(/"([A-Z]{1,5}-\d+)"/gu)].map(
							([, key = ""]) => key,
						)
					: event.type === "agent.mcp_tool_result"
						? (textOf(event.content).match(NAMED)?.slice(0, 1) ?? [])
						: [],
			)
			.flatMap((name) => ISSUE.exec(name)?.[1] ?? []),
	)
	const says: Array<string> = []
	const turns: Array<Turn> = []
	const known = new Map<string, string>()
	let issues = 0
	let calls = 0
	let leftOut = 0
	/** A text with each record named as the script names it: an issue from before counts as one filed. */
	const renamed = (text: string) =>
		text.replaceAll(NAMED, (name) => {
			const before = known.get(name)
			if (before !== undefined || !letters.has(ISSUE.exec(name)?.[1] ?? "")) {
				return before ?? name
			}
			const key = `KIR-${(issues += 1)}`
			known.set(name, key)
			return key
		})
	for (const event of events) {
		if (event.type === "user.message") {
			says.push(scrubbed(renamed(saidIn(event.content).plain)))
			turns.push({ calls: [], text: "" })
			continue
		}
		const turn = turns.at(-1)
		if (turn === undefined) {
			continue
		}
		if (event.type === "agent.message") {
			turn.text = scrubbed(renamed(textOf(event.content)))
			continue
		}
		if (!event.type.endsWith("tool_use")) {
			continue
		}
		const tool = doorName(event.name)
		const answer = answers.get(event.id)
		const input = Option.flatMap(readInput(event.input), (given) =>
			readInput(JSON.parse(renamed(JSON.stringify(given)))),
		)
		if (
			event.type !== "agent.mcp_tool_use" ||
			!Object.hasOwn(DoorTools.tools, tool) ||
			answer === undefined ||
			Option.isNone(input) ||
			[...JSON.stringify(input.value).matchAll(RECORD)].length > 0
		) {
			leftOut += 1
			continue
		}
		calls += 1
		turn.calls.push({
			tool,
			input: Object.fromEntries(
				Object.entries(input.value).map(([key, value]) => [key, clean(value)]),
			),
			went: /^\{"refused":"(\w+)"/u.exec(answer)?.[1] ?? "done",
		})
		// what an act made is named by the door for the first time here
		const [made] = answer.match(NAMED) ?? []
		if (
			tool === "act" &&
			!answer.startsWith('{"refused"') &&
			made !== undefined &&
			!known.has(made)
		) {
			known.set(made, `{{${calls}}}`)
		}
	}
	const script: BotScript = { says, issues, turns }
	return { script, leftOut }
}
