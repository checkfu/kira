import { answerPings, lastPing } from "../src/MachinePing.ts"

// An object with sockets that sleep, as a machine's is, which tells how often it was woken and why.
// MachinePing.test.ts runs it in the Workers runtime.

const { WebSocketPair } = globalThis

let handled = 0
/** How often the object was made: again each time it was asleep and is needed. */
let made = 0

export class Pinged {
	constructor(state) {
		this.state = state
		made += 1
		answerPings(state)
	}
	async fetch(request) {
		if (request.headers.get("upgrade") === "websocket") {
			const pair = new WebSocketPair()
			this.state.acceptWebSocket(pair[1])
			return new Response(null, { status: 101, webSocket: pair[0] })
		}
		const open = this.state.getWebSockets().filter((socket) => socket.readyState === 1)
		const pinged = open.map((socket) => lastPing(this.state, socket))
		if (new URL(request.url).pathname === "/drop") {
			for (const socket of open) {
				socket.close(4003, "Nothing was heard from this machine")
			}
		}
		return Response.json({
			handled,
			made,
			pinged,
			open: this.state.getWebSockets().filter((socket) => socket.readyState === 1).length,
		})
	}
	webSocketMessage() {
		handled += 1
	}
	webSocketClose() {}
}

export default {
	fetch: (request, env) => env.PINGED.get(env.PINGED.idFromName("one")).fetch(request),
}
