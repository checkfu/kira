import { Effect, Option, Schema } from "effect"

// This browser's own word on whether kira may reach it while kira is closed. The file the browser
// runs then is public/push.js.

const WORKER = "/push.js"

const registered = async () =>
	typeof navigator === "undefined" || !("serviceWorker" in navigator)
		? undefined
		: await navigator.serviceWorker.getRegistration("/")

/** How this browser is reached by its push service, or null while notices are off here. */
export const subscriptionHere: Effect.Effect<PushSubscription | null> = Effect.tryPromise({
	try: async () => (await (await registered())?.pushManager.getSubscription()) ?? null,
	catch: () => "NotRead",
}).pipe(Effect.orElseSucceed(() => null))

const bytesOf = (text: string): Uint8Array<ArrayBuffer> =>
	Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (letter) =>
		letter.charCodeAt(0),
	)

/** Whether the browser subscribed under this key: one under another is reached no more. */
export const subscribedWith = (subscription: PushSubscription, publicKey: string): boolean => {
	const key = new Uint8Array(subscription.options.applicationServerKey ?? new ArrayBuffer(0))
	const own = bytesOf(publicKey)
	return key.length === own.length && key.every((byte, at) => byte === own[at])
}

/** Subscribes this browser, once its person has allowed notices; one subscribed already stays so. */
export const subscribeHere = async (publicKey: string): Promise<PushSubscription> => {
	await navigator.serviceWorker.register(WORKER, { scope: "/" })
	const { pushManager } = await navigator.serviceWorker.ready
	const was = await pushManager.getSubscription()
	if (was !== null) {
		if (subscribedWith(was, publicKey)) {
			return was
		}
		await was.unsubscribe()
	}
	return pushManager.subscribe({
		userVisibleOnly: true,
		applicationServerKey: bytesOf(publicKey),
	})
}

const Shown = Schema.Struct({ path: Schema.String })
const pathOf = (data: unknown): string =>
	Option.match(Schema.decodeUnknownOption(Shown)(data), {
		onNone: () => "",
		onSome: ({ path }) => path,
	})

/** Takes down what this device shows that `over` says is over. */
export const takeDownHere = (
	over: (notice: { readonly tag: string; readonly path: string }) => boolean,
): Effect.Effect<void> =>
	Effect.tryPromise({
		try: async () => {
			for (const notice of (await (await registered())?.getNotifications()) ?? []) {
				if (over({ tag: notice.tag, path: pathOf(notice.data) })) {
					notice.close()
				}
			}
		},
		catch: () => "NotRead",
	}).pipe(Effect.ignore)

/** Puts how much waits on kira's icon, where a browser keeps one. */
export const countOnIcon = (count: number): Effect.Effect<void> =>
	Effect.tryPromise({
		try: async () => {
			if ("setAppBadge" in navigator) {
				await (count === 0 ? navigator.clearAppBadge() : navigator.setAppBadge(count))
			}
		},
		catch: () => "NotShown",
	}).pipe(Effect.ignore)

const APPLE_TOUCH = /iPhone|iPad|iPod/u

/** An iPhone or iPad, by what its browser says; an iPad says it is a Mac, with a touch screen. */
const onApplesTouch = () =>
	APPLE_TOUCH.test(navigator.userAgent) ||
	(navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1)

/**
 * What stands in the way of notices here, or null for nothing. An iPhone or iPad has them only for a
 * site opened from its Home Screen.
 */
export const inTheWay = (): "home_screen" | "unsupported" | "blocked" | null => {
	if (
		!("serviceWorker" in navigator) ||
		!("PushManager" in window) ||
		!("Notification" in window)
	) {
		return onApplesTouch() ? "home_screen" : "unsupported"
	}
	return Notification.permission === "denied" ? "blocked" : null
}

const BROWSERS = [
	["Edg/", "Edge"],
	["OPR/", "Opera"],
	["Firefox/", "Firefox"],
	["Chrome/", "Chrome"],
	["Safari/", "Safari"],
] as const
const SYSTEMS = [
	["iPhone", "iPhone"],
	["iPad", "iPad"],
	["Android", "Android"],
	["Macintosh", "Mac"],
	["Windows", "Windows"],
	["Linux", "Linux"],
] as const

/** What a person knows this browser by, among their devices: "Chrome on Mac". */
export const nameOfDevice = (agent: string): string => {
	const [, browser] = BROWSERS.find(([mark]) => agent.includes(mark)) ?? ["", "A browser"]
	const [, system] = SYSTEMS.find(([mark]) => agent.includes(mark)) ?? ["", "a device"]
	return `${browser} on ${system}`
}
