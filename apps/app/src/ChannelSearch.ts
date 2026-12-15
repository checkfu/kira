import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ago } from "./Dates.ts"
import { Everything, nameOf, People } from "./Kira.ts"
import { nowOf, nowSource } from "./Now.ts"
import { headerPopover } from "./HeaderPopover.ts"
import { channelAtHref } from "./routes.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { buttonStyle } from "./ui/uicontext/components/Button.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { focusOpened } from "./ui/uicontext/components/PageKeys.ts"
import { Popover, PopoverTrigger } from "./ui/uicontext/components/Popover.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"

// Search inside one conversation: the box in a channel's header finds what was said there, newest
// first, and a hit opens the channel at that message. It asks the board's own search, scoped to the
// channel, so a direct conversation answers only its people.

const styles = stylex.create({
	round: {
		width: 28,
		height: 28,
		minWidth: 28,
		padding: 0,
		borderRadius: 999,
		color: { default: color.muted, ":hover": color.fg },
	},
	panel: {
		display: "flex",
		flexDirection: "column",
		gap: 8,
		inlineSize: "min(92vw, 360px)",
		padding: 8,
	},
	list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" },
	hit: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		padding: 6,
		borderRadius: 6,
		textDecoration: "none",
		color: { default: color.fg, ":hover": color.fg },
		backgroundColor: { default: "transparent", ":hover": color.hover },
	},
	who: { fontSize: font.sm, color: color.muted },
	said: { fontSize: font.base, overflowWrap: "anywhere" },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
})

/** How long a hit's words run before they are cut. */
const SHOWN = 160

const ChannelSearchMessage = UiSchema.TaggedEnum({
	Toggled: { open: Schema.Boolean },
	Typed: { query: Schema.String },
})

/** A hit's words, one line, cut where they run long. */
export const hitWords = (body: string): string => {
	const line = body.replaceAll(/\s+/gu, " ").trim()
	return line.length > SHOWN ? `${line.slice(0, SHOWN)}…` : line
}

/** The search's field: focused as the popover opens (`focusOpened`). */
const SearchField = Html.ref("ChannelSearch.field", "input")

export const ChannelSearch = Html.component({
	name: "ChannelSearch",
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({ channel: Schema.String, title: Schema.String }),
	model: Schema.Struct({ open: Schema.Boolean, query: Schema.String }),
	message: ChannelSearchMessage,
	queries: {
		people: { query: People, args: ({ model }) => (model.open ? {} : undefined) },
		found: {
			query: Everything,
			args: ({ model, props }) =>
				model.open && model.query.trim() !== ""
					? { text: model.query.trim().slice(0, 200), take: 20, channel: props.channel }
					: undefined,
		},
	},
}).make({
	init: () => ({ open: false, query: "" }),
	update: ($, message) =>
		ChannelSearchMessage.match(message, {
			Toggled: ({ open }) => {
				const next = $.evolve({ open, query: open ? $.model.query : "" })
				// opened, the field has the caret in this same turn, so what is typed next lands there
				return open && !$.model.open ? next.run(focusOpened(SearchField)) : next
			},
			Typed: ({ query }) => $.evolve({ query }),
		}),
	view: (h, model) => {
		const people = Option.getOrElse(AsyncResult.value(h.queries.people), () => [])
		const found = Option.getOrUndefined(AsyncResult.value(h.queries.found))
		const now = nowOf(h)
		const asked = model.query.trim() !== ""
		return h.div.children(
			PopoverTrigger(h, {
				target: "channel-search",
				style: buttonStyle({ size: "sm", emphasis: "ghost", iconOnly: true, style: styles.round }),
			})
				.attrs({ "aria-label": "Search this conversation", title: "Search this conversation" })
				.children(FrameIcon(h, "search", 15)),
			Popover(h, {
				id: "channel-search",
				open: model.open,
				onToggle: (open) => ChannelSearchMessage.Toggled({ open }),
				placement: "bottom-end",
				style: headerPopover.fit,
				label: "Search this conversation",
				children: [
					h.div.attrs(sx(styles.panel)).children(
						Input(h, { size: "sm" })
							.attrs({
								"aria-label": `Search ${h.props.title}`,
								placeholder: `Search ${h.props.title}`,
								autocomplete: "off",
							})
							.ref(SearchField)
							.value(model.query)
							.on("input", ({ value }) => ChannelSearchMessage.Typed({ query: value })),
						!asked
							? h.p.attrs(sx(styles.note)).children("Type what was said.")
							: found === undefined
								? h.p.attrs(sx(styles.note)).children("Searching…")
								: found.messages.length === 0
									? h.p.attrs(sx(styles.note)).children("Nothing said here has those words.")
									: h.ul.attrs({ "aria-label": "Found messages", ...sx(styles.list) }).children(
											found.messages.map((message) =>
												h.li.key(message.id).children(
													h.a
														.attrs({
															href: channelAtHref(h.props.channel, message.id),
															...sx(styles.hit),
														})
														.children(
															h.span
																.attrs(sx(styles.who))
																.children(
																	`${nameOf(people, message.author)} · ${ago(message.createdAt, now)}`,
																),
															h.span.attrs(sx(styles.said)).children(hitWords(message.body)),
														),
												),
											),
										),
					),
				],
			}),
		)
	},
})
