import { archivedWords } from "./ArchivedBanner.ts"
import { Building, Writing } from "./AutomationForm.ts"
import { money } from "./AutomationPageWords.ts"
import { madeFrom, ringOf, standing, standingWords } from "./AutomationWords.ts"
import type { Glyph } from "./ui/uicontext/components/domain/Glyph.ts"
import { actWords } from "@kira/board/ActCatalog"
import { HOOK_OVERLAP } from "@kira/board/Automations"
import type { Automation } from "@kira/board/Automations"
import { chatLifeOf } from "@kira/board/HostedBots"
import type { BotChat } from "@kira/board/HostedBots"
import { isRecord } from "@kira/board/JsonValues"
import { Schema } from "effect"

/**
 * An open draft as the tab keeps it while it holds changes: where it started and what it holds. A
 * reload brings it back, until it is saved, discarded or left on purpose.
 */
const KeptOpenDraft = Schema.Struct({
	from: Schema.Int,
	draft: Schema.Union([Building, Writing]),
})

export const keptOpenDraftText = Schema.encodeSync(Schema.fromJsonString(KeptOpenDraft))

export const keptOpenDraftFrom = Schema.decodeUnknownOption(Schema.fromJsonString(KeptOpenDraft))

/** Where the person's open draft of an automation is kept in the tab. */
export const keptPlace = (id: string) => `automation-draft:${id}`

/**
 * A bot asked to draft it, as the chat the address names stands: at work on it, stopped to wait
 * for its person, or never started, and why. None with no such chat of the reader's, or once it
 * rests: its draft shows as a version, or the chat says why there is none.
 */
export type Drafting =
	| { readonly _tag: "None" }
	| { readonly _tag: "Drafting"; readonly bot: string; readonly chat: string }
	| { readonly _tag: "Waiting"; readonly bot: string; readonly chat: string }
	| {
			readonly _tag: "DidNotStart"
			readonly bot: string
			readonly chat: string
			readonly why: string
	  }

export const NOT_DRAFTING: Drafting = { _tag: "None" }

/** How the chat drafting it stands, as its page says it. */
export const draftingOf = (chat: BotChat | undefined): Drafting => {
	if (chat === undefined) {
		return NOT_DRAFTING
	}
	const life = chatLifeOf(chat)
	switch (life._tag) {
		case "Starting":
		case "Working": {
			return { _tag: "Drafting", bot: chat.bot, chat: chat.id }
		}
		case "Waiting": {
			return { _tag: "Waiting", bot: chat.bot, chat: chat.id }
		}
		case "NotStarted": {
			return { _tag: "DidNotStart", bot: chat.bot, chat: chat.id, why: life.why }
		}
		case "Resting": {
			return NOT_DRAFTING
		}
	}
}

type AskedToDraft = Exclude<Drafting, { readonly _tag: "None" }>

/** What the page says of a bot asked to draft it, by the bot's name. */
export const draftingTitle = (drafting: AskedToDraft, bot: string): string => {
	switch (drafting._tag) {
		case "Drafting": {
			return `${bot} is drafting it…`
		}
		case "Waiting": {
			return `${bot} is waiting for you`
		}
		case "DidNotStart": {
			return `${bot}'s chat didn't start`
		}
	}
}

export const draftingHint = (drafting: AskedToDraft): string => {
	switch (drafting._tag) {
		case "Drafting": {
			return "The draft shows here as a new version when it's saved. Nothing runs until a person turns a version on."
		}
		case "Waiting": {
			return "It needs you in the chat before it saves a draft. Nothing runs until a person turns a version on."
		}
		case "DidNotStart": {
			return drafting.why
		}
	}
}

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
	"Runs this version from its start and stops after this step. It sends nothing outside Kira."

/** What a test that reaches a bot step costs, said before it runs. */
export const testSpends = (step: string, budget: number) =>
	`This runs the version from its start and stops after ${step}. Its bot steps act in Kira as its bot and spend model time on this workspace's key, up to this automation's ${money(budget)} a run. It sends nothing outside Kira.`

/** What a try is, beside the button that starts one. */
export const TRY_SENDS = "A try sends nothing outside Kira."

export const TRY_THINKS =
	"A try sends nothing outside Kira. Its bot steps still act in Kira as its bot, and spend model time."

/** Where an automation stands, as the mark before its state. */
export const standingRing = (automation: Automation): Glyph =>
	ringOf(standing(automation)._tag, standingWords(automation))

/**
 * What an action would have done, in a line: what it does, then each field its words leave out.
 * SEEN: a try said {"command":"MessagePost","input":{"channel":"general","body":"Hello"}}
 */
const wouldAct = (command: string, input: Schema.Json): string => {
	const said = actWords(command, input)
	const rest = isRecord(input)
		? Object.entries(input).flatMap(([field, value]) => {
				const text = typeof value === "string" ? value : JSON.stringify(value)
				return said.includes(text) ? [] : [`${field} ${text}`]
			})
		: []
	return rest.length === 0 ? said : `${said} (${rest.join(", ")})`
}

/** What a try's step would have done, in a line: "POST https://hooks.example.com/x". */
export const wouldWords = (would: Schema.Json): string => {
	if (typeof would === "string") {
		return `would run ${would}`
	}
	if (isRecord(would) && typeof would["command"] === "string") {
		return wouldAct(would["command"], would["input"] ?? null)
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
export const madeFromWords = (triggerKey: string) => {
	const from = madeFrom(triggerKey)
	return from === null ? "" : `${from.words} · `
}
