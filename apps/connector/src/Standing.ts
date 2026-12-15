import { ASKED_MOST } from "@kira/wire/MachineApi"
import type { SessionState, StandingDetail } from "@kira/wire/MachineApi"
import type { Status, Terminal } from "./Core.ts"
import { isSilentOther } from "./Program.ts"

// How a session's agent stands, in the board's words: what its program says of itself to
// herdr-core, read here and nowhere else.

/** A standing, with what it alone does not say; null when the program says no more. */
export interface Standing {
	readonly state: SessionState
	readonly detail: StandingDetail | null
}

/**
 * A text with what looks like a secret taken out: a value given to a name that says it is one, a
 * sign-in in a header or an address, and the long tokens services hand out. It knows the usual
 * shapes and no others, so what is left is still for the machine's own person alone.
 */
export const withoutSecrets = (text: string): string =>
	text
		.replaceAll(
			/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gu,
			"[hidden]",
		)
		.replaceAll(
			/([\w-]*(?:key|token|secret|passw(?:or)?d|credential)[\w-]*["']?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s"']+)/giu,
			"$1[hidden]",
		)
		.replaceAll(
			/(--[\w-]*(?:key|token|secret|passw(?:or)?d)[\w-]*\s+)(?:"[^"]*"|'[^']*'|[^\s"']+)/giu,
			"$1[hidden]",
		)
		.replaceAll(/\b(bearer|basic)\s+[\w.~+/=-]{8,}/giu, "$1 [hidden]")
		.replaceAll(/(:\/\/)[^\s/@]+@/gu, "$1[hidden]@")
		.replaceAll(/\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|xox[a-z]|AKIA|eyJ)[\w.-]{12,}/gu, "[hidden]")

/** What an agent asks, on one line and no longer than may leave the machine; null for nothing. */
const askedIn = (said: string | null | undefined): string | null => {
	// far more than is kept, and few enough to read through for secrets at once
	const start = (said ?? "").slice(0, ASKED_MOST * 10)
	const line = withoutSecrets(start.replaceAll(/[\s\p{Cc}]+/gu, " ").trim())
	if (line === "") {
		return null
	}
	return line.length <= ASKED_MOST
		? line
		: // never in the middle of a letter that takes two
			`${line.slice(0, ASKED_MOST - 1).replace(/[\uD800-\uDBFF]$/u, "")}\u2026`
}

const waitsFor = (kind: string | null | undefined): StandingDetail["kind"] => {
	switch (kind) {
		case "permission":
		case "question": {
			return kind
		}
		case "auth": {
			return "sign_in"
		}
		default: {
			return "answer"
		}
	}
}

const isBlocked = (each: Status) => each.state === "blocked"

/**
 * How a terminal stands. A terminal that finished, or is gone, has ended. One whose program is
 * blocked waits on its person, and so does one where something under it is (a dialog of its
 * own, say), whatever the program says of itself. One that says it is done, hit an error or
 * says nothing at all rests, with that said beside it.
 */
export const standingOf = (terminal: Terminal | undefined): Standing => {
	if (terminal === undefined || (terminal.state !== undefined && terminal.state !== "live")) {
		return { state: "ended", detail: null }
	}
	const { status } = terminal
	const since = terminal.status_ms ?? null
	if (status !== null && status !== undefined && isBlocked(status)) {
		return {
			state: "waiting",
			detail: { kind: waitsFor(status.kind), since, message: askedIn(status.msg) },
		}
	}
	const under = Object.values(terminal.records ?? {}).find(isBlocked)
	if (under !== undefined) {
		// the core says when the program's own word changed, not when one under it did
		return {
			state: "waiting",
			detail: { kind: waitsFor(under.kind), since: null, message: askedIn(under.msg) },
		}
	}
	switch (status?.state) {
		case "working": {
			return { state: "working", detail: null }
		}
		case "done":
		case "error": {
			return { state: "idle", detail: { kind: status.state, since, message: null } }
		}
		default: {
			return {
				state: "idle",
				// a core that does not say whether the program reports is not read as one that does not
				detail:
					terminal.reported === false || isSilentOther(terminal)
						? { kind: "unknown", since: null, message: null }
						: null,
			}
		}
	}
}
