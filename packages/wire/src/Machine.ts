import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

/**
 * What passes between Kira and a person's machine, and between Kira and a
 * page showing a terminal.
 *
 * A machine holds one line to Kira. Every terminal a page is showing is a
 * view on that line, named by a number Kira makes up. Words about a view
 * are JSON text; a terminal's bytes are binary, the view's number first.
 * A page's line carries one view, so its bytes go bare.
 *
 * Nothing typed or shown in a terminal is kept by Kira: it is passed on and
 * forgotten.
 */

/** The header that names the machine a request comes from. Only a gate sets it. */
export const MACHINE_HEADER = "x-kira-machine"

/** The header that carries what the machine called itself when it signed in, URI-encoded. */
export const MACHINE_NAME_HEADER = "x-kira-machine-name"

/** The WebSocket subprotocol a machine's line speaks. Its token follows it in the same header. */
export const MACHINE_PROTOCOL = "kira-machine"

/**
 * A machine's token as a subprotocol: a WebSocket cannot carry a header
 * from every runtime, and a subprotocol's letters are few, so the token is
 * spelled in them.
 */
export const tokenProtocol = (token: string) =>
	`token.${btoa(token).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")}`

/** The token a subprotocol spells, if it spells one. */
export const protocolToken = (protocol: string): string | undefined => {
	if (!/^token\.[A-Za-z0-9_-]+$/u.test(protocol)) {
		return undefined
	}
	return atob(protocol.slice("token.".length).replaceAll("-", "+").replaceAll("_", "/"))
}

const Cells = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1000 }))

/** A terminal's size, in character cells. */
export const Size = Schema.Struct({ cols: Cells, rows: Cells })
export type Size = typeof Size.Type

const View = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 0xff_ff_ff_ff }))

/** Kira to a machine. */
export const ToMachine = Schema.Union([
	/** A page wants this terminal. Without `steer` the machine only shows it: no keys, no resizing. */
	Schema.TaggedStruct("open", {
		view: View,
		terminal: Schema.String,
		steer: Schema.Boolean,
		cols: Cells,
		rows: Cells,
	}),
	Schema.TaggedStruct("resize", { view: View, cols: Cells, rows: Cells }),
	Schema.TaggedStruct("close", { view: View }),
	/** The board has something new for this machine: read its sessions again. */
	Schema.TaggedStruct("poke", {}),
])
export type ToMachine = typeof ToMachine.Type

/** A machine to Kira. */
export const FromMachine = Schema.Union([
	/** The terminal's own size, so a page that only watches can draw it as it is. */
	Schema.TaggedStruct("sized", { view: View, cols: Cells, rows: Cells }),
	/** The view is over: the terminal ended, or the machine would not show it. */
	Schema.TaggedStruct("closed", { view: View, reason: Schema.String }),
])
export type FromMachine = typeof FromMachine.Type

/** A page to Kira: the size it draws at. The first one opens the view. */
export const FromPage = Schema.TaggedStruct("size", { cols: Cells, rows: Cells })
export type FromPage = typeof FromPage.Type

/** Kira to a page. */
export const ToPage = Schema.Union([
	/** Whether the machine is reachable, and whether this page may type. */
	Schema.TaggedStruct("state", { online: Schema.Boolean, steer: Schema.Boolean }),
	Schema.TaggedStruct("sized", { cols: Cells, rows: Cells }),
	Schema.TaggedStruct("ended", { reason: Schema.String }),
])
export type ToPage = typeof ToPage.Type

const reader =
	<S extends Schema.Top & { readonly DecodingServices: never }>(schema: S) =>
	(text: string): S["Type"] | undefined =>
		Option.getOrUndefined(Schema.decodeOption(Schema.fromJsonString(schema))(text))

export const readToMachine = reader(ToMachine)
export const readFromMachine = reader(FromMachine)
export const readFromPage = reader(FromPage)
export const readToPage = reader(ToPage)

/** The most a page may send in one message of keys. A paste is cut into several. */
export const MAX_KEYS = 64 * 1024

/** A view's bytes on a machine's line: the view's number, little-endian, then the bytes. */
export const packView = (view: number, bytes: Uint8Array): Uint8Array => {
	const packed = new Uint8Array(4 + bytes.length)
	new DataView(packed.buffer).setUint32(0, view, true)
	packed.set(bytes, 4)
	return packed
}

/** The view and bytes of a binary message on a machine's line, if it is long enough to name one. */
export const unpackView = (
	packed: Uint8Array,
): { readonly view: number; readonly bytes: Uint8Array } | undefined =>
	packed.length < 4
		? undefined
		: {
				view: new DataView(packed.buffer, packed.byteOffset, packed.byteLength).getUint32(0, true),
				bytes: packed.subarray(4),
			}
