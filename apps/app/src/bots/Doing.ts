import type { BotChat, HostedBot } from "@kira/board/HostedBots"
import { chatLifeOf } from "@kira/board/HostedBots"
import { ageOf } from "../Code.ts"
import type { Turn } from "../CodeRun.ts"
import type { PersonaState } from "../ui/uicontext/components/Persona.ts"
import { spoken } from "./CallWords.ts"

// What a bot is doing, as its face shows it and its hover says it, wherever the bot is drawn: one
// state at a time, read off the bot and its chats here and nowhere else.

/**
 * - `Resting`: nothing needs saying.
 * - `Working`: at work since `since`, when known; `step`, what it is doing now, where its feed is
 *   open and says so.
 * - `NeedsYou`: a chat of its waits on its person.
 * - `Paused`: its person paused it. `Failed`: it could not be made.
 */
export type BotDoing =
	| { readonly _tag: "Resting" }
	| { readonly _tag: "Working"; readonly step: string | null; readonly since: number | null }
	| { readonly _tag: "NeedsYou" }
	| { readonly _tag: "Paused" }
	| { readonly _tag: "Failed" }

/** How many of its chats, newest first, speak for a bot: an old one at work far down its page does not. */
export const CHATS_SPEAKING = 8

/** The chats that speak for a bot: its newest, and every one that waits for its person, whatever its age. */
export const speakingOf = <Chat extends Pick<BotChat, "run" | "failure" | "standing" | "needs">>(
	chats: ReadonlyArray<Chat>,
): ReadonlyArray<Chat> =>
	chats.filter((chat, at) => at < CHATS_SPEAKING || chatLifeOf(chat)._tag === "Waiting")

/** What a bot is doing, by the bot and its chats with the reader, newest first. */
export const botDoing = (
	bot: Pick<HostedBot, "state" | "paused">,
	chats: ReadonlyArray<Pick<BotChat, "run" | "failure" | "standing" | "needs" | "updatedAt">>,
): BotDoing => {
	if (bot.state === "failed") {
		return { _tag: "Failed" }
	}
	const lives = speakingOf(chats).map((chat) => ({
		life: chatLifeOf(chat)._tag,
		at: chat.updatedAt,
	}))
	if (lives.some(({ life }) => life === "Waiting")) {
		return { _tag: "NeedsYou" }
	}
	const working = lives.find(({ life }) => life === "Working" || life === "Starting")
	if (working !== undefined) {
		return { _tag: "Working", step: null, since: working.at }
	}
	return bot.paused ? { _tag: "Paused" } : { _tag: "Resting" }
}

/** The call a turn is on, in the chat's own words for it: "Reading KIR-12"; null between calls. */
export const stepOf = (
	turn: Pick<Turn, "state" | "items"> | undefined,
	tools: ReadonlyMap<string, string | null>,
): string | null => {
	const last = turn?.state === "running" ? turn.items.at(-1) : undefined
	const call = last?._tag === "Tools" ? last.calls.at(-1) : undefined
	if (call === undefined || (call.status !== "running" && call.status !== "queued")) {
		return null
	}
	const { label, target } = spoken(call, tools.get(call.id) ?? null)
	return label === undefined ? null : `${label} ${target}`.trim()
}

/** The face's motion or mark for what its bot is doing. */
export const faceState = (doing: BotDoing): PersonaState => {
	switch (doing._tag) {
		case "Resting":
			return "idle"
		case "Working":
			return "working"
		case "NeedsYou":
			return "waiting"
		case "Paused":
			return "paused"
		case "Failed":
			return "blocked"
	}
}

/** What its hover says, and its row: "Reading KIR-12 for 3m". Null at rest, when there is nothing to say. */
export const doingWords = (doing: BotDoing, now: number | null): string | null => {
	switch (doing._tag) {
		case "Resting":
			return null
		case "Working": {
			const said = doing.step ?? "Working"
			const age = doing.since === null ? "" : ageOf(doing.since, now)
			// under a minute says nothing: "for now" reads as if it were about to stop
			return age === "" || age === "now" ? said : `${said} for ${age}`
		}
		case "NeedsYou":
			return "Needs you"
		case "Paused":
			return "Paused"
		case "Failed":
			return "Needs a look"
	}
}
