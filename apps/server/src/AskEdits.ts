import { runWritten } from "@kira/board/Approvals"
import { cutSaying } from "@kira/board/CodeFeed"
import type { Editable } from "@kira/wire/BotApi"
import type * as Schema from "effect/Schema"
import { ASK_INPUT_SHOWN } from "./Checkfu.ts"
import type { HostAsk } from "./Checkfu.ts"

// The words of a held call that its person may correct before it is sent: what is offered is read
// from the call the agent service holds, and so is what a correction is put into. A page sends the
// words it changed, never the input.

/** A call with one of these runs something: its words are code, not what someone reads. */
const RUNS = new Set(["command", "cmd", "code", "script", "sql", "shell", "expression"])

/** A field named for a secret, in any of the ways names are written: `apiKey`, `access_token`. */
const SECRET =
	/(?:^|_)(?:pass(?:word|phrase|code)?|secrets?|tokens?|api_?keys?|private_?key|credentials?|auth(?:orization)?|cookies?|otp|pin)(?:_|$)/u
const wordsOf = (name: string): string =>
	name
		.replaceAll(/([a-z0-9])([A-Z])/gu, "$1_$2")
		.replaceAll(/[^A-Za-z0-9]+/gu, "_")
		.toLowerCase()

/** The text a person may change in a held call, and the rest of what it would send; none where they may not. */
export const editableIn = ({ given }: HostAsk): Editable | undefined => {
	if (given === undefined) {
		return undefined
	}
	const all = Object.entries(given)
	if (
		all.some(([name]) => RUNS.has(wordsOf(name)) || SECRET.test(wordsOf(name))) ||
		JSON.stringify(given).includes("[hidden]")
	) {
		return undefined
	}
	// words with a character nobody sees are shown as they are, with it written out: a field would hide it
	const fields = all.flatMap(([name, value]) =>
		typeof value === "string" && runWritten(value) === value ? [{ name, value }] : [],
	)
	const rest = all.filter(([name]) => !fields.some((field) => field.name === name))
	return fields.length === 0
		? undefined
		: {
				fields,
				rest:
					rest.length === 0
						? ""
						: cutSaying(JSON.stringify(Object.fromEntries(rest), null, 2), ASK_INPUT_SHOWN),
			}
}

/** A held call's whole input with its person's words in it; none where a change is to what they may not change. */
export const correctedOf = (
	ask: HostAsk,
	changes: Readonly<Record<string, string>>,
): Schema.JsonObject | undefined => {
	const may = editableIn(ask)
	return may !== undefined &&
		Object.keys(changes).every((name) => may.fields.some((field) => field.name === name))
		? Object.fromEntries([...Object.entries(ask.given ?? {}), ...Object.entries(changes)])
		: undefined
}
