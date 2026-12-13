import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { CodeSessionListed, MachineHarness } from "@kira/board/CodeSessions"

// Code's side of the screen: what a session and what runs it are called, and how old things are.

/** Every agent a session ran on: the host's, or a tool from when sessions ran on a person's machine. */
type SessionHarness = "pi" | MachineHarness

const HARNESS_LABELS: Record<SessionHarness, string> = {
	pi: "Pi",
	"claude-code": "Claude Code",
	codex: "Codex",
}

/** A coding tool's name as people know it. */
export const harnessLabel = (harness: SessionHarness) => HARNESS_LABELS[harness]

/** A session that was started: where to go to see it. */
export const CodeStarted = Schema.Struct({ id: Schema.String })

/** A title from the first line of the prompt, as the session is first called. */
export const titleOf = (prompt: string) => {
	const line = prompt.trim().split("\n")[0]?.trim() ?? ""
	return line.length > 80 ? `${line.slice(0, 77).trimEnd()}…` : line || "New session"
}

/** "now", "5m", "3h", "2d" */
export const ageOf = (at: number, now: number | null) => {
	// before the shared clock's first reading there is no age to say
	if (now === null) {
		return ""
	}
	const minutes = Math.max(0, Math.round((now - at) / 60_000))
	if (minutes < 1) {
		return "now"
	}
	if (minutes < 60) {
		return `${minutes}m`
	}
	const hours = Math.round(minutes / 60)
	if (hours < 24) {
		return `${hours}h`
	}
	return `${Math.round(hours / 24)}d`
}

type SessionsResult = AsyncResult.AsyncResult<ReadonlyArray<CodeSessionListed>, unknown>

/** The signed-in person's sessions, the last changed first. */
export const codeSessionsOf = (result: SessionsResult): ReadonlyArray<CodeSessionListed> =>
	Option.match(AsyncResult.value(result), {
		onNone: () => [],
		onSome: (sessions) => sessions.toSorted((a, b) => b.updatedAt - a.updatedAt),
	})

const PROVIDER_NAMES = new Map([
	["openrouter", "OpenRouter"],
	["cloudflare-ai-gateway", "AI Gateway"],
	["cloudflare-workers-ai", "Workers AI"],
	["vercel", "Vercel"],
])

/**
 * A model's name to show: "claude-sonnet-5-5" reads "Claude Sonnet 5.5", "gpt-6.2-sol" reads
 * "GPT-6.2 Sol", and a routed one names its route: "Claude Sonnet 5.5 · OpenRouter".
 */
export const modelLabel = (id: string) => {
	const parts = id.split("/")
	const name = parts.at(-1) ?? id
	const words = name
		.replaceAll(/(\d)-(\d)/gu, "$1.$2")
		.split("-")
		.map((word) => (word === "gpt" ? "GPT" : word.charAt(0).toUpperCase() + word.slice(1)))
	const shown =
		words[0] === "GPT" && words[1] !== undefined ? [`GPT-${words[1]}`, ...words.slice(2)] : words
	const route = parts.length > 1 ? parts[0] : undefined
	return route === undefined
		? shown.join(" ")
		: `${shown.join(" ")} · ${PROVIDER_NAMES.get(route) ?? route}`
}
