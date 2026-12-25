import { waitingIn } from "@kira/board/ApprovalGroups"
import { PushListed, pushDeviceId } from "@kira/wire/PushApi"
import { Effect, Option, Queue, Schema, Stream } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Command, Query, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { call, readFrom, Unread } from "./CodeRun.ts"
import {
	inTheWay,
	nameOfDevice,
	subscribedWith,
	subscribeHere,
	subscriptionHere,
	takeDownHere,
} from "./DeviceSubscription.ts"
import { ApprovalsOf } from "./Kira.ts"
import { Presence } from "./PulseLine.ts"
import { FollowLink } from "./ui/uicontext/components/app/FollowLink.ts"
import { stillOpen } from "./StillOpen.ts"

// Notices on this device while kira is closed: turning them on and off, and what an open page does
// about those that are up.

/** The signed-in person's devices that notices are on for, and the key one subscribes with. */
export class PushOf extends Query.Service<PushOf>()("kira/PushOf", {
	success: PushListed,
	error: Unread,
	staleTime: "10 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) => () => readFrom(http, HttpClientRequest.get("/api/push"), PushListed),
		),
	)
}

/** How notices stand on this device: `id` once they are on, `inTheWay` for why they can't be. */
export const DeviceStands = Schema.Struct({
	id: Schema.NullOr(Schema.String),
	inTheWay: Schema.NullOr(Schema.Literals(["home_screen", "unsupported", "blocked"])),
})
export type DeviceStands = typeof DeviceStands.Type

const standsNow: Effect.Effect<DeviceStands> = Effect.gen(function* () {
	const subscription = yield* subscriptionHere
	const id = subscription === null ? null : yield* pushDeviceId(subscription.endpoint)
	return { id, inTheWay: inTheWay() }
})

/** Reads how notices stand on this device. */
export class ReadDevice extends AppCommand.Service<ReadDevice>()("kira/ReadDevice", {
	args: {},
	success: DeviceStands,
}) {
	static readonly layer = this.toLayer(Effect.succeed(() => standsNow))
}

const NOT_ON = "This browser wouldn't turn notices on. Try again, or try another browser."

/** Tells the server how this browser is reached. */
const giveServer = (
	http: HttpClient.HttpClient,
	subscription: PushSubscription,
	details: boolean,
) => {
	const { keys } = subscription.toJSON()
	return call(
		http,
		HttpClientRequest.put("/api/push/devices").pipe(
			HttpClientRequest.bodyJsonUnsafe({
				endpoint: subscription.endpoint,
				p256dh: keys?.["p256dh"],
				auth: keys?.["auth"],
				label: nameOfDevice(navigator.userAgent),
				details,
			}),
		),
		Schema.Unknown,
	)
}

/** Turns notices on for this device, or changes what they say. The browser asks its person first. */
export class TurnOnDevice extends AppCommand.Service<TurnOnDevice>()("kira/TurnOnDevice", {
	args: { publicKey: Schema.String, details: Schema.Boolean },
	success: DeviceStands,
	error: Schema.String,
	invalidates: () => [PushOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ publicKey, details }: { readonly publicKey: string; readonly details: boolean }) =>
					Effect.gen(function* () {
						const allowed = yield* Effect.tryPromise({
							try: () => Notification.requestPermission(),
							catch: () => NOT_ON,
						})
						if (allowed === "granted") {
							const subscription = yield* Effect.tryPromise({
								try: () => subscribeHere(publicKey),
								catch: () => NOT_ON,
							})
							yield* giveServer(http, subscription, details)
						}
						return yield* standsNow
					}),
		),
	)
}

const unsubscribed = Effect.flatMap(subscriptionHere, (subscription) =>
	subscription === null
		? Effect.void
		: Effect.ignore(
				Effect.tryPromise({ try: () => subscription.unsubscribe(), catch: () => "Kept" }),
			),
)

/** Turns notices off for one of the person's devices, this one or another. */
export class TurnOffDevice extends AppCommand.Service<TurnOffDevice>()("kira/TurnOffDevice", {
	args: { id: Schema.String },
	success: DeviceStands,
	error: Schema.String,
	invalidates: () => [PushOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }: { readonly id: string }) =>
					Effect.gen(function* () {
						yield* call(
							http,
							HttpClientRequest.delete(`/api/push/devices/${encodeURIComponent(id)}`),
							Schema.Unknown,
						)
						if ((yield* standsNow).id === id) {
							yield* unsubscribed
						}
						return yield* standsNow
					}),
		),
	)
}

