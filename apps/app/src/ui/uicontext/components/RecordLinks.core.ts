import { Component, UiSchema } from "effect/ui"
import { Schema } from "effect"
import { Outcome, outcomeFor } from "./domain/Outcome.ts"
import { Can } from "./domain/Permission.ts"
import { localeSource } from "./locale/key.ts"
import { themeSource } from "./theme/key.ts"

// Links on a record: the pull request, design, doc or dashboard an issue, ticket or deal points at.
// Each shows its title and the site it's on, and opens in a new tab. The reader attaches one (an
// address, and a title if they like) or removes one; the app stores it and answers each request
// through `outcome`. While a request travels the new link shows faded, a removed one goes, and a
// refusal puts things back with the reason. It runs on any host: the browser draws it as a list
// with a small form (./RecordLinks.ts), native as rows with a sheet (./native/RecordLinks.ts).

export const RecordLink = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	url: Schema.String,
	/** what to call it; the address stands in when left out */
	title: Schema.optional(Schema.String),
})
export type RecordLink = typeof RecordLink.Type

export const RecordLinksProps = /* @__PURE__ */ Schema.Struct({
	/** the record the links are on, which keys the request ids */
	id: Schema.String,
	links: Schema.Array(RecordLink),
	/** attach a link, remove one */
	can: Can(["attach", "detach"]),
	/** the app's answer to the last request, by its `request` */
	outcome: Schema.optional(Schema.NullOr(Outcome)),
	/** nothing to show yet is one small control, without the words that say so */
	quiet: Schema.optional(Schema.Boolean),
})
export type RecordLinksProps = typeof RecordLinksProps.Type

const Sent = /* @__PURE__ */ Schema.Union([
	Schema.TaggedStruct("Attach", {
		request: Schema.String,
		url: Schema.String,
		title: Schema.String,
	}),
	Schema.TaggedStruct("Detach", { request: Schema.String, link: Schema.String }),
])

export const RecordLinksModel = /* @__PURE__ */ Schema.Struct({
	/** the form is open */
	adding: Schema.Boolean,
	url: Schema.String,
	title: Schema.String,
	/** the address can't be used, once the reader tried to attach it */
	invalid: Schema.Boolean,
	/** requests sent so far, for fresh request ids */
	seq: Schema.Finite,
	/** the last request, held while it travels and put back if refused */
	sent: Schema.NullOr(Sent),
})
export type RecordLinksModel = typeof RecordLinksModel.Type

export const RecordLinksMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	ClickedAdd: {},
	ChangedUrl: { url: Schema.String },
	ChangedTitle: { title: Schema.String },
	SubmittedLink: {},
	ClickedCancel: {},
	ClickedRemove: { link: Schema.String },
	/** a refused link goes back into the form */
	ClickedEditAgain: {},
	/** native: the reader tapped a link (in the browser it's an anchor, which opens itself) */
	PressedLink: { url: Schema.String },
})
export type RecordLinksMessage = typeof RecordLinksMessage.Type

export const RecordLinksEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** attach a link: `url` is a full http(s) address, `title` may be empty */
	RequestedAttach: { request: Schema.String, url: Schema.String, title: Schema.String },
	RequestedDetach: { request: Schema.String, link: Schema.String },
	/** native: open this address, with the phone's browser */
	RequestedOpen: { url: Schema.String },
})
export type RecordLinksEvents = typeof RecordLinksEvents.Type

/** A full http(s) address from what the reader typed ("code.example/x" gets https://), or null. */
export const normalizeUrl = (text: string): string | null => {
	const trimmed = text.trim()
	if (trimmed === "" || /\s/u.test(trimmed)) {
		return null
	}
	const withScheme = /^[a-z][a-z0-9+.-]*:/iu.test(trimmed) ? trimmed : `https://${trimmed}`
	try {
		const url = new URL(withScheme)
		return (url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".")
			? url.href
			: null
	} catch {
		return null
	}
}

/** The site a link is on, without "www.": "code.example". */
export const siteOf = (url: string) => {
	try {
		return new URL(url).hostname.replace(/^www\./u, "")
	} catch {
		return url
	}
}

/** What a link is called: its title, or its address without the scheme. */
export const titleOf = (link: Pick<RecordLink, "url" | "title">) =>
	link.title !== undefined && link.title.trim() !== ""
		? link.title
		: link.url.replace(/^https?:\/\/(www\.)?/u, "").replace(/\/$/u, "")

