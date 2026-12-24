import { archivedWords } from "./ArchivedBanner.ts"
import { Building } from "./AutomationForm.ts"
import { money } from "./AutomationPageWords.ts"
import { madeFrom, ringOf, standing, standingWords } from "./AutomationWords.ts"
import type { Glyph } from "./ui/uicontext/components/domain/Glyph.ts"
import { actWords } from "@kira/board/ActCatalog"
import { HOOK_OVERLAP } from "@kira/board/Automations"
import type { Automation, RunFrom } from "@kira/board/Automations"
import { isList, isRecord } from "@kira/board/JsonValues"
import { Schema } from "effect"

/**
 * An open draft as the tab keeps it while it holds changes: where it started and what it holds. A
 * reload brings it back, until it is saved, discarded or left on purpose. A kept draft written as
 * text, from a build that had that, no longer decodes: it is read as none, and dropped.
 */
const KeptOpenDraft = Schema.Struct({
	from: Schema.Int,
	draft: Building,
})

export const keptOpenDraftText = Schema.encodeSync(Schema.fromJsonString(KeptOpenDraft))

export const keptOpenDraftFrom = Schema.decodeUnknownOption(Schema.fromJsonString(KeptOpenDraft))

/** Where the person's open draft of an automation is kept in the tab. */
export const keptPlace = (id: string) => `automation-draft:${id}`

/** What a definition the builder can't hold says of itself, where it was written. */
export const UNBUILDABLE_SAYS =
	"This automation was written outside the builder, so it can only be changed through the kira MCP."

/** How long the address before keeps working once a new one is made, as the board keeps it. */
const OVERLAP_MINUTES = HOOK_OVERLAP / 60_000

/**
 * What making a new webhook address does to the one before, asked before it is made: the board
 * keeps only a digest, so an address shown here is never shown again.
 */
export const newAddressMeans = (shown: boolean) =>
	shown
		? `The address shown now won't be shown again. It keeps working for ${OVERLAP_MINUTES} minutes after the new one is made, then stops.`
		: `If it has an address already, that one keeps working for ${OVERLAP_MINUTES} minutes after the new one is made, then stops. Whatever sends to it needs the new one.`

/** What an automation that is off says of trying it: a step at a time, without turning it on. */
export const TEST_WITHOUT_TURNING_ON = "Test to here on a step tries it without turning it on."

/** What Run now on one that is off does after its run, asked before it is turned on. */
export const STAYS_ON = "It stays on after this run, until it is turned off here."

/** What archiving an automation does, asked before it is done. */
export const ARCHIVE_MEANS =
	"It is turned off and moves from the automations list to Archived, so nothing starts it again. Its versions and runs are kept, and it can be restored."

/** What an archived one's page says above its title, beside Restore. */
export const ARCHIVED_SAYS = archivedWords("automation")

/** What a test of a draft up to one step is, on the button that starts one. */
export const TEST_TO_HERE =
	"Runs this version from its start and stops after this step. It sends nothing outside kira."

/** What a test that reaches a bot step costs, said before it runs. */
export const testSpends = (step: string, budget: number) =>
	`This runs the version from its start and stops after ${step}. Its bot steps act in kira as its bot and spend model time on this workspace's key, up to this automation's ${money(budget)} a run. It sends nothing outside kira.`

/** What a try is, beside the button that starts one. */
export const TRY_SENDS = "A try sends nothing outside kira."

export const TRY_THINKS =
	"A try sends nothing outside kira. Its bot steps still act in kira as its bot, and spend model time."

/** Where an automation stands, as the mark before its state. */
export const standingRing = (automation: Automation): Glyph =>
	ringOf(standing(automation)._tag, standingWords(automation))

/** What the rows or the cells an action writes hold, in a line. */
const cellsSaid = (value: Schema.Json): string =>
	(isList(value) ? value : [value])
		.flatMap((row) => (isRecord(row) ? Object.values(row) : []))
		.map((cell) => (typeof cell === "string" ? cell : JSON.stringify(cell)))
		.join(", ")

/**
 * What an action would have done, in a line: what it does, then each field its words leave out.
 * SEEN: a try said {"command":"MessagePost","input":{"channel":"general","body":"Hello"}}
 */
const wouldAct = (command: string, input: Schema.Json): string => {
	const said = actWords(command, input)
	const rest = isRecord(input)
		? Object.entries(input).flatMap(([field, value]) => {
				// a row's cells by what they hold: a table and its columns are ids here
				const cells = field === "rows" || field === "set" ? cellsSaid(value) : undefined
				if (field === "table" || cells === "") {
					return []
				}
				if (cells !== undefined) {
					return [cells]
				}
				const text = typeof value === "string" ? value : JSON.stringify(value)
				return said.includes(text) ? [] : [`${field} ${text}`]
			})
		: []
	return rest.length === 0 ? said : `${said} (${rest.join(", ")})`
}

/** What a try's step would have done, in a line: "POST https://hooks.example.com/x". */
export const wouldWords = (would: Schema.Json): string => {
	if (isRecord(would) && would["exampleSkipped"] === true) {
		return "Example skipped · step not reached"
	}
	if (typeof would === "string") {
		return `would run ${would}`
	}
	if (isRecord(would) && typeof would["command"] === "string") {
		return (
			wouldAct(would["command"], would["input"] ?? null) +
			(would["exampleUsed"] === true ? " · Example result used" : "")
		)
	}
	if (
		typeof would === "object" &&
		would !== null &&
		"url" in would &&
		typeof would["url"] === "string"
	) {
		const method =
			"method" in would && typeof would["method"] === "string" ? would["method"] : "GET"
		return `${method} ${would["url"]}`
	}
	return JSON.stringify(would)
}

/** A run made from another says which: "Retry of #3 · ", "#3 again · ". */
export const madeFromWords = (from: RunFrom | null) => {
	const made = madeFrom(from)
	return made === null ? "" : `${made.words} · `
}
