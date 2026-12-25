import { lookingSource } from "../Looking.ts"
import { ownKeysQuery } from "../OwnKeysHere.ts"
import { STATES } from "@kira/board/States"
import { Labelling } from "./LabelVersion.ts"
import { Html } from "effect/ui/html"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { Schema } from "effect"
import { Mode } from "./Mode.ts"
import { BORDER_SIDES } from "./InspectorBorder.ts"
import { SIDE_TABS } from "./SidePanel.ts"
import { Box, Lie, GuideLine } from "./StageTypes.ts"
import { Spot, Holding } from "./Flow.ts"
import { Began, Sized } from "./Resize.ts"
import { Run } from "@kira/board/Runs"
import { Camera } from "../ui/uicontext/components/canvas/Camera.ts"
import { Places } from "./ViewKept.ts"
import { Side } from "./Side.ts"
import { SideLevel } from "./SideLevel.ts"
import { Naming, NAME_SHOWN } from "./FileTitle.ts"
import { Framing } from "./DesignPageRead.ts"
import { TabPoint, DesignPageMessage } from "./DesignPageMessages.ts"
import { LayerTold } from "@kira/board/Designs"
import { Drag } from "./Drag.ts"
import { ContextMenuState } from "../ui/uicontext/components/ContextMenu.ts"
import { AtWork } from "./AtWork.ts"
import { Panels } from "./Panels.ts"
import { Following } from "./Follow.ts"
import { PixelChoice } from "./Pixels.ts"
import { ExportSetting, Format } from "./ExportSettings.ts"
import { Steps, stepsAtRest } from "./Steps.ts"
import { saidEnded } from "./CursorChat.ts"
import { DocGet, Projects, Canvas, CanvasVersions, GetMe, People, Bots, Thread } from "../Kira.ts"

export const NOT_DRAGGED = {
	resizing: null,
	tint: null,
	recolor: null,
	written: null,
	coming: [],
} as const

