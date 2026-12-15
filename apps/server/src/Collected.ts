import type { Seen } from "@kira/board/Errors"
import { SEEN_AT_ONCE } from "@kira/board/Errors"
import type { VersionSeen } from "@kira/board/Deploys"
import { SEEN_EVERY, VERSIONS_AT_ONCE } from "@kira/board/Deploys"
import { Schema } from "effect"

// What the collector keeps of a Worker's traces: only calls that threw or did not end well, each
// as an error the board groups. A trace is read through a schema of only the parts used, so a
// trace of a newer or older shape is read as far as it goes, never trusted further.

const Exception = Schema.Struct({
	name: Schema.optional(Schema.String),
	message: Schema.optional(Schema.String),
	stack: Schema.optional(Schema.String),
	timestamp: Schema.optional(Schema.Finite),
})
const Log = Schema.Struct({
	level: Schema.optional(Schema.String),
	message: Schema.optional(Schema.Unknown),
})
const Trace = Schema.Struct({
	scriptName: Schema.optional(Schema.NullOr(Schema.String)),
	scriptVersion: Schema.optional(
		Schema.NullOr(
			Schema.Struct({
				id: Schema.optional(Schema.String),
				tag: Schema.optional(Schema.String),
				message: Schema.optional(Schema.String),
			}),
		),
	),
	outcome: Schema.optional(Schema.String),
	eventTimestamp: Schema.optional(Schema.NullOr(Schema.Finite)),
	exceptions: Schema.optional(Schema.Array(Exception)),
	logs: Schema.optional(Schema.Array(Log)),
	event: Schema.optional(
		Schema.NullOr(
			Schema.Struct({
				request: Schema.optional(
					Schema.Struct({
						method: Schema.optional(Schema.String),
						url: Schema.optional(Schema.String),
					}),
				),
				rpcMethod: Schema.optional(Schema.String),
			}),
		),
	),
})
const readTrace = Schema.decodeUnknownOption(Trace)

/** How calls end well; anything else is kept. */
const WELL = new Set(["ok", "canceled"])
/** The platform's outcome for a call whose client went away while its response was streaming. */
const CLIENT_LEFT = "responseStreamDisconnected"

/**
 * How a call ended, as the collector tells them apart, and the one place it does:
 * - `Ended`: well, nothing thrown.
 * - `ClientLeft`: its client went away while the response streamed (a tab closed or reloaded on
 *   the live stream), nothing thrown. The client's doing, not a failure: no error.
 * - `Failed`: it threw, or ended any other way; `outcome` is the platform's word for it.
 */
export type Ending =
	| { readonly _tag: "Ended" }
	| { readonly _tag: "ClientLeft" }
	| { readonly _tag: "Failed"; readonly outcome: string }

export const endingOf = (outcome: string, thrown: number): Ending =>
	thrown > 0
		? { _tag: "Failed", outcome }
		: WELL.has(outcome)
			? { _tag: "Ended" }
			: outcome === CLIENT_LEFT
				? { _tag: "ClientLeft" }
				: { _tag: "Failed", outcome }
/** How much of a log line, and of all its lines, a sample's text keeps before it is scrubbed. */
const LOG_LINE = 500
const LOG_LINES = 10

const cut = (text: string, most: number) => (text.length <= most ? text : text.slice(0, most))
const words = (value: unknown) =>
	typeof value === "string" ? value : (JSON.stringify(value) ?? "")

/** The versions that served the calls in a batch of traces: each Worker's version once. */
export const versionsOf = (traces: unknown, now: number): ReadonlyArray<VersionSeen> => {
	const found = new Map<string, VersionSeen>()
	for (const raw of Array.isArray(traces) ? traces : []) {
		const read = readTrace(raw)
		const worker = read._tag === "Some" ? read.value.scriptName : undefined
		const version = read._tag === "Some" ? read.value.scriptVersion : undefined
		if (read._tag === "None" || !worker || !version?.id) {
			continue
		}
		const key = `${worker}\n${version.id}`
		if (!found.has(key)) {
			found.set(key, {
				worker: cut(worker, 200),
				version: cut(version.id, 200),
				// whoever ran the deploy wrote these: kept short, shown as plain text
				tag: cut(version.tag ?? "", 300),
				message: cut(version.message ?? "", 300),
				at: Math.round(read.value.eventTimestamp ?? now),
			})
		}
	}
	return [...found.values()].slice(0, VERSIONS_AT_ONCE)
}

/**
 * What of the versions in a batch is worth handing over: one this isolate hasn't sent yet, or
 * sent ten minutes ago or more. Every call's trace must not become a write.
 */
export const makeVersionSieve = () => {
	const sent = new Map<string, number>()
	return (versions: ReadonlyArray<VersionSeen>, now: number): ReadonlyArray<VersionSeen> =>
		versions.filter((each) => {
			const key = `${each.worker}\n${each.version}`
			const last = sent.get(key)
			if (last !== undefined && now - last < SEEN_EVERY) {
				return false
			}
			sent.set(key, now)
			return true
		})
}

/** What the collector itself calls on the server, by name. */
const HAND_OVER = /(?:^|\/)(?:errorsSeen|deploysSeen)$/u

/**
 * Whether a trace is of the collector handing something over. One that failed is never an error to
 * hand over: that would fail too, and make the next, for as long as the server is unwell. The
 * collector says it in its own log instead.
 */
const isHandOver = (event: (typeof Trace.Type)["event"]) =>
	HAND_OVER.test(event?.rpcMethod ?? "") ||
	HAND_OVER.test((event?.request?.url ?? "").split("?")[0] ?? "")

/** The errors in a batch of traces, at most as many as the board takes at once. */
export const seenOf = (traces: unknown, now: number): ReadonlyArray<Seen> =>
	(Array.isArray(traces) ? traces : [])
		.flatMap((raw: unknown): ReadonlyArray<Seen> => {
			const read = readTrace(raw)
			if (read._tag === "None") {
				return []
			}
			const trace = read.value
			const exceptions = trace.exceptions ?? []
			const ending = endingOf(trace.outcome ?? "unknown", exceptions.length)
			if (ending._tag !== "Failed" || isHandOver(trace.event)) {
				return []
			}
			const outcome = ending.outcome
			const request = trace.event?.request
			const logs = (trace.logs ?? [])
				.filter((log) => log.level === "error" || log.level === "warn")
				.slice(0, LOG_LINES)
				.map((log) => cut(words(log.message), LOG_LINE))
			const text = [
				request === undefined ? "" : `${request.method ?? ""} ${request.url ?? ""}`.trim(),
				...logs,
			]
				.filter((line) => line !== "")
				.join("\n")
			const base = {
				source: cut(trace.scriptName ?? "unknown", 200) || "unknown",
				release: cut(trace.scriptVersion?.id ?? "", 200),
				text: cut(text, 50_000),
			}
			const at = Math.round(trace.eventTimestamp ?? now)
			return exceptions.length === 0
				? // it ended badly with nothing thrown: the outcome is its kind
					[{ ...base, name: cut(outcome, 500), message: outcome, stack: "", at }]
				: exceptions.map((exception) => ({
						...base,
						name: cut(exception.name ?? "Error", 500),
						message: cut(exception.message ?? "", 20_000),
						stack: cut(exception.stack ?? "", 50_000),
						at: Math.round(exception.timestamp ?? at),
					}))
		})
		.slice(0, SEEN_AT_ONCE)