const answerTo = (props: RecordLinksProps, model: RecordLinksModel) =>
	model.sent === null
		? undefined
		: outcomeFor(
				props.outcome === undefined || props.outcome === null ? [] : [props.outcome],
				model.sent.request,
			)

/** The request in flight, if the app hasn't answered it yet. */
export const inFlight = (props: RecordLinksProps, model: RecordLinksModel) => {
	const outcome = answerTo(props, model)
	return model.sent !== null && (outcome === undefined || outcome._tag === "Pending")
		? model.sent
		: null
}

/** Why the last request was refused, if it was. */
export const refusal = (props: RecordLinksProps, model: RecordLinksModel) => {
	const outcome = answerTo(props, model)
	return outcome?._tag === "Refused" ? outcome.reason : null
}

/**
 * The links as the reader sees them: a link being attached shows (marked pending) until the app's
 * list has it, and one being removed is gone at once. A refusal undoes both.
 */
export const shownLinks = (
	props: RecordLinksProps,
	model: RecordLinksModel,
): ReadonlyArray<RecordLink & { readonly pending?: boolean }> => {
	const sent = model.sent
	if (sent === null || refusal(props, model) !== null) {
		return props.links
	}
	if (sent._tag === "Detach") {
		return props.links.filter((l) => l.id !== sent.link)
	}
	const stored = props.links.some((l) => l.url === sent.url)
	return stored || inFlight(props, model) === null
		? props.links
		: [
				...props.links,
				{
					id: sent.request,
					url: sent.url,
					...(sent.title === "" ? {} : { title: sent.title }),
					pending: true,
				},
			]
}

const RecordLinksDefinition = /* @__PURE__ */ Component.define({
	name: "RecordLinks",
	props: RecordLinksProps,
	model: RecordLinksModel,
	message: RecordLinksMessage,
	events: RecordLinksEvents,
	reads: { locale: localeSource, theme: themeSource },
})

/**
 * Record links with no view: hosts finish them with `Html.component(RecordLinksLogic)` or
 * `Native.component(RecordLinksLogic)`.
 */
export const RecordLinksLogic = RecordLinksDefinition.logic({
	init: () => ({ adding: false, url: "", title: "", invalid: false, seq: 0, sent: null }),
	update: ($, message) => {
		const { props, model } = $
		const busy = inFlight(props, model) !== null
		return RecordLinksMessage.match(message, {
			ClickedAdd: () =>
				props.can.includes("attach") ? $.evolve({ adding: true, invalid: false }) : $.model,
			ChangedUrl: ({ url }) => $.evolve({ url, invalid: false }),
			ChangedTitle: ({ title }) => $.evolve({ title }),
			SubmittedLink: () => {
				if (!props.can.includes("attach") || busy) {
					return $.model
				}
				const url = normalizeUrl(model.url)
				if (url === null) {
					return $.evolve({ invalid: true })
				}
				const request = `${props.id}:attach:${model.seq + 1}`
				const title = model.title.trim()
				// the form closes at once; a refusal offers what was typed back
				return $.evolve({
					adding: false,
					url: "",
					title: "",
					invalid: false,
					seq: model.seq + 1,
					sent: { _tag: "Attach", request, url, title },
				}).emit(RecordLinksEvents.RequestedAttach({ request, url, title }))
			},
			ClickedCancel: () => $.evolve({ adding: false, url: "", title: "", invalid: false }),
			ClickedRemove: ({ link }) => {
				if (!props.can.includes("detach") || busy || !props.links.some((l) => l.id === link)) {
					return $.model
				}
				const request = `${props.id}:detach:${model.seq + 1}`
				return $.evolve({ seq: model.seq + 1, sent: { _tag: "Detach", request, link } }).emit(
					RecordLinksEvents.RequestedDetach({ request, link }),
				)
			},
			ClickedEditAgain: () =>
				model.sent?._tag === "Attach" && refusal(props, model) !== null
					? $.evolve({ adding: true, url: model.sent.url, title: model.sent.title, sent: null })
					: $.model,
			PressedLink: ({ url }) => $.emit(RecordLinksEvents.RequestedOpen({ url })),
		})
	},
})
