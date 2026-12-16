import { HtmlSubscription } from "effect/ui/html"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Layer, Schema } from "effect"
import { Socket } from "effect/socket"
import { sx, liveRegion } from "../Sx.ts"
import { toastVars } from "../toast.stylex.ts"
import { color, corner, font, space, family } from "../tokens.stylex.ts"

// The app's link to its server, and whether the browser is online.
//
// `connection` builds an API client Layer against this page's origin. It reads the origin when the
// Layer is built, never when the module loads, so the same module renders on a server and runs in
// tests. The browser sends the session cookie with every call and WebSocket upgrade, so nothing here
// holds a credential.
//
//   export const Connection = connection((url) => Api.layerClient.pipe(Layer.provide(protocolWebSocket(url))), {
//     path: "/api",
//     protocol: "ws",
//   })
//
// `connectionStatus` reports when the browser goes offline and comes back, and `ConnectionNotice`
// says so in the page.

/** A URL on this page's origin: on https, `sameOrigin("/api", "ws")` is `wss://<host>/api`. */
export const sameOrigin = (
	path: string,
	protocol: "http" | "ws" = "http",
	origin: string = globalThis.location.origin,
) => {
	const url = new URL(path, origin)
	if (protocol === "ws") {
		url.protocol = url.protocol === "https:" ? "wss:" : "ws:"
	}
	return url.href
}

export interface ConnectionOptions {
	/** the API's path on this origin: "/api" by default */
	readonly path?: string
	/** "ws" for a WebSocket API (it also provides the browser's WebSocket); "http" by default */
	readonly protocol?: "http" | "ws"
	/** the origin to connect to; this page's by default */
	readonly origin?: string
}

/** An API client Layer for this page's origin, built from the URL when the Layer is built. */
export const connection = <A, E, R>(
	make: (url: string) => Layer.Layer<A, E, R>,
	options: ConnectionOptions = {},
): Layer.Layer<A, E, Exclude<R, Socket.WebSocketConstructor>> =>
	Layer.suspend(() => {
		const protocol = options.protocol ?? "http"
		const client = make(
			sameOrigin(options.path ?? "/api", protocol, options.origin ?? globalThis.location.origin),
		)
		return protocol === "ws"
			? client.pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal))
			: client
	}) as Layer.Layer<A, E, Exclude<R, Socket.WebSocketConstructor>>

/** Whether the browser can reach the network. */
export const ConnectionStatus = /* @__PURE__ */ Schema.Literals(["online", "offline"])
export type ConnectionStatus = typeof ConnectionStatus.Type

/**
 * A Subscription that reports the browser's status as the component's message: once when it starts,
 * then on each change. The host's connectivity signal drives it, so a test sets it with
 * `HtmlScene.connectivity`. Start the Model at "online"; a server never runs it.
 *
 *   subscriptions: () => [connectionStatus((status) => AppMessage.ChangedConnection({ status }))]
 */
export const connectionStatus = <Msg>(toMessage: (status: ConnectionStatus) => Msg) =>
	HtmlSubscription.onConnectivity((online) => toMessage(online ? "online" : "offline"))

const styles = stylex.create({
	notice: {
		position: "fixed",
		insetBlockEnd: space.xl,
		// centered, the same in either direction
		left: "50%",
		transform: "translateX(-50%)",
		zIndex: 10,
		// on a phone the bottom bar is there: it rises above it as the toasts do
		translate: { default: null, "@media (max-width: 639px)": `0 calc(${toastVars.lift} * -1)` },
		paddingBlock: space.sm,
		paddingInline: space.lg,
		borderRadius: corner.pill,
		backgroundColor: color.fg,
		color: color.panel,
		fontSize: font.sm,
		fontFamily: family.sans,
	},
})

/** Says the browser is offline, as a polite status; shows nothing while online. */
export const ConnectionNotice = <M>(
	h: Html.H<M>,
	status: ConnectionStatus,
	words = "You're offline. Changes will be sent when you reconnect.",
) =>
	h.div
		.attrs({
			role: "status",
			"data-toast-lifted": "",
			...sx(liveRegion.quiet, styles.notice),
		})
		.children(status === "offline" ? words : null)
