import * as Schema from "effect/Schema"
import * as Effect from "effect/Effect"
import PostalMime from "postal-mime"
import type { Mail } from "./AutomationMail.ts"

// An email as it is sent, read into the words a run is given: in the mail worker, so the workspace
// never parses what a stranger wrote.

const ENTITIES: ReadonlyArray<readonly [RegExp, string]> = [
	[/&nbsp;/giu, " "],
	[/&lt;/giu, "<"],
	[/&gt;/giu, ">"],
	[/&quot;/giu, '"'],
	[/&#39;|&apos;/giu, "'"],
	// last, so "&amp;lt;" is read as the "&lt;" it says
	[/&amp;/giu, "&"],
]

/** The words of an email that came only as a page: its tags gone, a line for each block. */
const wordsOfPage = (html: string): string =>
	ENTITIES.reduce(
		(text, [entity, is]) => text.replaceAll(entity, is),
		html
			.replaceAll(/<(style|script|head|title)\b[\s\S]*?<\/\1\s*>/giu, "")
			.replaceAll(/<br\b[^>]*>|<\/(?:p|div|tr|li|h[1-6]|blockquote)\s*>/giu, "\n")
			.replaceAll(/<[^>]*>/gu, ""),
	)
		.replaceAll(/[ \t]+\n/gu, "\n")
		.replaceAll(/\n{3,}/gu, "\n\n")
		.trim()

/** An email that is not one, or is broken past reading. */
class Unread extends Schema.TaggedError<Unread, { readonly brand: unique symbol }>()("Unread", {
	cause: Schema.Unknown,
}) {}

/** An email's own bytes, read into what a run is given. Fails for one that cannot be read. */
export const mailOf = (to: string, raw: Uint8Array) =>
	Effect.map(
		Effect.tryPromise({
			try: () => PostalMime.parse(raw),
			catch: (cause) => new Unread({ cause }),
		}),
		(read): Mail => {
			const id = read.messageId?.trim() ?? ""
			return {
				to,
				id: id === "" ? null : id,
				words: {
					from: read.from?.address ?? "",
					name: read.from?.name ?? "",
					subject: read.subject ?? "",
					text: (read.text ?? wordsOfPage(read.html ?? "")).trim(),
					attachments: read.attachments.map((file) => file.filename ?? "unnamed"),
				},
			}
		},
	)