/** The design page: what it holds, hears and asks for. What it does is DesignPage.ts's. */
export const DesignPageSpec = Html.component({
	name: "DesignPage",
	reads: { locale: localeSource, looking: lookingSource },
	props: Schema.Struct({
		id: Schema.String,
		/** a link's page and layer: shown and picked as the file opens */
		page: Schema.optional(Schema.NullOr(Schema.String)),
		layer: Schema.optional(Schema.NullOr(Schema.String)),
		/**
		 * The page draws the app's frame around itself, so its side is in the sidebar's column: the
		 * app passes the frame's rail and the list of designs in the slots. Left out, the page is
		 * alone and its side is beside its canvas.
		 */
		framed: Schema.optional(Schema.Boolean),
	}),
	slots: ["rail", "list"],
	model: Schema.Struct({
		/** the page shown; null until one is picked: the first */
		page: Schema.NullOr(Schema.String),
		selected: Schema.NullOr(Schema.String),
		/** the other layers picked with shift, while `with` is the one selected */
		also: Schema.Struct({
			with: Schema.NullOr(Schema.String),
			layers: Schema.Array(Schema.String),
		}),
		/** what the canvas is being used for: typing, the pen, a drawing's points, presenting */
		mode: Mode,
		/** the color property of the selected layer whose picker is open */
		picking: Schema.NullOr(Schema.String),
		/** the inspector's fields over a box's sides shown as a field for each side, by label */
		eachSide: Schema.optional(Schema.Array(Schema.String)),
		/** the state the picked layer is shown in, and styled for: see LayerStates.ts */
		showing: Schema.optional(
			Schema.NullOr(Schema.Struct({ layer: Schema.String, state: Schema.Literals(STATES) })),
		),
		/** the layer last picked, whose row the list goes to, and how many were before it */
		rowTo: Schema.optional(Schema.Struct({ layer: Schema.String, count: Schema.Int })),
		/** the width the picked layer's top frame is shown at, and styled for: see LayerWidths.ts */
		widths: Schema.optional(
			Schema.NullOr(
				Schema.Struct({
					frame: Schema.String,
					width: Schema.Finite,
					from: Schema.optional(Schema.String),
				}),
			),
		),
		/** the side a layer's border is being changed on; every other layer is at all of them */
		borderSide: Schema.optional(
			Schema.Struct({ layer: Schema.String, side: Schema.Literals(BORDER_SIDES) }),
		),
		/** whether the side's list of versions is open */
		comparing: Schema.optional(Schema.Struct({ mark: Schema.Int, shown: Schema.Int })),
		versionsOpen: Schema.optional(Schema.Boolean),
		/** only the versions with a label are listed */
		labelledOnly: Schema.optional(Schema.Boolean),
		/** the version a label is being asked for */
		labelling: Schema.optional(Labelling),
		/** whether a page's address is being asked for, to import it */
		importingWeb: Schema.optional(Schema.Boolean),
		/** the variant being edited of a picked component: the choice prop and the option, by id;
		 * left out, the base is edited */
		editing: Schema.optional(
			Schema.Struct({
				component: Schema.String,
				prop: Schema.String,
				option: Schema.String,
			}),
		),
		// the words typed to find a layer by its name
		find: Schema.optional(Schema.String),
		// the words typed to find a component of the design by its name
		componentFind: Schema.optional(Schema.String),
		/** what the sidebar's column holds: the design's own pages and layers, or the list of designs; Inside when left out */
		level: Schema.optional(SideLevel),
		/** what is shown beside the canvas: the pages and layers, until the theme is asked for */
		sideTab: Schema.optional(Schema.Literals(SIDE_TABS)),
		/** the names given to tokens and text styles here, which the canvas may not have answered with yet */
		given: Schema.optional(Schema.Array(Schema.String)),
		/** what is looked for in the theme */
		themeQuery: Schema.optional(Schema.String),
		/** the mode whose values the theme shows and sets, the default ones when none */
		themeMode: Schema.optional(Schema.NullOr(Schema.String)),
		/** the token whose description is being written, though it has none yet */
		describing: Schema.optional(Schema.NullOr(Schema.String)),
		/** the row ↑ or ↓ last went to in the layers list: focus is on it */
		stepped: Schema.optional(Schema.NullOr(Schema.String)),
		/**
		 * A color being dragged in the picker: shown on the canvas without being kept, for as
		 * long as the layer still holds `was`. The release keeps it as one change.
		 */
		tint: Schema.NullOr(
			Schema.Struct({
				layer: Schema.String,
				props: Schema.Array(Schema.String),
				value: Schema.String,
				was: Schema.String,
			}),
		),
		/** a color of the selection being changed to another: shown everywhere it is used until kept */
		recolor: Schema.optional(
			Schema.NullOr(Schema.Struct({ from: Schema.String, to: Schema.String })),
		),
		/** where the selected layer is drawn on the stage, as the stage measured it */
		box: Schema.NullOr(Box),
		/** how it lies in that box: its own size before any turn, and its turn in all */
		lie: Schema.NullOr(Lie),
		/** what the selected layer is drawn with, for the properties the inspector shows */
		computed: Schema.Record(Schema.String, Schema.String),
		/** where the layers picked beside the selected one are drawn, in the stage's pixels */
		alsoBoxes: Schema.Array(Schema.Struct({ layer: Schema.String, box: Box })),
		/** where each layer picked is in the frame that holds it, for it to leave the flow or join it */
		spots: Schema.Array(Spot),
		/** where what the selected frame holds is in it, for it to start or stop laying it out */
		within: Schema.optional(Schema.NullOr(Holding)),
		/** where the page's only frame is drawn while nothing is picked: what saving the page is sized by */
		loneBox: Schema.optional(Schema.NullOr(Box)),
		/** where the frame whose layout guides are shown is drawn */
		guidedBox: Schema.optional(Schema.NullOr(Box)),
		/** the layout guides are hidden: not drawn, and not met by what is carried */
		guidesHidden: Schema.optional(Schema.Boolean),
		/** whether the rulers are drawn along the stage's top and left edges */
		rulers: Schema.optional(Schema.Boolean),
		/** the guide being dragged: where it stood (none for a new one), and where it is now (none over a ruler) */
		guiding: Schema.optional(
			Schema.NullOr(
				Schema.Struct({
					axis: Schema.Literals(["x", "y"]),
					was: Schema.NullOr(Schema.Finite),
					at: Schema.NullOr(Schema.Finite),
				}),
			),
		),
		/**
		 * What is being sized by a handle, or was last: how each layer was when it began, and what
		 * each is drawn with without being kept, for as long as it still holds what it held then.
		 */
		resizing: Schema.optional(
			Schema.NullOr(Schema.Struct({ began: Schema.Array(Began), sized: Schema.Array(Sized) })),
		),
		/**
		 * A text's words typed on the canvas and kept, closed or paused on: drawn without waiting for
		 * the board, for as long as the layer still holds `was`.
		 */
		written: Schema.optional(
			Schema.NullOr(
				Schema.Struct({
					layer: Schema.String,
					content: Schema.String,
					runs: Schema.optional(Schema.Array(Run)),
					was: Schema.String,
					wasRuns: Schema.optional(Schema.Array(Run)),
				}),
			),
		),
		camera: Camera,
		/** where this person last looked on each page, as this browser kept it: unset until it has been read */
		places: Schema.optional(Places),
		/** the camera the page was brought in to, or where it was put back: not a place of its person's */
		fitted: Schema.optional(Camera),
		/** who has this design open, this person among them */
		here: Schema.Array(Schema.String),
		/** what is beside the canvas: the inspector, or the comments and the one open */
		side: Side,
		/** where the layers with open comments were last measured on the stage */
		pins: Schema.Array(Schema.Struct({ layer: Schema.String, x: Schema.Finite, y: Schema.Finite })),
		/** a layer's styles, copied to be put on others */
		copiedStyles: Schema.NullOr(Schema.Record(Schema.String, Schema.String)),
		/** the words being typed in the inspector for a text, kept until they are written */
		typing: Schema.optional(
			Schema.NullOr(Schema.Struct({ layer: Schema.String, words: Schema.String })),
		),
		/** the layer whose row is open to rename it */
		renaming: Schema.NullOr(Schema.String),
		/** the frames folded in the list of layers; none when left out */
		folded: Schema.optional(Schema.Array(Schema.String)),
		/** the page whose name is being typed over in the list of pages */
		renamingPage: Schema.optional(Schema.NullOr(Schema.String)),
		/** the design's name in the header: shown, or being typed in its place */
		naming: Schema.optional(Naming),
		/** whether the view still owes what is drawn a framing */
		framing: Framing,
		/** how large the stage is and where everything drawn is, as the stage measured it */
		view: Schema.NullOr(
			Schema.Struct({
				width: Schema.Finite,
				height: Schema.Finite,
				all: Schema.NullOr(Box),
				/** the page's first frame: what a phone opens on */
				first: Schema.optional(Schema.NullOr(Box)),
			}),
		),
		/** where a layer being dragged would go, as the stage marked it */
		drop: Schema.NullOr(Box),
		/** where each of the others' tabs points on this design */
		points: Schema.Array(TabPoint),
		/** where this page last said it points on the canvas, to say it again with a gesture */
		aim: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
		/** the frame the pointer is over on the canvas, where a layer added by its tool goes */
		over: Schema.optional(Schema.NullOr(Schema.String)),
		/** how many layers this page has made in a frame of their own, to name each anew */
		made: Schema.optional(Schema.Finite),
		/**
		 * The random part of every id this page makes, so no other page makes the same: see
		 * `PickMint`. Until it is picked, and in a page an older build saved, the canvas's seq
		 * stands in for it.
		 */
		mint: Schema.optional(Schema.String),
		/**
		 * The layers this page asked the board to add whose answer it has not heard: the next add
		 * goes by them as by the canvas read, so a frame added and a text added at once go
		 * together. Each leaves with its add's answer, heard once the canvas is read again; all
		 * leave on a refusal, an undo or a redo, a version brought back, and a reload.
		 */
		coming: Schema.optional(Schema.Array(LayerTold)),
		/** what this page is dragging on the canvas, and what the others are told of it */
		drag: Drag,
		/** the layer pointed at, on the canvas or in the list */
		hovered: Schema.optional(Schema.NullOr(Schema.String)),
		/** the frame a key went to, to be brought into view once it is measured where it is drawn */
		seeking: Schema.optional(Schema.NullOr(Schema.String)),
		/** the layers listed to pick one from, and the list's own state: see LayerChoice.ts */
		choice: Schema.optional(
			Schema.Struct({ menu: ContextMenuState, under: Schema.Array(Schema.String) }),
		),
		/** whether a press picks the deepest layer, always: see Reach.ts */
		deep: Schema.optional(Schema.Boolean),
		/** the bots at work here now: see AtWork.ts */
		atWork: Schema.optional(Schema.Array(AtWork)),
		/** whether they are shown without motion, as this person chose */
		calm: Schema.optional(Schema.Boolean),
		/** the comments' pins are put out of the way, as this person asked: shown when left out */
		pinsHidden: Schema.optional(Schema.Boolean),
		/** the others' pointers are put out of the way, as this person asked: shown when left out */
		pointersHidden: Schema.optional(Schema.Boolean),
		/** what stands around the canvas: all of it when left out */
		panels: Schema.optional(Panels),
		/** whom this page follows, and where they led it: see Follow.ts */
		following: Schema.optional(Schema.NullOr(Following)),
		/** a digit alone zooms and does not set opacity, as this person chose */
		digits: Schema.optional(Schema.Boolean),
		/** how far an arrow with shift goes, once read, and whether that is being set */
		farNudge: Schema.optional(Schema.Finite),
		nudging: Schema.optional(Schema.Boolean),
		/** of the pixel grid and snapping to pixels, those this person turned off */
		pixelsOff: Schema.optional(Schema.Array(PixelChoice)),
		/** the size a click with the frame tool makes: the one last picked in this browser */
		preset: Schema.optional(Schema.String),
		/** unsaved export choices override a layer’s saved settings while this page is open */
		exports: Schema.optional(Schema.Record(Schema.String, Schema.Array(ExportSetting))),
		/** the formats this browser writes beside those all do; none until it has said */
		formats: Schema.optional(Schema.Array(Format)),
		/** the box being drawn on the empty canvas to pick frames, in the stage's pixels */
		marquee: Schema.NullOr(Box),
		/** where the layer being carried snapped, in the stage's pixels */
		guides: Schema.Array(GuideLine),
		/** the distances shown while alt is held over a layer, in the stage's pixels */
		measures: Schema.Array(Schema.Struct({ ...GuideLine.fields, label: Schema.String })),
		error: Schema.NullOr(Schema.String),
		/** how many typed colors were turned away: the color fields are made anew by each */
		refusals: Schema.optional(Schema.Finite),
		/** stopping a component with instances is asked about first: the dialog is open, for this one */
		stopComponent: Schema.optional(Schema.String),
		/**
		 * How a stacking frame places its layers, said on the canvas: being said until the next
		 * press, or said already on this visit. Absent until it is first said. A layer added says
		 * it once a visit; one carried that stays where it was says it every time
		 */
		stacking: Schema.optional(Schema.Literals(["saying", "said"])),
		/** the lines ⌘Z and ⌘⇧Z go by on this visit: see Steps.ts */
		steps: Steps,
		/**
		 * The last step that said nothing on the screen, for a screen reader: the canvas showed it,
		 * which someone not looking at the canvas does not see. Its count makes each one new.
		 */
		said: Schema.Struct({ words: Schema.String, count: Schema.Int }),
		/**
		 * What was typed while a text just added waited for the board to make it: no key acts on
		 * the canvas meanwhile, and the text takes the words itself as it opens. See WordsAhead.ts.
		 */
		held: Schema.String,
		/** how many clicks and double clicks for a text came to none: the stage gives the keys back */
		refused: Schema.optional(Schema.Int),
	}),
	message: DesignPageMessage,
	// Back, forward and a reload start no call again and hold no pointer: nothing is dragged,
	// no undo is on its way, and who is here is heard afresh
	restore: (model) => ({
		...model,
		...NOT_DRAGGED,
		// a text typed in opens again with the board's words, and owes none kept
		mode:
			model.mode._tag === "Presenting" || model.mode._tag === "Playing"
				? Mode.Idle()
				: model.mode._tag === "Typing"
					? Mode.Typing({ layer: model.mode.layer })
					: saidEnded(model.mode),
		following: null,
		// the name is shown, not a field without the caret
		naming: NAME_SHOWN,
		drag: Drag.None(),
		marquee: null,
		hovered: null,
		choice: undefined,
		seeking: null,
		guides: [],
		measures: [],
		here: [],
		points: [],
		aim: null,
		steps: stepsAtRest(model.steps),
	}),
	queries: {
		preferences: ownKeysQuery,
		file: { query: DocGet, args: ({ props }) => ({ id: props.id }) },
		projects: { query: Projects, args: () => ({}) },
		canvas: { query: Canvas, args: ({ props }) => ({ id: props.id }) },
		versions: { query: CanvasVersions, args: ({ props }) => ({ id: props.id }) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		thread: { query: Thread, args: ({ props }) => ({ homeType: "doc" as const, home: props.id }) },
	},
})
