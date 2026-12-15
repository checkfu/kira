import { Schema } from "effect"

// Outcome: the app's answer to a request a component emitted. Components never write: they emit a
// `Requested…` event carrying a request id, show the change at once, and settle when the app passes
// back an Outcome with the same id: still pending, accepted, or refused with a reason to show.
//
// The request id is whatever the event carried. Components that track many requests at once take
// `outcomes`, one per request; components with one request in flight take `outcome`. Where a
// component allows one request per action at a time (Save, Take over) and its events carry no id,
// the action's id is the request id: `{ _tag: "Pending", request: "save" }`.

export const Outcome = /* @__PURE__ */ Schema.Union([
	/** the app has the request and is working on it */
	Schema.TaggedStruct("Pending", { request: Schema.String }),
	/** done: the change comes back through props */
	Schema.TaggedStruct("Accepted", { request: Schema.String }),
	/** not done; `reason` is the sentence to show ("This status isn't in the team's workflow") */
	Schema.TaggedStruct("Refused", { request: Schema.String, reason: Schema.String }),
])
export type Outcome = typeof Outcome.Type

export const pending = (request: string): Outcome => ({ _tag: "Pending", request })
export const accepted = (request: string): Outcome => ({ _tag: "Accepted", request })
export const refused = (request: string, reason: string): Outcome => ({
	_tag: "Refused",
	request,
	reason,
})

/** The answer to `request` among `outcomes`, if the app has given one. */
export const outcomeFor = (outcomes: ReadonlyArray<Outcome> | undefined, request: string) =>
	outcomes?.find((o) => o.request === request)

/** The app has answered: accepted or refused. */
export const isSettledOutcome = (outcome: Outcome | null | undefined) =>
	outcome?._tag === "Accepted" || outcome?._tag === "Refused"

/** Why an outcome was refused, or null. */
export const refusalOf = (outcome: Outcome | null | undefined): string | null =>
	outcome?._tag === "Refused" ? outcome.reason : null

/** The request an outcome says is still in flight, or null. */
export const pendingOf = (outcome: Outcome | null | undefined): string | null =>
	outcome?._tag === "Pending" ? outcome.request : null
