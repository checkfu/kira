import { Trial } from "./PresentChoices.ts"
import { CONTROL_TAGS } from "@kira/board/Control"
import { Run } from "@kira/board/Runs"
import type { Part, Rich } from "@kira/board/Runs"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { PenPoint } from "./Pen.ts"

// What a design's canvas is being used for, as one state: looked at and arranged (Idle), a
// text's words typed, a path drawn with the pen, a drawing's points moved, its frames
// presented, or one of them played in place. Only one at a time: what happens to the one left when another starts is decided
// here, in `leaving`.

/** A box across and down, in pixels. */
const Span = Schema.Struct({
	x: Schema.Finite,
	y: Schema.Finite,
	width: Schema.Finite,
	height: Schema.Finite,
})

/** The path the pen is drawing, in the canvas's pixels. */
export const Pen = Schema.Struct({
	points: Schema.Array(PenPoint),
	/** the frame its first point was put in, and where that frame's inside starts */
	frame: Schema.NullOr(Schema.Struct({ id: Schema.String, x: Schema.Finite, y: Schema.Finite })),
	/** where the pointer is, with its button up; null off the stage */
	at: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
	held: Schema.Boolean,
	/**
	 * the drawing it goes on with, from one of its ends, and where that lay in the canvas's
	 * pixels when it was taken up; none for a path of its own
	 */
	onto: Schema.optional(
		Schema.Struct({
			layer: Schema.String,
			box: Span,
			lie: Schema.Struct({ width: Schema.Finite, height: Schema.Finite, turn: Schema.Finite }),
		}),
	),
})
export type Pen = typeof Pen.Type

/** What is drawn by dragging out its box: a frame, a rectangle or an ellipse, or a control. */
export const Shape = Schema.Literals(["frame", "box", "ellipse", "text", "shader", ...CONTROL_TAGS])
export type Shape = typeof Shape.Type

/** The drawing whose points are being moved, in its own units. */
export const Points = Schema.Struct({
	layer: Schema.String,
	closed: Schema.Boolean,
	points: Schema.Array(PenPoint),
	/** the point being carried, and where it was when pressed */
	held: Schema.NullOr(
		Schema.Struct({
			index: Schema.Int,
			from: PenPoint,
			/** the handle of it pulled; none when the point itself is carried */
			side: Schema.optional(Schema.Literals(["in", "out"])),
		}),
	),
	/** the point last pressed: the one a delete takes away */
	current: Schema.NullOr(Schema.Int),
})
export type Points = typeof Points.Type

/** A place picked to comment on: a layer, or with none a point of a page, in the page's pixels. */
export const CommentAt = Schema.Struct({
	layer: Schema.NullOr(Schema.String),
	/** what is there, in words: the layer's, the frame's, or the page's name */
	quote: Schema.String,
	page: Schema.String,
	x: Schema.Finite,
	y: Schema.Finite,
})
export type CommentAt = typeof CommentAt.Type