/**
 * Makes this browser and the server agree, as a page opens. A server whose key is another (its
 * workspace was moved) is given this browser again; one that no longer has it was told to forget it,
 * from another device or by another person signed in here, so it is off here too.
 */
export class AgreeOnDevice extends AppCommand.Service<AgreeOnDevice>()("kira/AgreeOnDevice", {
	args: {},
	success: Schema.Void,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) => () =>
				Effect.gen(function* () {
					const subscription = yield* subscriptionHere
					if (subscription === null || inTheWay() !== null) {
						return
					}
					const { publicKey, devices } = yield* call(
						http,
						HttpClientRequest.get("/api/push"),
						PushListed,
					)
					if (publicKey === null) {
						return
					}
					if (!subscribedWith(subscription, publicKey)) {
						const again = yield* Effect.tryPromise({
							try: () => subscribeHere(publicKey),
							catch: () => NOT_ON,
						})
						yield* giveServer(http, again, false)
						return
					}
					const id = yield* pushDeviceId(subscription.endpoint)
					if (!devices.some((each) => each.id === id)) {
						yield* unsubscribed
					}
				}).pipe(Effect.ignore),
		),
	)
}

const DeviceNoticesMessage = UiSchema.TaggedEnum({
	Shown: { visible: Schema.Boolean },
	/** a notice was pressed while a page was open: what it is about opens in it */
	Pressed: { path: Schema.String },
})

const Pressed = Schema.Struct({ open: Schema.String })

const pressedNotices = Stream.callback<string>((queue) => {
	const heard = ({ data }: MessageEvent<unknown>) => {
		const said = Schema.decodeUnknownOption(Pressed)(data)
		if (Option.isSome(said)) {
			Queue.offerUnsafe(queue, said.value.open)
		}
	}
	return Effect.acquireRelease(
		Effect.sync(() => {
			navigator.serviceWorker?.addEventListener("message", heard)
		}),
		() =>
			Effect.sync(() => {
				navigator.serviceWorker?.removeEventListener("message", heard)
			}),
	)
})

/**
 * What an open page does about this device's notices: says what its person has in front of them, so
 * that is not sent to their devices too, and takes down what they have opened or answered. It shows
 * nothing.
 */
export const DeviceNotices = Html.component({
	name: "DeviceNotices",
	props: Schema.Struct({ path: Schema.String }),
	model: Schema.Struct({ visible: Schema.Boolean }),
	message: DeviceNoticesMessage,
	queries: { approvals: { query: ApprovalsOf, args: () => ({}) } },
}).make({
	init: ($) => $.set({ visible: true }).run(AgreeOnDevice.make({}).pipe(Command.asNoop)),
	update: ($, message) =>
		DeviceNoticesMessage.match(message, {
			Shown: ({ visible }) => $.evolve({ visible }),
			Pressed: ({ path }) => $.run(FollowLink.make({ href: path }).pipe(Command.asNoop)),
		}),
	subscriptions: ($) => {
		const approvals = Option.getOrUndefined(stillOpen($.queries.approvals))
		return [
			HtmlSubscription.onVisibility((visible: boolean) => DeviceNoticesMessage.Shown({ visible })),
			Subscription.make("front", $.model.visible ? $.props.path : null, (path: string | null) =>
				Stream.unwrap(
					Effect.map(Effect.service(Presence), (presence) =>
						Stream.fromEffect(
							Effect.andThen(
								presence.front(path),
								takeDownHere((notice) => path !== null && notice.path.split("?")[0] === path),
							),
						).pipe(Stream.drain),
					),
				),
			),
			approvals !== undefined &&
				Subscription.make(
					"answered",
					waitingIn(approvals).flatMap((each) => each.approvals.map(({ id }) => `approval:${id}`)),
					(waiting: ReadonlyArray<string>) =>
						Stream.fromEffect(
							takeDownHere(({ tag }) => tag.startsWith("approval:") && !waiting.includes(tag)),
						).pipe(Stream.drain),
				),
			Subscription.make("pressed", "device", () =>
				pressedNotices.pipe(Stream.map((path) => DeviceNoticesMessage.Pressed({ path }))),
			),
		]
	},
	view: (h) => h.span.attrs({ hidden: "" }),
})
