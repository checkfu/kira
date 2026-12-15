import type { Attachment } from "@kira/board/Attachments"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { AttachLink, AttachmentsOf, DetachLink, failureText } from "./Kira.ts"
import { font } from "./ui/uicontext/components/tokens.stylex.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { quiet } from "./QuietRow.ts"
import { RecordLinks } from "./ui/uicontext/components/RecordLinks.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

const AttachmentsMessage = UiSchema.TaggedEnum({
	Attach: { request: Schema.String, url: Schema.String, title: Schema.String },
	Detach: { request: Schema.String, id: Schema.String },
	Settled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	section: { display: "flex", flexDirection: "column", gap: 6 },
	head: { margin: 0, fontSize: font.base, fontWeight: 500 },
})

/** What an address is called when no title is given: its last path part, or its host. */
export const titleOfAddress = (address: string) => {
	const url = new URL(address)
	const last = url.pathname.split("/").findLast((part) => part !== "")
	return last === undefined ? url.hostname : decodeURIComponent(last)
}

/**
 * Another app's things on an issue or a project: each opens its address in a
 * new tab, with its app's host beside it. "Add link" attaches one; Remove
 * detaches it, which history can put back.
 */
export const AttachmentsOn = Html.component({
	name: "AttachmentsOn",
	props: Schema.Struct({
		homeType: Schema.Literals(["issue", "project"]),
		home: Schema.String,
		/** in a row of small controls until it holds a link */
		quiet: Schema.optional(Schema.Boolean),
		/** an archived record: its links are read, and none is added or taken off */
		readOnly: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({ outcome: Schema.NullOr(Outcome) }),
	message: AttachmentsMessage,
	queries: {
		attachments: {
			query: AttachmentsOf,
			args: ({ props }) => ({ homeType: props.homeType, home: props.home }),
		},
	},
}).make({
	init: () => ({ outcome: null }),
	update: ($, message) => {
		const settle = (request: string) =>
			Command.match({
				onSuccess: () => AttachmentsMessage.Settled({ request, reason: null }),
				onFailure: (failure: Parameters<typeof failureText>[0]) =>
					AttachmentsMessage.Settled({
						request,
						reason:
							failure._tag === "Refused" && failure.tag === "IdTaken"
								? "That address is already attached here."
								: failureText(failure),
					}),
			})
		return AttachmentsMessage.match(message, {
			Attach: ({ request, url, title }) =>
				$.evolve({ outcome: pending(request) }).run(
					AttachLink.make({
						attachment: {
							homeType: $.props.homeType,
							home: $.props.home,
							address: url,
							title: title.trim() === "" ? titleOfAddress(url) : title.trim(),
						},
					}).pipe(settle(request)),
				),
			Detach: ({ request, id }) =>
				$.evolve({ outcome: pending(request) }).run(
					DetachLink.make({
						id,
						homeType: $.props.homeType,
						home: $.props.home,
						archived: true,
					}).pipe(settle(request)),
				),
			Settled: ({ request, reason }) =>
				$.evolve({ outcome: reason === null ? accepted(request) : refused(request, reason) }),
		})
	},
	view: (h, model) => {
		const attachments = Option.getOrElse(
			AsyncResult.value(h.queries.attachments),
			(): ReadonlyArray<Attachment> => [],
		)
		const on = attachments.filter((attachment) => !attachment.archived)
		const small = h.props.quiet === true && on.length === 0
		return h.section
			.attrs({
				"aria-label": "Attachments",
				...sx(styles.section, h.props.quiet === true && quiet.part),
			})
			.children(
				!small && h.h2.attrs(sx(styles.head)).children("Attachments"),
				RecordLinks(h, {
					key: `attachments:${h.props.homeType}:${h.props.home}`,
					props: {
						id: h.props.home,
						links: on.map((attachment) => ({
							id: attachment.id,
							url: attachment.address,
							title: attachment.title,
						})),
						// an archived record's attachments are read: none added or taken off
						can: h.props.readOnly === true ? [] : ["attach", "detach"],
						outcome: model.outcome,
						...(h.props.quiet === true ? { quiet: true } : {}),
					},
					onEmit: only({
						RequestedAttach: ({ request, url, title }) =>
							AttachmentsMessage.Attach({ request, url, title }),
						RequestedDetach: ({ request, link }) =>
							AttachmentsMessage.Detach({ request, id: link }),
					}),
				}),
			)
	},
})
