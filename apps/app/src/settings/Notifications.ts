import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
	AskNotifyPermission,
	NotifySettingsOf,
	notifyPermission,
	PlaySessionSound,
	SetNotifySettings,
	settledAs,
} from "../Kira.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { failed, header, part, row } from "./parts.ts"

const NotificationsMessage = UiSchema.TaggedEnum({
	ToggledBrowserNotify: { on: Schema.Boolean },
	ToggledSound: { on: Schema.Boolean },
	Played: {},
	Permitted: { state: Schema.String },
	NotifySaved: { reason: Schema.NullOr(Schema.String) },
})

/** What a browser's answer means for the switch, in a sentence. */
const permissionHint = (permission: string) =>
	permission === "denied"
		? "This browser blocks notices from Kira. Allow them in its site settings, then turn this on."
		: permission === "unsupported"
			? "This browser can't show notices."
			: "Only while Kira is open in a tab that isn't in front. Nothing is sent when every tab is closed."

/** How Kira tells the reader something needs them while they are elsewhere. */
export const Notifications = Html.component({
	name: "SettingsNotifications",
	model: Schema.Struct({
		/** what this browser allows for notices: granted, denied, default or unsupported */
		permission: Schema.String,
		error: Schema.NullOr(Schema.String),
	}),
	message: NotificationsMessage,
	queries: { notify: { query: NotifySettingsOf, args: () => ({}) } },
}).make({
	init: () => ({ permission: notifyPermission(), error: null }),
	update: ($, message) => {
		const saved = settledAs((reason) => NotificationsMessage.NotifySaved({ reason }))
		return NotificationsMessage.match(message, {
			// turning it on asks the browser first: the switch says on only once it may show them
			ToggledBrowserNotify: ({ on }) =>
				on
					? $.evolve({ error: null }).run(
							AskNotifyPermission.make({}).pipe(
								Command.map((state) => NotificationsMessage.Permitted({ state })),
							),
						)
					: $.evolve({ error: null }).run(SetNotifySettings.make({ browser: false }).pipe(saved)),
			// turned on, it plays once: the person hears what they asked for
			ToggledSound: ({ on }) => {
				const browser = Option.getOrUndefined(AsyncResult.value($.queries.notify))?.browser
				if (browser === undefined) {
					return $.model
				}
				const next = $.evolve({ error: null }).run(
					SetNotifySettings.make({ browser, sound: on }).pipe(saved),
				)
				return on
					? next.run(PlaySessionSound.make({}).pipe(Command.as(NotificationsMessage.Played())))
					: next
			},
			Played: () => $.model,
			Permitted: ({ state }) =>
				state === "granted"
					? $.evolve({ permission: state }).run(
							SetNotifySettings.make({ browser: true }).pipe(saved),
						)
					: $.evolve({ permission: state }),
			NotifySaved: ({ reason }) => $.evolve({ error: reason }),
		})
	},
	view: (h, model) => {
		// whether the person wants browser notices; undefined while it loads
		const settings = Option.getOrUndefined(AsyncResult.value(h.queries.notify))
		const notify = settings?.browser
		// on here and allowed by this browser: a browser that blocks them can't show one, whatever is saved
		const on = notify === true && model.permission === "granted"
		return h.div.attrs(sx(part.section)).children(
			...header(
				h,
				"Notifications",
				"How Kira tells you something needs you while you're elsewhere.",
			),
			h.div.attrs(sx(part.card)).children(
				row(
					h,
					"Browser notices",
					h.span.attrs(sx(part.hint, part.hintWrap)).children(permissionHint(model.permission)),
					Switch(h, {
						key: "notify-browser",
						checked: on,
						disabled: notify === undefined || model.permission === "unsupported",
						ariaLabel: "Browser notices",
						onToggle: (to) => NotificationsMessage.ToggledBrowserNotify({ on: to }),
					}),
				),
				row(
					h,
					"Session sound",
					h.span
						.attrs(sx(part.hint, part.hintWrap))
						.children(
							"A short sound when one of your coding sessions comes to rest or asks you something, while Kira is open in a tab.",
						),
					Switch(h, {
						key: "notify-sound",
						checked: settings?.sound === true,
						disabled: settings === undefined,
						ariaLabel: "Session sound",
						onToggle: (to) => NotificationsMessage.ToggledSound({ on: to }),
					}),
				),
			),
			failed(h, model.error),
		)
	},
})
