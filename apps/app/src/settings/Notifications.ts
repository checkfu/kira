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
import type { DeviceStands } from "../DeviceNotices.ts"
import {
	DeviceStands as Stands,
	PushOf,
	ReadDevice,
	TurnOffDevice,
	TurnOnDevice,
} from "../DeviceNotices.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { failed, header, part, row } from "./parts.ts"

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

/** What notices on this device do, or what stands in their way, in a sentence. */
const deviceHint = (device: DeviceStands | null, canSend: boolean): string =>
	!canSend
		? "This deployment has no key to send notices with. Deploy it again to make one."
		: device?.inTheWay === "home_screen"
			? "On an iPhone or iPad, add kira to your Home Screen first: tap Share, then Add to Home Screen, and open kira from there. It needs iOS 16.4 or later."
			: device?.inTheWay === "unsupported"
				? "This browser can't show notices while kira is closed."
				: device?.inTheWay === "blocked"
					? "This browser blocks notices from kira. Allow them in its site settings, then turn this on."
					: "Requests that wait for you, mentions, direct messages, and work that finishes, fails or needs you, even while kira is closed."

/** What a browser's answer means for the switch, in a sentence. */
const permissionHint = (permission: string) =>
	permission === "denied"
		? "This browser blocks notices from kira. Allow them in its site settings, then turn this on."
		: permission === "unsupported"
			? "This browser can't show notices."
			: "Only while kira is open in a tab that isn't in front. Nothing is sent when every tab is closed."

/** How kira tells the reader something needs them while they are elsewhere. */
export const Notifications = Html.component({
	name: "SettingsNotifications",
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
			ReadDevice.make({}).pipe(Command.map((device) => NotificationsMessage.Stood({ device }))),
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
			Stood: ({ device }) => $.evolve({ device, turning: false }),
			NotTurned: ({ reason }) => $.evolve({ error: reason, turning: false }),
			ToggledDevice: ({ on, publicKey }) => {
				const id = $.model.device?.id ?? null
				return on ? turnOn(publicKey, false) : id === null ? $.model : turnOff(id)
			},
			ToggledDetails: ({ details, publicKey }) => turnOn(publicKey, details),
			PressedTurnOff: ({ id }) => turnOff(id),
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
				const next = $.evolve({ error: null }).run(
					SetNotifySettings.make({ sound: on }).pipe(saved),
				)
				return on ? next.run(PlaySessionSound.make({})) : next
			},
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
		const push = Option.getOrUndefined(AsyncResult.value(h.queries.push))
		const publicKey = push?.publicKey ?? null
		const { device } = model
		const mine = push?.devices.find(({ id }) => id === device?.id)
		const others = push?.devices.filter(({ id }) => id !== device?.id) ?? []
		return h.div.attrs(sx(part.section)).children(
			...header(
				h,
				"Notifications",
				"How kira tells you something is waiting on you while you're elsewhere.",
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
					"Sound",
					h.span
						.attrs(sx(part.hint, part.hintWrap))
						.children("Play a sound when something new is waiting on you"),
					Switch(h, {
						key: "notify-sound",
						checked: settings?.sound === true,
						disabled: settings === undefined,
						ariaLabel: "Sound",
						onToggle: (to) => NotificationsMessage.ToggledSound({ on: to }),
					}),
				),
			),
			h.h3.attrs(sx(part.heading)).children("This device"),
			h.div.attrs(sx(part.card, part.afterHeading)).children(
				row(
					h,
					"When kira is closed",
					h.span
						.attrs(sx(part.hint, part.hintWrap))
						.children(deviceHint(device, push === undefined || publicKey !== null)),
					Switch(h, {
						key: "notify-device",
						checked: mine !== undefined,
						disabled:
							publicKey === null || device === null || device.inTheWay !== null || model.turning,
						ariaLabel: "When kira is closed",
						onToggle: (on) =>
							NotificationsMessage.ToggledDevice({ on, publicKey: publicKey ?? "" }),
					}),
				),
				mine !== undefined &&
					row(
						h,
						"Say what it is about",
						h.span
							.attrs(sx(part.hint, part.hintWrap))
							.children(
								"Shows the words of a message or a request, also on a locked screen. A short request can be answered from its notice.",
							),
						Switch(h, {
							key: "notify-device-details",
							checked: mine.details,
							disabled: model.turning,
							ariaLabel: "Say what it is about",
							onToggle: (details) =>
								NotificationsMessage.ToggledDetails({ details, publicKey: publicKey ?? "" }),
						}),
					),
			),
			...(others.length === 0
				? []
				: [
						h.h3.attrs(sx(part.heading)).children("Your other devices"),
						h.div.attrs(sx(part.card, part.afterHeading)).children(
							others.map((each) =>
								row(
									h,
									each.label,
									h.span
										.attrs(sx(part.hint))
										.children(`On since ${new Date(each.madeAt).toLocaleDateString()}`),
									Button(h, { size: "sm", emphasis: "outline" })
										.key(`off-${each.id}`)
										.attrs({ "aria-label": `Turn off ${each.label}` })
										.on("click", NotificationsMessage.PressedTurnOff({ id: each.id }))
										.children("Turn off"),
								),
							),
						),
					]),
			failed(h, model.error),
		)
	},
})
