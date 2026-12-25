import { Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CopyText } from "./Clipboard.ts"
import { onToastAction, showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

// A public link an agent asked for, made by a person's yes: it is shown to them the once, wherever
// they said it, on a notice that stays until it is closed.

/** What a press of Copy on that notice sends, with the links. */
const COPY_LINK = "public-link:copy"

/** The notice of the public links a yes, or several at once, just made. */
export const linksMade = (links: ReadonlyArray<string>) =>
	showToast({
		id: `public-link:${links[0]?.slice(-8) ?? ""}`,
		title: links.length === 1 ? "Public link made" : `${links.length} public links made`,
		description: `Copy ${links.length === 1 ? "it" : "them"} now: kira doesn’t keep ${links.length === 1 ? "it, so it" : "them, so they"} can’t be shown again.`,
		variant: "success",
		timeout: 0,
		action: {
			label: links.length === 1 ? "Copy link" : "Copy links",
			event: COPY_LINK,
			detail: links,
		},
	})

const Message = UiSchema.TaggedEnum({
	Pressed: { links: Schema.Array(Schema.String) },
	Copied: { links: Schema.Array(Schema.String), title: Schema.String, copied: Schema.Boolean },
})

/** Hears Copy on that notice wherever the person has gone since. It shows nothing. */
export const LinkMade = Html.component({
	name: "LinkMade",
	model: Schema.Struct({}),
	message: Message,
})
	.make({
		init: () => ({}),
		subscriptions: () => [onToastAction(COPY_LINK, (links) => Message.Pressed({ links }))],
		update: ($, message) =>
			Message.match(message, {
				Pressed: ({ links }) =>
					$.set($.model).run(
						CopyText.make({
							text: links.join("\n"),
							title: links.length === 1 ? "Copied the public link" : "Copied the public links",
						}).pipe(Command.map(({ title, copied }) => Message.Copied({ links, title, copied }))),
					),
				Copied: ({ links, title, copied }) => {
					const said = $.set($.model).send(
						ToastProvider,
						showToast({ id: "public-link:copied", title, variant: copied ? "success" : "danger" }),
					)
					// pressing Copy closed the notice: with the browser refusing, the links would be gone
					return copied ? said : said.send(ToastProvider, linksMade(links))
				},
			}),
		view: (h) => h.span.attrs({ hidden: "" }),
	})
	.pipe(Component.provide(CopyText.layer))
