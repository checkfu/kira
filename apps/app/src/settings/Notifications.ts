import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Option, Schema } from "effect"
import {
	AskNotifyPermission,
	NotifySettingsOf,
	notifyPermission,
	PlaySessionSound,
	SetNotifySettings,
	settledAs,
} from "../Kira.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { localeSource } from "../ui/uicontext/components/locale/key.ts"
import { labels as wordsOf } from "../ui/uicontext/components/locale/labels.ts"
import type { LabelSource } from "../ui/uicontext/components/locale/labels.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import type { DeviceStands } from "../DeviceNotices.ts"
import {
	DeviceStands as Stands,
	PushOf,
	ReadDevice,
	TurnOffDevice,
	TurnOnDevice,
} from "../DeviceNotices.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { notificationsLabels } from "./locale/en/notifications.ts"
import { failed, header, part, row } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

const { t: say } = wordsOf(notificationsLabels)

const NotificationsMessage = UiSchema.TaggedEnum({
	ToggledBrowserNotify: { on: Schema.Boolean },
	ToggledSound: { on: Schema.Boolean },
	Permitted: { state: Schema.String },
	NotifySaved: { reason: Schema.NullOr(Schema.String) },
	/** how notices stand on this device, read or just changed */
	Stood: { device: Stands },
	ToggledDevice: { on: Schema.Boolean, publicKey: Schema.String },
	ToggledDetails: { details: Schema.Boolean, publicKey: Schema.String },
	PressedTurnOff: { id: Schema.String },
	NotTurned: { reason: Schema.String },
})

const readDevice = () =>
	ReadDevice.make({}).pipe(Command.map((device) => NotificationsMessage.Stood({ device })))

/** What notices on this device do, or what stands in their way, in a sentence. */
const deviceHint = (from: LabelSource, device: DeviceStands | null, canSend: boolean): string =>
	!canSend
		? say(from, "settings.notifications.noKey")
		: device?.inTheWay === "home_screen"
			? say(from, "settings.notifications.homeScreen")
			: device?.inTheWay === "unsupported"
				? say(from, "settings.notifications.notClosed")
				: device?.inTheWay === "blocked"
					? say(from, "settings.notifications.blocked")
					: say(from, "settings.notifications.closedHint")

/** What a browser's answer means for the switch, in a sentence. */
const permissionHint = (from: LabelSource, permission: string) =>
	permission === "denied"
		? say(from, "settings.notifications.blocked")
		: permission === "unsupported"
			? say(from, "settings.notifications.unsupported")
			: say(from, "settings.notifications.browserHint")

