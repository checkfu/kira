import { Schema } from "effect"

// How a refused request reads, on any host: the app's words for each rejection tag, and the tag
// inside whatever wraps a failure.

/** How one rejection reads: a sentence, what to do next, and the control that does it. */
export const RejectionCopy = /* @__PURE__ */ Schema.Struct({
	/** what happened, in the person's words: "Only admins can change spend limits." */
	sentence: Schema.String,
	/** what to do about it: "Ask an admin to raise it." */
	nextStep: Schema.optional(Schema.String),
	/** the label of the control that does the next step: "Reconnect" */
	action: Schema.optional(Schema.String),
	/** when the next step is a page, its URL: the action becomes a link */
	href: Schema.optional(Schema.String),
	/** danger by default; warning for limits and money, info for "someone else got there first" */
	tone: Schema.optional(Schema.Literals(["danger", "warning", "info", "neutral"])),
	/** handled without a word (the screen refreshes): the banner renders nothing */
	quiet: Schema.optional(Schema.Boolean),
})
export type RejectionCopy = typeof RejectionCopy.Type

/** The copy for a rejection's tag, or the fallback. Use it for inline messages that aren't banners. */
export const describeRejection = (
	copy: Readonly<Record<string, RejectionCopy>>,
	rejection: string,
	fallback: RejectionCopy = defaultFallback,
): RejectionCopy => copy[rejection] ?? fallback

const defaultFallback: RejectionCopy = {
	sentence: "That didn't work.",
	nextStep: "Try again. If it keeps happening, reload the page.",
}

const WRAPPERS = new Set(["Rejected", "Denied"])
const tagIn = (value: unknown): string | undefined =>
	typeof value === "object" && value !== null && "_tag" in value && typeof value._tag === "string"
		? value._tag
		: undefined

/**
 * The rejection's tag inside a command's failure, whatever wraps it: a tag itself ("PageNotFound"),
 * a tagged error, DomainEffectUI's `Rejected { rejection }` and `Denied { error }`, or a
 * `{ reason: { _tag } }`. Undefined when there's none (a wrapper without its rejection).
 */
export const rejectionTag = (failure: unknown): string | undefined => {
	if (typeof failure === "string") {
		return failure === "" ? undefined : failure
	}
	if (typeof failure !== "object" || failure === null) {
		return undefined
	}
	const f = failure as {
		readonly rejection?: unknown
		readonly error?: unknown
		readonly reason?: unknown
	}
	const own = tagIn(failure)
	return (
		tagIn(f.rejection) ??
		tagIn(f.error) ??
		tagIn(f.reason) ??
		(own === undefined || WRAPPERS.has(own) ? undefined : own)
	)
}

/**
 * One sentence for a command's failure: the app's words for its rejection tag (a sentence, or a
 * RejectionCopy as ErrorBanner takes), or the fallback.
 */
export const sentenceOf = (
	copy: Readonly<Record<string, string | RejectionCopy>>,
	failure: unknown,
	fallback = "That didn't work. Try again.",
): string => {
	const tag = rejectionTag(failure)
	const found = tag !== undefined && Object.hasOwn(copy, tag) ? copy[tag] : undefined
	return found === undefined ? fallback : typeof found === "string" ? found : found.sentence
}
