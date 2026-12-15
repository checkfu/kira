import { FilePatch } from "@kira/board/MachineWords"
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
 * forgotten. The same holds for a changed file its session's person asks to
 * read: the machine answers on the line, and Kira passes the answer on.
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
/** The number Kira gives one question to a machine, so its answer is known for it. */
const Ask = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 0xff_ff_ff_ff }))

/** The most one message to an agent may hold, in characters. */
export const SAID_MOST = 100_000

/** The most pictures one message to an agent may have. */
export const SAID_PICTURES_MOST = 8

/** A picture sent to an agent: what kind of file it is, and its bytes in base64. */
export const SaidPicture = Schema.Struct({
	kind: Schema.Literals(["png", "jpg", "gif", "webp"]),
	data: Schema.String,
})
export type SaidPicture = typeof SaidPicture.Type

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
	/**
	 * A session's person asks to read one file its work changed. A machine built before this
	 * reads no such word and answers nothing: Kira waits a little, then says to update it.
	 */
	Schema.TaggedStruct("patch", {
		ask: Ask,
		session: Schema.String.check(Schema.isMaxLength(200)),
		path: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024)),
	}),
	/**
	 * A session's owner stops what its agent is doing, as its stop key does. A machine built
	 * before this answers nothing, as with `patch`. That a session is to end is not said here: it
	 * is on the session as its machine reads it, so one that was away reads it too.
	 */
	Schema.TaggedStruct("stop", { ask: Ask, session: Schema.String.check(Schema.isMaxLength(200)) }),
	/**
	 * A session's owner says something to its agent: typed into its terminal now, or turned away. The
	 * machine holds nothing. `steer` types it at work or at rest; `rest`, and none, only to an agent
	 * at rest, and is answered `busy` otherwise. Sent only to a machine that has said it can
	 * `checks_program`.
	 */
	Schema.TaggedStruct("say", {
		ask: Ask,
		session: Schema.String.check(Schema.isMaxLength(200)),
		/** empty when only pictures were sent */
		text: Schema.String.check(Schema.isMaxLength(SAID_MOST)),
		mode: Schema.optionalKey(Schema.Literals(["steer", "rest"])),
		/** its name where it may be sent again: the machine types one name once. Read only with a `mode` */
		id: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(200))),
		/**
		 * It waited, and goes with nobody pressing Send: only to the agent Kira knows of, and answered
		 * `no_terminal` when another program runs there. A machine built before this does not read it.
		 */
		byItself: Schema.optionalKey(Schema.Literal(true)),
		/** kept as files of the session's own on the machine, whose paths go in after the words */
		pictures: Schema.optionalKey(
			Schema.Array(SaidPicture).check(Schema.isMaxLength(SAID_PICTURES_MOST)),
		),
	}),
])
export type ToMachine = typeof ToMachine.Type

/**
 * What stopping an agent came to, as the machine saw it: it left its work; its program ended; it
 * was still at work when the machine stopped looking; its program does not say how it stands; or
 * the session has no terminal there.
 */
export const StopOutcome = Schema.Literals([
	"stopped",
	"exited",
	"still_working",
	"unknown",
	"no_terminal",
])
export type StopOutcome = typeof StopOutcome.Type

/**
 * What saying something to an agent came to: it was typed in to one at rest; it was typed in to one
 * at work; it is held on the machine until the
 * agent comes to rest, by one built before modes; the agent works, and nothing is held; the agent waits on an answer, which a message must not give by accident; too
 * many are held already; the session has no terminal there; or it could not be typed.
 */
export const SayOutcome = Schema.Literals([
	"sent",
	"steered",
	"queued",
	"busy",
	"asks",
	"full",
	"no_terminal",
	"failed",
])
export type SayOutcome = typeof SayOutcome.Type

/**
 * What a connector says it can do: before it types words, it checks that the program in the terminal
 * is the session's agent, and not the shell that is brought back when the agent is lost.
 */
export const CHECKS_PROGRAM = "checks_program"

/** A machine to Kira. */
export const FromMachine = Schema.Union([
	/**
	 * The first thing on its line: what this connector can do. One built before this says nothing,
	 * and is handed no words (see `say`). A word Kira does not know is let be.
	 */
	Schema.TaggedStruct("hello", { can: Schema.Array(Schema.String) }),
	/** The terminal's own size, so a page that only watches can draw it as it is. */
	Schema.TaggedStruct("sized", { view: View, cols: Cells, rows: Cells }),
	/** The view is over: the terminal ended, or the machine would not show it. */
	Schema.TaggedStruct("closed", { view: View, reason: Schema.String }),
	/** The file a `patch` asked for, as the machine read it just now. */
	Schema.TaggedStruct("patched", { ask: Ask, patch: FilePatch }),
	/** What a `stop` came to. */
	Schema.TaggedStruct("stopped", { ask: Ask, outcome: StopOutcome }),
	/** What a `say` came to. */
	Schema.TaggedStruct("said", { ask: Ask, outcome: SayOutcome }),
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