/** How kira tells the reader something needs them while they are elsewhere. */
export const Notifications = Html.component({
	name: "SettingsNotifications",
	reads: { locale: localeSource },
	model: Schema.Struct({
		/** what this browser allows for notices: granted, denied, default or unsupported */
		permission: Schema.String,
		error: Schema.NullOr(Schema.String),
		/** how notices stand on this device; null until it is read */
		device: Schema.NullOr(Stands),
		turning: Schema.Boolean,
	}),
	message: NotificationsMessage,
	queries: {
		notify: { query: NotifySettingsOf, args: () => ({}) },
		push: { query: PushOf, args: () => ({}) },
	},
}).make({
	init: ($) =>
		$.set({ permission: notifyPermission(), error: null, device: null, turning: false }).run(
			readDevice(),
		),
	update: ($, message) => {
		const saved = settledAs((reason) => NotificationsMessage.NotifySaved({ reason }))
		const turned = Command.match({
			onSuccess: (device: DeviceStands) => NotificationsMessage.Stood({ device }),
			onFailure: (reason: string) => NotificationsMessage.NotTurned({ reason }),
		})
		const turnOn = (publicKey: string, details: boolean) =>
			$.evolve({ error: null, turning: true }).run(
				TurnOnDevice.make({ publicKey, details }).pipe(turned),
			)
		const turnOff = (id: string) =>
			$.evolve({ error: null, turning: true }).run(TurnOffDevice.make({ id }).pipe(turned))
		return NotificationsMessage.match(message, {
			// Both switches ask for the same permission. It can change even if subscribing fails.
			Stood: ({ device }) => $.evolve({ device, permission: notifyPermission(), turning: false }),
			NotTurned: ({ reason }) => $.evolve({ error: reason }).run(readDevice()),
			ToggledDevice: ({ on, publicKey }) => {
				const id = $.model.device?.id ?? null
				return on ? turnOn(publicKey, false) : id === null ? $.model : turnOff(id)
			},
			ToggledDetails: ({ details, publicKey }) => turnOn(publicKey, details),
			PressedTurnOff: ({ id }) => turnOff(id),
			// turning it on asks the browser first: the switch says on only once it may show them
			ToggledBrowserNotify: ({ on }) =>
				on
					? $.evolve({ error: null, turning: true }).run(
							AskNotifyPermission.make({}).pipe(
								Command.map((state) => NotificationsMessage.Permitted({ state })),
							),
						)
					: $.evolve({ error: null }).run(SetNotifySettings.make({ browser: false }).pipe(saved)),
			// turned on, it plays once: the person hears what they asked for
			ToggledSound: ({ on }) => {
				const next = $.evolve({ error: null }).run(
					SetNotifySettings.make({ sound: on }).pipe(saved),
				)
				return on ? next.run(PlaySessionSound.make({})) : next
			},
			Permitted: ({ state }) =>
				state === "granted"
					? $.run(readDevice(), SetNotifySettings.make({ browser: true }).pipe(saved))
					: $.run(readDevice()),
			NotifySaved: ({ reason }) => $.evolve({ error: reason }),
		})
	},
	view: (h, model) => {
		// whether the person wants browser notices; undefined while it loads
		const settings = Option.getOrUndefined(stillOpen(h.queries.notify))
		const notify = settings?.browser
		// on here and allowed by this browser: a browser that blocks them can't show one, whatever is saved
		const on = notify === true && model.permission === "granted"
		const push = Option.getOrUndefined(stillOpen(h.queries.push))
		const publicKey = push?.publicKey ?? null
		const { device } = model
		const mine = push?.devices.find(({ id }) => id === device?.id)
		const others = push?.devices.filter(({ id }) => id !== device?.id) ?? []
		return h.div.attrs(sx(part.section)).children(
			...header(h, say(h, "settings.notifications.title"), say(h, "settings.notifications.lede")),
			h.div.attrs(sx(part.card)).children(
				row(
					h,
					say(h, "settings.notifications.browser"),
					h.span.attrs(sx(part.hint, part.hintWrap)).children(permissionHint(h, model.permission)),
					Switch(h, {
						key: "notify-browser",
						checked: on,
						disabled: notify === undefined || model.permission === "unsupported" || model.turning,
						ariaLabel: say(h, "settings.notifications.browser"),
						onToggle: (to) => NotificationsMessage.ToggledBrowserNotify({ on: to }),
					}),
				),
				row(
					h,
					say(h, "settings.notifications.sound"),
					h.span
						.attrs(sx(part.hint, part.hintWrap))
						.children(say(h, "settings.notifications.soundHint")),
					Switch(h, {
						key: "notify-sound",
						checked: settings?.sound === true,
						disabled: settings === undefined,
						ariaLabel: say(h, "settings.notifications.sound"),
						onToggle: (to) => NotificationsMessage.ToggledSound({ on: to }),
					}),
				),
			),
			h.h3.attrs(sx(part.heading)).children(say(h, "settings.notifications.device")),
			h.div.attrs(sx(part.card, part.afterHeading)).children(
				row(
					h,
					say(h, "settings.notifications.closed"),
					h.span
						.attrs(sx(part.hint, part.hintWrap))
						.children(deviceHint(h, device, push === undefined || publicKey !== null)),
					Switch(h, {
						key: "notify-device",
						checked: mine !== undefined,
						disabled:
							publicKey === null || device === null || device.inTheWay !== null || model.turning,
						ariaLabel: say(h, "settings.notifications.closed"),
						onToggle: (on) =>
							NotificationsMessage.ToggledDevice({ on, publicKey: publicKey ?? "" }),
					}),
				),
				mine !== undefined &&
					row(
						h,
						say(h, "settings.notifications.details"),
						h.span
							.attrs(sx(part.hint, part.hintWrap))
							.children(say(h, "settings.notifications.detailsHint")),
						Switch(h, {
							key: "notify-device-details",
							checked: mine.details,
							disabled: model.turning,
							ariaLabel: say(h, "settings.notifications.details"),
							onToggle: (details) =>
								NotificationsMessage.ToggledDetails({ details, publicKey: publicKey ?? "" }),
						}),
					),
			),
			...(others.length === 0
				? []
				: [
						h.h3.attrs(sx(part.heading)).children(say(h, "settings.notifications.others")),
						h.div.attrs(sx(part.card, part.afterHeading)).children(
							others.map((each) =>
								row(
									h,
									each.label,
									h.span.attrs(sx(part.hint)).children(
										say(h, "settings.notifications.since", {
											day: new Date(each.madeAt).toLocaleDateString(),
										}),
									),
									Button(h, { size: "sm", emphasis: "outline" })
										.key(`off-${each.id}`)
										.attrs({
											"aria-label": say(h, "settings.notifications.turnOffNamed", {
												name: each.label,
											}),
										})
										.on("click", NotificationsMessage.PressedTurnOff({ id: each.id }))
										.children(say(h, "settings.notifications.turnOff")),
								),
							),
						),
					]),
			failed(h, model.error),
		)
	},
})
