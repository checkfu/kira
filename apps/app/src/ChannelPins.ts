import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { hitWords } from "./ChannelSearch.ts"
import { ago } from "./Dates.ts"
import {
	actorsOf,
	BotNames,
	Bots,
	ChannelPinsOf,
	CONTACTS_A_READ,
	Contacts,
	nameOf,
	People,
	SetPin,
} from "./Kira.ts"
import { settledAs } from "./kira/Edits.ts"
import { nowOf, nowSource } from "./Now.ts"
import { headerPopover } from "./HeaderPopover.ts"
import { channelAtHref } from "./routes.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Button, buttonStyle } from "./ui/uicontext/components/Button.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { Popover, PopoverTrigger } from "./ui/uicontext/components/Popover.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { failedToast } from "./Toasts.ts"

// A channel's pinned messages, in one list from its header: what was kept in view, newest pin first,
// each opening the channel at that message, and each unpinned from here by anyone in the channel.

const styles = stylex.create({
	panel: {
		display: "flex",
		flexDirection: "column",
		gap: 4,
		inlineSize: "min(92vw, 360px)",
		maxBlockSize: "60vh",
		overflowY: "auto",
		padding: 8,
	},
	list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" },
	row: { display: "flex", alignItems: "flex-start", gap: 4 },
	hit: {
		display: "flex",
		flexDirection: "column",
		flexGrow: 1,
		minInlineSize: 0,
		gap: 2,
		padding: 6,
		borderRadius: 6,
		textDecoration: "none",
		color: color.fg,
		backgroundColor: { default: "transparent", ":hover": color.hover },
	},
	who: { fontSize: font.sm, color: color.muted },
	said: { fontSize: font.base, overflowWrap: "anywhere" },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
})

const ChannelPinsMessage = UiSchema.TaggedEnum({
	Toggled: { open: Schema.Boolean },
	Unpinned: { message: Schema.String },
	/** the pin is off, or why it could not be taken off */
	Settled: { reason: Schema.NullOr(Schema.String) },
})

const settled = settledAs((reason) => ChannelPinsMessage.Settled({ reason }))

export const ChannelPins = Html.component({
	name: "ChannelPins",
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({ channel: Schema.String }),
	model: Schema.Struct({ open: Schema.Boolean }),
	message: ChannelPinsMessage,
	queries: {
		people: { query: People, args: ({ model }) => (model.open ? {} : undefined) },
		// a pin is named as the channel names its message: a bot by its person, an imported writer by name
		bots: { query: Bots, args: ({ model }) => (model.open ? {} : undefined) },
		named: { query: BotNames, args: ({ model }) => (model.open ? {} : undefined) },
		contacts: {
			query: Contacts,
			args: ({ model }) => (model.open ? { take: CONTACTS_A_READ } : undefined),
		},
		pins: {
			query: ChannelPinsOf,
			args: ({ model, props }) => (model.open ? { id: props.channel } : undefined),
		},
	},
}).make({
	init: () => ({ open: false }),
	update: ($, message) =>
		ChannelPinsMessage.match(message, {
			Toggled: ({ open }) => $.evolve({ open }),
			Unpinned: ({ message: pinned }) =>
				$.evolve({}).run(
					SetPin.make({ message: pinned, channel: $.props.channel, on: false }).pipe(settled),
				),
			Settled: ({ reason }) =>
				reason === null ? $.model : $.evolve({}).send(ToastProvider, failedToast("unpin", reason)),
		}),
	view: (h, model) => {
		const people = actorsOf(h.queries.people, h.queries.bots, h.queries.named, h.queries.contacts)
		const pins = Option.getOrUndefined(AsyncResult.value(h.queries.pins))
		const now = nowOf(h)
		return h.div.children(
			PopoverTrigger(h, {
				target: "channel-pins",
				style: buttonStyle({
					size: "sm",
					emphasis: "ghost",
					iconOnly: true,
					style: headerPopover.button,
				}),
			})
				.attrs({ "aria-label": "Pinned messages", title: "Pinned messages" })
				.children(FrameIcon(h, "flag", 15)),
			Popover(h, {
				id: "channel-pins",
				open: model.open,
				onToggle: (open) => ChannelPinsMessage.Toggled({ open }),
				placement: "bottom-end",
				style: headerPopover.fit,
				label: "Pinned messages",
				children: [
					h.div.attrs(sx(styles.panel)).children(
						pins === undefined
							? h.p.attrs(sx(styles.note)).children("Reading…")
							: pins.length === 0
								? h.p
										.attrs(sx(styles.note))
										.children("Nothing is pinned here. Pin a message from its More menu.")
								: h.ul.attrs({ "aria-label": "Pinned", ...sx(styles.list) }).children(
										pins.map((pin) =>
											h.li
												.key(pin.id)
												.attrs(sx(styles.row))
												.children(
													h.a
														.attrs({
															href: channelAtHref(h.props.channel, pin.message),
															...sx(styles.hit),
														})
														.children(
															h.span
																.attrs(sx(styles.who))
																.children(`${nameOf(people, pin.author)} · ${ago(pin.said, now)}`),
															h.span.attrs(sx(styles.said)).children(hitWords(pin.body)),
														),
													Button(h, { size: "sm", emphasis: "ghost" })
														.attrs({ "aria-label": `Unpin ${hitWords(pin.body).slice(0, 40)}` })
														.on("click", ChannelPinsMessage.Unpinned({ message: pin.message }))
														.children("Unpin"),
												),
										),
									),
					),
				],
			}),
		)
	},
})
