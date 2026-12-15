import { MACHINE_PING, MACHINE_PONG } from "@kira/wire/Machine"

// What a machine's line tells by its pings. The runtime answers one by itself, with the machine's
// object asleep, and keeps when it last did for each line. Nothing here runs for a ping.

/** The runtime's own global. */
declare const WebSocketRequestResponsePair: new <Pair>(request: string, response: string) => Pair

/** What the runtime's state of an object gives for pings. */
interface Pinged<Socket, Pair> {
	readonly setWebSocketAutoResponse: (pair: Pair) => void
	readonly getWebSocketAutoResponseTimestamp: (socket: Socket) => Date | null
}

/** Has the runtime answer every ping to this object. */
export const answerPings = <Socket, Pair>(state: Pinged<Socket, Pair>): void =>
	state.setWebSocketAutoResponse(new WebSocketRequestResponsePair<Pair>(MACHINE_PING, MACHINE_PONG))

/** When this line last pinged. Null for one that never has: its connector is from before pings. */
export const lastPing = <Socket, Pair>(
	state: Pinged<Socket, Pair>,
	socket: Socket,
): number | null => state.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? null

/** How long a line that pings may be silent: three of its pings (PING_EVERY in the connector). */
export const SILENT_AFTER = 90_000

/** Whether a line has gone with nobody told. One that never pinged is not judged by it. */
export const isSilent = (pinged: number | null, now: number): boolean =>
	pinged !== null && now - pinged > SILENT_AFTER