export const Mode = UiSchema.TaggedEnum({
	Idle: {},
	/**
	 * the text whose words are being typed on the canvas. `words`: what it holds as typed, until a
	 * pause in the typing keeps them (see KEEP_TYPED_AFTER). `shows`: the words it was drawn with,
	 * once some typed were kept: the board's words change under the caret then, and the text goes
	 * on drawing these, so the words and the caret stay the typist's own
	 */
	Typing: {
		layer: Schema.String,
		words: Schema.optional(Schema.String),
		/** how parts of `words` are drawn, and how those of `shows` were (Runs.ts) */
		runs: Schema.optional(Schema.Array(Run)),
		shows: Schema.optional(Schema.String),
		showsRuns: Schema.optional(Schema.Array(Run)),
		/** the part of its words picked, in letters; none while only the caret is in it */
		part: Schema.optional(Schema.Struct({ from: Schema.Int, to: Schema.Int })),
		/** where it was double-clicked, on the screen: its caret goes there, not round all its words */
		at: Schema.optional(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
	},
	/**
	 * a text just added whose words were ended (Escape) before the board had made it: once made it
	 * takes the words typed for it and is not opened
	 */
	Ending: { layer: Schema.String },
	Drawing: { pen: Pen },
	/** the hand is picked: a drag on the canvas carries the view, until another tool is */
	Panning: {},
	/** the comment tool is in hand; `at`: the place picked, whose comment is being written */
	Commenting: { at: Schema.NullOr(CommentAt) },
	/** a few words are being said at the pointer, as typed so far: see CursorChat.ts */
	Saying: { words: Schema.String },
	/** a shape's tool is in hand: the next drag on the canvas draws it, the next click adds it */
	Armed: { shape: Shape },
	/** that drag, under way: the box it spans so far, in the stage's pixels */
	Shaping: { shape: Shape, box: Span },
	Editing: { points: Points },
	/**
	 * The frame of the page shown being presented, by its place among them, and the frames links
	 * went to, the one shown last: Escape goes back one.
	 */
	Presenting: {
		trial: Schema.optional(Trial),
		/** the set of token values its frames are shown in, in place of their own */
		mode: Schema.optional(Schema.String),
		/** how wide its frames are shown, in place of their own width */
		width: Schema.optional(Schema.Finite),
		at: Schema.Int,
		trail: Schema.Array(Schema.String),
	},
	/**
	 * A frame on the canvas used where it stands: its states, links and controls are live, and no
	 * press or key edits. `trail`: the frames links were followed from, the last one gone back to first
	 */
	Playing: {
		frame: Schema.String,
		trail: Schema.Array(Schema.String),
		/** it was come to by a link or by Back, and has yet to be brought in view */
		arriving: Schema.Boolean,
	},
})
export type Mode = typeof Mode.Type

/** The mode once a frame is no longer played: Idle, unless none was. */
export const playEnded = (mode: Mode): Mode => (mode._tag === "Playing" ? Mode.Idle() : mode)

/** A pen freshly taken up. */
export const NEW_PEN: Pen = { points: [], frame: null, at: null, held: false }

export const typingOf = (mode: Mode): string | null =>
	mode._tag === "Typing" || mode._tag === "Ending" ? mode.layer : null
export const penOf = (mode: Mode): Pen | null => (mode._tag === "Drawing" ? mode.pen : null)
export const pointsOf = (mode: Mode): Points | null =>
	mode._tag === "Editing" ? mode.points : null
export const presentingOf = (mode: Mode) => (mode._tag === "Presenting" ? mode : null)
export const playingOf = (mode: Mode) => (mode._tag === "Playing" ? mode : null)

/**
 * What becomes of the mode being left when another starts, or when it is ended from outside:
 * - a path the pen has two points of or more is kept as a drawing, as Enter keeps it;
 * - everything else is let go. Typed words are kept each time typing pauses, and by the text's
 *   own field when it loses the pointer; a drawing's points are written each time one is let
 *   go; a presentation holds nothing to keep.
 */
export const leaving = (mode: Mode): "keep-path" | "nothing" =>
	mode._tag === "Drawing" && mode.pen.points.length >= 2 ? "keep-path" : "nothing"

/** The mode once the typing of `layer` ends: Idle, unless something else has started since. */
export const typed = (mode: Mode, layer: string): Mode =>
	(mode._tag === "Typing" || mode._tag === "Ending") && mode.layer === layer ? Mode.Idle() : mode

/** The mode once the text `layer` being typed holds `words`; unchanged when it is not typed. */
export const wordsTyped = (
	mode: Mode,
	layer: string,
	words: string,
	runs?: ReadonlyArray<Run>,
): Mode =>
	mode._tag === "Typing" && mode.layer === layer ? Mode.Typing({ ...mode, words, runs }) : mode

/** The mode once part of the words in the text `layer` is picked; unchanged when it is not typed. */
export const partPicked = (mode: Mode, layer: string, part: Part): Mode =>
	mode._tag === "Typing" && mode.layer === layer
		? Mode.Typing({ ...mode, part: part.from < part.to ? part : undefined })
		: mode

/**
 * The mode once the words typed in `layer` are kept: it holds none waiting, and draws `shows`
 * from then on, unless it drew some already.
 */
export const wordsKept = (mode: Mode, layer: string, shows: Rich | undefined): Mode =>
	mode._tag === "Typing" && mode.layer === layer
		? Mode.Typing({
				layer,
				...(mode.shows === undefined
					? { shows: shows?.content, showsRuns: shows?.runs }
					: { shows: mode.shows, showsRuns: mode.showsRuns }),
				at: mode.at,
				part: mode.part,
			})
		: mode

/** The shape whose tool is in hand, being dragged out or not; null when none is. */
export const armedOf = (mode: Mode): Shape | null =>
	mode._tag === "Armed" || mode._tag === "Shaping" ? mode.shape : null

/** The mode once a shape's, the hand's or the comment's tool is put down: Idle, unless none was in hand. */
export const disarmed = (mode: Mode): Mode =>
	armedOf(mode) === null && mode._tag !== "Panning" && mode._tag !== "Commenting"
		? mode
		: Mode.Idle()

/** Whether a tool other than the pointer is in hand. */
export const inHand = (mode: Mode): boolean => mode._tag === "Drawing" || disarmed(mode) !== mode

/** The mode once the pen is put away: Idle, unless it was not the pen's. */
export const penAway = (mode: Mode): Mode => (mode._tag === "Drawing" ? Mode.Idle() : mode)

/** The mode once a drawing's points are closed: Idle, unless they were not open. */
export const pointsClosed = (mode: Mode): Mode => (mode._tag === "Editing" ? Mode.Idle() : mode)

/** The mode once the presentation ends: Idle, unless nothing was presented. */
export const presented = (mode: Mode): Mode => (mode._tag === "Presenting" ? Mode.Idle() : mode)
