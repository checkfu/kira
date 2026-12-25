import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

/**
 * An element a person points at in the app a session runs, in the words kira, the machine and the
 * page share. Everything in it is page content: the app's own scripts run in the same frame and could
 * say it as well, so it is checked here, goes only to where its person can read it, and is sent by
 * nobody but them.
 */

/** The most of an element's HTML that is taken. */
export const PICKED_HTML_MOST = 4096

const text = (most: number) => Schema.String.check(Schema.isMaxLength(most))

export const Picked = Schema.Struct({
	/** where it is in its page, as CSS finds it */
	selector: text(1000),
	tag: text(100),
	/** without what was typed or chosen in it, and without hidden and password fields */
	html: text(PICKED_HTML_MOST),
	text: text(1000),
	/** how it looks: a property and its value, as the browser worked it out */
	styles: Schema.Array(Schema.Tuple([text(40), text(300)])).check(Schema.isMaxLength(20)),
	/** the file and line it was made in, where the app's framework says so in development */
	source: Schema.NullOr(text(500)),
	/** the page's path */
	path: text(2000),
})
export type Picked = typeof Picked.Type

/** What the picker says to the page around its frame: an element, or none, for one who thought again. */
export const PickPost = Schema.Struct({
	kira: Schema.Literal("picked"),
	/** the one the machine gave out for this one time */
	token: text(100),
	picked: Schema.NullOr(Picked),
})
export type PickPost = typeof PickPost.Type

/** What the machine is asked for: its app once more, at an address of its own, with the picker in it. */
export const PickWant = Schema.Struct({
	run: text(200),
	port: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65_535 })),
	/** kira's page: the one origin the picker says anything to */
	to: text(300).check(Schema.isPattern(/^https?:\/\/[^\s/"'<>\\]+$/u)),
})
export type PickWant = typeof PickWant.Type

/** Where on that computer the app is shown to pick from, and the token of that one time. */
const PickShown = Schema.TaggedStruct("Picking", {
	port: Schema.Int,
	token: text(100),
	/** kira may pass on what is asked of that port, for its person on another device */
	relayed: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})

/** What the machine answers: where, or that nothing runs there. */
export const PickTold = Schema.Union([PickShown, Schema.TaggedStruct("Gone", {})])
export type PickTold = typeof PickTold.Type

/** What kira's page asks: to pick on a port, and whether the app is shown from another device. */
export const PickAsked = Schema.Struct({
	port: Schema.Int,
	away: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})

/** What kira's page is told of it. */
export const PickOpened = Schema.TaggedStruct("Picking", {
	port: Schema.Int,
	token: text(100),
	/** the address the app is shown at through kira; null where it is that port of this computer */
	origin: Schema.NullOr(text(300)).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type PickOpened = typeof PickOpened.Type
