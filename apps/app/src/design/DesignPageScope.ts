import { refusedStep } from "./InspectorMotion.ts"
import { threadOf } from "../thread/ChannelRead.ts"
import {
	readCanvas,
	withComing,
	frameName,
	homeFor,
	STARTS,
	wrapperName,
	AROUND,
	SCREEN,
	anchors,
	REFUSED,
	tokensOf,
	comingFrameAt,
	comingOf,
	isLocked,
	alsoOf,
	holderFor,
	pageTakes,
	NO_FRAME,
	openedOn,
	framedOnView,
	zoomPivot,
	centredOn,
	PNG_COPIED,
	DETACH_TO_REARRANGE,
	LEAVE_VARIANT_EDITING,
	linkTarget,
} from "./DesignPageRead.ts"
import type { Change } from "./DesignPageRead.ts"
import type { Layer, Box } from "./StageTypes.ts"
import type { Gesture, Sizing } from "./Layers.ts"
import { wordsSaid } from "./CursorChat.ts"
import { Following, viewSaid, fitting, followedNow, ledTo } from "./Follow.ts"
import { PointAt } from "../PulseLine.ts"
import { Command } from "effect/ui"
import { DesignPageMessage } from "./DesignPageMessages.ts"
import type { TabPoint, Kind } from "./DesignPageMessages.ts"
import { saidOf, released } from "./Drag.ts"
import {
	leaving,
	Mode,
	armedOf,
	disarmed,
	wordsTyped,
	pointsClosed,
	penOf,
	penAway,
} from "./Mode.ts"
import type { FrameSize } from "./FramePresets.ts"
import { workingIn } from "./AtWork.ts"
import { arranged, FIRST_VIEW, loneFrame } from "./Stage.ts"
import { fitBounds, zoomAt, stepZoom } from "../ui/uicontext/components/canvas/Camera.ts"
import { placeBetween } from "@kira/board/Body"
import { FAR_NUDGE } from "./Nudge.ts"
import { goneOf, goneUnder } from "./GoneUnder.ts"
import type { PixelChoice } from "./Pixels.ts"
import { KeepPixels } from "./Pixels.ts"
import { atWidths, keyedAt, seenAt, triedOn, tryingOf } from "./LayerWidths.ts"
import { canvasOfLayers, drawn, instanced } from "./Components.ts"
import type { Slot } from "./Flow.ts"
import {
	byPlace,
	writtenBy,
	widened,
	sizedAs,
	pageShown,
	pageOf,
	engineCanvas,
	aloneHtml,
	topOf,
} from "./Layers.ts"
import { presetNamed, plainFrame } from "./FramePresets.ts"
import { placeIn, laysOut, movedAlong, isAbsolute, intoFlow, outOfFlow } from "./Flow.ts"
import { DRAWN_APART, TEXT_STYLE_PARTS, TEXT_STYLE_PROPS } from "@kira/board/Canvas"
import { pickedOf, restyled } from "./Picked.ts"
import type { CanvasOutcome } from "@kira/board/Designs"
import {
	failureText,
	EditCanvas,
	PasteCanvas,
	DrawInParts,
	ExportLayers,
	CopyLayerPng,
	CopyLayerSvg,
} from "../Kira.ts"
import { typedIn, divided, DrawText, marked, wordsTypedIn } from "./TextParts.ts"
import { notAColour, NOT_A_COLOUR } from "@kira/board/ColourText"
import { refusedModes, refusedToken, refusedValue } from "@kira/board/StyleValues"
import { valuesAfter } from "@kira/board/TokenKinds"
import { cleared } from "./Steps.ts"
import type { TextMark } from "./TextMarks.ts"
import { pathIn, reshaped } from "./PathEdit.ts"
import { closed, openComment, opening } from "./Side.ts"
import type { Points } from "./Mode.ts"
import { duplicatesOf } from "./Copies.ts"
import { detached, pushed, removed, resetInstance, variantEdited } from "@kira/board/InstanceEdits"
import type { VariantEdit } from "@kira/board/InstanceEdits"
import { refitted, standing } from "./Drawing.ts"
import { boxAround } from "./Resize.ts"
import type { Found, Began } from "./Resize.ts"
import { KeepFolds, openedTo } from "./Folds.ts"
import { ownerOf } from "@kira/board/Instances"
import { contextMenuClosed } from "../ui/uicontext/components/ContextMenu.ts"
import type { GivenFile } from "../kira/Messages.ts"
import { PictureSpot, picturesElsewhere, nameElsewhere } from "./Pictures.ts"
import { BringPictures } from "../kira/DesignPictures.ts"
import { mayHoldLayers, ReadLayers } from "./ReadLayers.ts"
import { FEW_WORDS, inParts } from "./InParts.ts"
import { hasSheets, ResolvePasted } from "./StyledPage.ts"
import { isCode, ReadCode } from "./ReadCode.ts"
import type { PasteWay } from "./PasteOn.ts"
import { ReadClipboard } from "./ReadClipboard.ts"
import { copiedHere, onTop, instead } from "./PasteOn.ts"
import { ToastProvider, showToast } from "../ui/uicontext/components/Toast.ts"
import { drawnPoints } from "./PenOn.ts"
import { framedDrawingOf, drawingOf } from "./Pen.ts"
import { fromHtml } from "@kira/board/CanvasHtml"
import type { Places } from "./ViewKept.ts"
import { stillOnPage, boardBox } from "./ViewKept.ts"
import type { Alignment, Spread } from "./Align.ts"
import { spread, aligned, heldByFrame, tidied, HELD_BY_FRAME, TIDY } from "./Align.ts"
import { CANVAS_OPS } from "@kira/board/Designs"
import { KEEP_PROPORTIONS, proportional } from "./Ratio.ts"
import { wrapped, addFlex, removeFlex } from "./Flex.ts"
import { combining, NOT_COMBINED } from "./Combine.ts"
import type { Operation } from "./PathOps.ts"
import { fontSources } from "@kira/board/FontFile"
import { fontsOf } from "./Fonts.ts"
import type { FontsFrom } from "../kira/DesignFonts.ts"
import { BringFonts } from "../kira/DesignFonts.ts"
import { framesOf } from "@kira/board/Looks"
import type { ExportFile } from "../kira/DesignExport.ts"
import {
	baseName,
	namedApart,
	formatsFor,
	scaleOf,
	settingsFor,
	FORMAT_NAMES,
} from "./ExportSettings.ts"
import type { Size } from "@kira/board/Alone"
import type { ExportSetting } from "./ExportSettings.ts"
import type { LinkTo } from "./LinkTo.ts"
import { CopyText, linkCopied } from "../Clipboard.ts"
import { designHref } from "../routes.ts"
import { LINK_OF } from "./LinkTo.ts"
import type { Code } from "./CopyAs.ts"
import { codeOf, CODE_COPIED, svgSaid } from "./CopyAs.ts"
import { siteOrigin } from "../SiteOrigin.ts"
import type { DesignPageSpec } from "./DesignPageSpec.ts"
import {
	hintRested,
	AROUND_HALF,
	AROUND_ROOM,
	SHAPE_HALF,
	TEXT_DRAG_LEAST,
	SCREEN_HALF,
	NONE_FOLDED,
	ONLY_COPIED_HERE,
	READ_BACK,
	TOO_MANY,
	NOT_OPEN_YET,
} from "./DesignPageParts.ts"

/** The update context of the design page: what each message's handler is given. */
type UpdateOption = Parameters<typeof DesignPageSpec.make>[0]["update"]
export type PageUpdate = Parameters<Extract<UpdateOption, (...args: Array<never>) => object>>[0]

/**
 * What a message's handler works with, read from the update context: the canvas and the layers as
 * the page holds them, who is told what the pointer does, and the steps most messages are made of.
 */
export const scopeOf = ($: PageUpdate) => {
	const canvas = readCanvas($.queries)
	// what names the next layer this page makes: its random part, and one more than it has made
	const made = ($.model.made ?? 0) + 1
	const minted = `${$.model.mint ?? canvas?.seq ?? 0}-${made}`
	/** The layers as the design keeps them: what a copy is made of. */
	const stored = canvas?.layers ?? []
	const trying = tryingOf($.model.widths, $.model.selected, stored)
	const tried = triedOn(stored, trying)
	/** The layers as they are at the width shown, to be measured, moved and restyled. */
	const layers = seenAt(tried, tokensOf(canvas))
	const selected = layers.find((layer) => layer.id === $.model.selected)
	const storedOf = (layer: Layer) => stored.find((each) => each.id === layer.id) ?? layer
	/** What is drawn: every instance as its component, at the width shown. */
	const seen = () => atWidths(drawn(tried), tokensOf(canvas))
	const parentOf = (layer: Layer | undefined) => layers.find((each) => each.id === layer?.parent)
	/**
	 * Tells the others where this page points, what it is dragging a layer to, what it shows and
	 * what is said at the pointer. Off the stage, dragging and saying nothing, it points nowhere.
	 * What is too long for the room goes unsaid; the point still goes. A view someone else leads
	 * is not told: two who follow each other would lead each other on without end.
	 */
	const tell = (
		gesture: Gesture | null,
		aim: { readonly x: number; readonly y: number } | null,
		words: string | null = wordsSaid($.model.mode),
	) => {
		const page = shownPage()
		const view =
			$.model.here.length > 1 && follows()?._tag !== "Person"
				? viewSaid($.model.camera, $.model.view)
				: undefined
		const away = aim === null && gesture === null
		// words said with the pointer off the stage are said in its middle, as they are typed there
		const middle = aim === null && words !== null ? middleShown() : null
		const at = aim ?? middle
		const point =
			page === undefined || (away && view === undefined && words === null)
				? null
				: {
						page: page.id,
						x: at === null ? null : Math.round(at.x),
						y: at === null ? null : Math.round(at.y),
						layer: away && words === null ? null : $.model.selected,
						gesture,
						...(view === undefined ? {} : { view }),
						...(words === null ? {} : { words }),
					}
		return PointAt.make({
			id: $.props.id,
			at: point === null ? null : fitting(point),
		}).pipe(Command.as(DesignPageMessage.Pointed()))
	}
	/** Who leads this page's view now, if anyone. */
	const follows = () =>
		followedNow($.model.following, {
			page: shownPage()?.id ?? null,
			camera: $.model.camera,
		})
	/** The view put where this person leads it, as their page last said; null when no one leads. */
	const led = (person: string | null, points: ReadonlyArray<typeof TabPoint.Type>) => {
		if (person === null) {
			return { following: null }
		}
		const here = { page: shownPage()?.id ?? null, camera: $.model.camera }
		const to = ledTo(points, person, $.model.view)
		// a page of theirs this one has not read yet is gone to once it is
		return to === undefined || !(canvas?.pages ?? []).some((each) => each.id === to.page)
			? { following: Following.Person({ person, ...here }) }
			: {
					following: Following.Person({ person, ...to }),
					camera: to.camera,
					page: to.page,
					...(to.page === here.page ? {} : { selected: null }),
				}
	}
	/** The page of the frame a bot works in shown, for it to be fitted there once it is measured. */
	const ledByBot = (bot: string) => {
		const here = { page: shownPage()?.id ?? null, camera: $.model.camera }
		const working = $.model.atWork?.find((each) => each.bot === bot)
		const page = (working && workingIn(working, layers)?.page) ?? here.page
		return {
			following: Following.Bot({ bot, frame: null, ...here, page }),
			...(page === here.page ? {} : { page, selected: null }),
		}
	}
	/** Tells the others a gesture ended, when one was told: the layer goes back to what it holds. */
	const untold = () => (saidOf($.model.drag) === null ? [] : [tell(null, $.model.aim)])
	/** a frame, a text or a rectangle: into the selected frame, or beside the selected layer */
	// a text just added is open to be written in: its words are picked, so the first key
	// typed takes their place, and the tools' letters are words there
	const writing = (kind: string, layer: string) =>
		kind === "text" && leaving($.model.mode) !== "keep-path" ? { mode: Mode.Typing({ layer }) } : {}
	/** a new frame straight on the page shown, picked, and brought into view when it would not be */
	const frameOnPage = (
		size: FrameSize,
		styles_: Readonly<Record<string, string>>,
		put: { readonly left?: string; readonly top?: string },
	) => {
		const page = shownPage()
		if (page === undefined) {
			return $.evolve({})
		}
		const { tops } = arranged(withComing(layers, $.model.coming ?? []), page.id)
		const fresh = `added-${minted}-frame`
		// SEEN, KIR-248: a new frame is a phone's size, 844 tall, and the person clicked
		// where they looked: its foot ran under the toolbar and off the stage. One that
		// does not fit what the stage shows is brought in whole, as far as 100%
		const fitted = () => {
			const { view, camera } = $.model
			const left = Number.parseFloat(put.left ?? "")
			const top = Number.parseFloat(put.top ?? "")
			if (view === null || Number.isNaN(left) || Number.isNaN(top)) {
				return {}
			}
			const foot = (top + size.height - camera.y) * camera.zoom
			const edge = (left + size.width - camera.x) * camera.zoom
			return foot <= view.height - 72 && edge <= view.width && top >= camera.y && left >= camera.x
				? {}
				: {
						camera: fitBounds(
							{ x: left, y: top, w: size.width, h: size.height },
							{ w: view.width, h: view.height },
							{ padding: 72, maxZoom: 1 },
						),
					}
		}
		return adding([
			{
				_tag: "AddLayer",
				layer: fresh,
				kind: "frame",
				home: { page: page.id },
				place: placeBetween(tops.at(-1)?.place ?? "", null),
				name: frameName(tops),
				styles: { ...styles_, ...put },
			},
		]).evolve({ selected: fresh, made, ...fitted() })
	}
	// what is carried, sized or drawn lands on whole pixels, unless this person would rather not
	const whole = $.model.pixelsOff?.includes("snap") !== true
	const farNudge = $.model.farNudge ?? FAR_NUDGE
	const togglePixels = (choice: PixelChoice) => {
		const off = $.model.pixelsOff ?? []
		const on = off.includes(choice)
		return $.evolve({
			pixelsOff: on ? off.filter((each) => each !== choice) : [...off, choice],
		}).run(KeepPixels.make({ choice, on }).pipe(Command.asNoop))
	}
	/** The clicks for a text that came to none, with this one. */
	const refusals = ($.model.refused ?? 0) + 1
	const addLayer = (
		kind: typeof Kind.Type,
		drawn?: {
			readonly box: Box
			readonly over: string | null
			readonly homes?:
				| ReadonlyArray<{ layer: string; x: number; y: number; slot?: Slot | null | undefined }>
				| undefined
		},
		// what else the page holds once it is added: the tool put down
		also: { readonly mode?: Mode; readonly marquee?: null } = {},
	) => {
		// it came to be only looked at with the tool in hand: the tool is put down, and the pick stays
		if (isLocked($)) {
			return $.evolve({ mode: disarmed, marquee: null })
		}
		const pages = [...(canvas?.pages ?? [])].sort(byPlace)
		const page = pages.find((each) => each.id === $.model.page) ?? pages[0]
		if (page === undefined) {
			return $.evolve({ error: NOT_OPEN_YET, refused: refusals })
		}
		// the canvas as it will be: an add still on its way is counted and gone into as if read
		const planned = withComing(layers, $.model.coming ?? [])
		const { tops, inside } = arranged(planned, page.id)
		const picked = planned.find((layer) => layer.id === $.model.selected)
		// into the frame picked, or the one under the pointer; on empty canvas, a frame of its own
		// one still on its way is not under the pointer yet: it is found by where it is put
		const onItsWay =
			drawn === undefined || homeFor(planned, undefined, drawn.over) !== undefined
				? undefined
				: comingFrameAt($.model.coming ?? [], layers, drawn.box, $.model.camera)
		const frame =
			drawn === undefined
				? homeFor(planned, picked, $.model.over ?? null)
				: (homeFor(planned, undefined, drawn.over) ?? onItsWay?.layer)
		// SEEN by a new person: a shape's tool made its shape at once, at a size and a place of
		// its own. Dragged out, it is where and as large as it was dragged; clicked, it is its
		// starting size around the click. `room` is what a frame made around it keeps about it
		const zoom = $.model.camera.zoom
		// a text is dragged out by its width alone (its height is its words'), and a press that
		// wandered a few pixels is a click: SEEN (KIR-637), a click made a box 48 px wide, and
		// its words wrapped to three lines
		const dragged =
			drawn !== undefined &&
			(kind === "text"
				? drawn.box.width >= TEXT_DRAG_LEAST
				: drawn.box.width >= 4 && drawn.box.height >= 4)
		// a shape clicked is put around the click; a text's words start where it was clicked
		const centred = !dragged && kind !== "text"
		const size =
			drawn === undefined || !dragged
				? // a text clicked grows with its words, on one line; dragged, it keeps its width and wraps
					kind === "text"
					? { width: "max-content" }
					: {}
				: {
						width: `${Math.round(drawn.box.width / zoom)}px`,
						// a text's height is its words'
						...(kind === "text"
							? {}
							: {
									height: `${Math.round(drawn.box.height / zoom)}px`,
									// and stays as drawn in a frame that has too little room
									"flex-shrink": "0",
								}),
					}
		const spot = (room: number, half: { x: number; y: number }) =>
			drawn === undefined
				? undefined
				: {
						left: `${Math.round($.model.camera.x + drawn.box.x / zoom - room - (centred ? half.x : 0))}px`,
						top: `${Math.round($.model.camera.y + drawn.box.y / zoom - room - (centred ? half.y : 0))}px`,
					}
		// SEEN by a new person: what was added on empty canvas appeared at the far top left, not
		// where they were looking. A new frame is put in the middle of what the stage shows, each
		// a step from the last so two never hide one another; unmeasured, it waits in the row
		const inView = (nth: number, half: { x: number; y: number }) => {
			const { view, camera } = $.model
			if (view === null) {
				return undefined
			}
			const step = (nth % 8) * 24
			return {
				left: `${Math.round(camera.x + view.width / 2 / camera.zoom - half.x + step)}px`,
				// one taller than what is shown starts just under the top edge, its name in view
				top: `${Math.round(camera.y + Math.max(48, view.height / 2 - half.y * camera.zoom) / camera.zoom + step)}px`,
			}
		}
		if (frame === undefined && kind !== "frame") {
			const start = STARTS[kind]
			const around = `around-${minted}`
			const fresh = `${around}-${start.kind}`
			return adding([
				{
					_tag: "AddLayer",
					layer: around,
					kind: "frame",
					home: { page: page.id },
					place: placeBetween(tops.at(-1)?.place ?? "", null),
					// a frame of its own, named as one: the shape in it keeps the name it was made with
					name: wrapperName(tops),
					// automatic: its only child is carried with it, for as long as it holds just that
					around: true,
					styles: {
						...AROUND,
						...(spot(AROUND_ROOM, SHAPE_HALF) ?? inView(tops.length, AROUND_HALF) ?? {}),
					},
				},
				{
					_tag: "AddLayer",
					layer: fresh,
					kind: start.kind,
					home: { parent: around },
					place: placeBetween("", null),
					...(start.name === "" ? {} : { name: start.name }),
					content: start.content,
					styles: { ...start.styles, ...size },
				},
			]).evolve({ selected: fresh, made, ...writing(start.kind, fresh), ...also })
		}
		if (frame === undefined) {
			// only a frame sits straight on a page. Drawn, it is plain and as large as it was drawn,
			// or as the preset last picked; added without a place, it stacks what is added to it
			// the same way
			const drew =
				drawn === undefined
					? null
					: dragged
						? {
								width: Math.round(drawn.box.width / zoom),
								height: Math.round(drawn.box.height / zoom),
							}
						: presetNamed($.model.preset)
			return frameOnPage(
				drew ?? { width: 2 * SCREEN_HALF.x, height: 2 * SCREEN_HALF.y },
				drew === null ? SCREEN : plainFrame(drew),
				spot(0, { x: 0, y: 0 }) ?? inView(tops.length, SCREEN_HALF) ?? {},
			).evolve(also)
		}
		const start = STARTS[kind]
		const fresh = `added-${minted}-${start.kind}`
		// SEEN by a new person: a shape dragged out over a frame joined the end of its stack, not
		// where it was dragged. The person said where: it is placed there by its offsets, from
		// the frame's corner, and the frame is made the origin of them. A frame that lays its
		// layers out takes it into its flow instead, at the place nearest to where it was drawn
		const home =
			drawn?.homes?.find((each) => each.layer === frame) ??
			(onItsWay === undefined ? undefined : { ...onItsWay, slot: null })
		const slot = home?.slot ?? null
		const within =
			drawn === undefined || home === undefined || slot !== null
				? {}
				: {
						position: "absolute",
						left: `${Math.round((drawn.box.x - home.x) / zoom - (centred ? SHAPE_HALF.x : 0))}px`,
						top: `${Math.round((drawn.box.y - home.y) / zoom - (centred ? SHAPE_HALF.y : 0))}px`,
					}
		return adding([
			{
				_tag: "AddLayer",
				layer: fresh,
				kind: start.kind,
				home: { parent: frame },
				place:
					slot === null
						? placeBetween(inside(frame).at(-1)?.place ?? "", null)
						: placeIn(inside(frame), slot),
				...(start.name === "" ? {} : { name: start.name }),
				content: start.content,
				styles: { ...start.styles, ...size, ...within },
			},
			...(home === undefined || slot !== null
				? []
				: anchors([...planned, { id: fresh, parent: frame, styles: {} }], [fresh])),
			// SEEN: a layer added to a frame went to the end of its stack, not where the person
			// was looking, and nothing said why: said as it lands
		]).evolve({
			selected: fresh,
			made,
			...(home === undefined ? { stacking: $.model.stacking ?? "saying" } : {}),
			...writing(start.kind, fresh),
			...also,
		})
	}
	// A tool pressed: taken in hand, to be put down on the canvas; pressed again while in hand
	// it adds at once, at its starting size, so anything is still made without a pointer
	// SEEN by a new person: the text tool made its text at once, at a place of its own; their
	// click to put it where they wanted took its caret away, and the words they typed then
	// worked the tools' keys. Text is put down as a shape is: where they click, or as wide as
	// they drag; the tool pressed again adds it at once
	// SEEN: the text tool pressed twice made two texts. Pressed twice, it is taken in hand and
	// then adds one
	const take = (kind: typeof Kind.Type) =>
		armedOf($.model.mode) === kind
			? addLayer(kind, undefined, kind === "text" ? {} : { mode: Mode.Idle() })
			: enter(Mode.Armed({ shape: kind }))
	// an edit sent, and its answer: refused or not, and the layers it added, if any
	const editing = (changes: ReadonlyArray<Change>, asked: ReadonlyArray<string>) => {
		const rename = changes.find((each) => each._tag === "RenameMode")
		const submitted = {
			...(asked.length > 0 && { added: asked }),
			...(rename !== undefined && { renamedMode: { from: rename.from, to: rename.to } }),
		}
		const answered = {
			onSuccess: ({
				outcomes,
				there,
			}: {
				readonly outcomes: ReadonlyArray<typeof CanvasOutcome.Type>
				readonly there: ReadonlyArray<string>
			}) => {
				const refused = outcomes.find((outcome) => outcome !== "applied" && outcome !== "nothing")
				return DesignPageMessage.Edited({
					reason:
						refused === undefined ? null : (REFUSED.get(refused) ?? "That could not be done."),
					...submitted,
					gone: goneUnder(changes, canvas?.layers ?? [], there),
				})
			},
			onFailure: (failure: Parameters<typeof failureText>[0]) =>
				DesignPageMessage.Edited({ reason: failureText(failure), ...submitted }),
		}
		return EditCanvas.make({ id: $.props.id, changes }).pipe(Command.match(answered))
	}
	/** the text being typed in, with what it holds as typed so far and the part of it picked */
	const typedNow = () =>
		typedIn(
			$.model.mode,
			atWidths(drawn(tried.map(writtenBy($.model.written ?? null))), tokensOf(canvas)),
		)
	// type and color go on the words picked, while some are; on a whole text, over its parts' own.
	// A part picked inside an instance takes its styles as the instance's change at its path; an
	// edit a part does not take (its name, its link, a move) is said, and nothing is sent. While
	// a variant is being edited, the edits go into that option instead of the component's layers
	/** `as` kept: what is said is of the styles as the design keeps them, whatever width is shown. */
	const edit = (said_: ReadonlyArray<Change>, as: "shown" | "kept" = "shown") => {
		// whatever asked for it: a key, a drag or a field
		if (isLocked($)) {
			return $.evolve({})
		}
		const changes =
			as === "kept" || (typedNow()?.part ?? null) !== null
				? said_
				: keyedAt(said_, tried, tokensOf(canvas), trying)
		// the frame tried at a width is given one of its own: that is the one shown
		const sized =
			trying !== undefined &&
			changes.some(
				(change) =>
					change._tag === "SetStyle" && change.layer === trying.frame && change.prop === "width",
			)
		// An absolute position adjusted by Ungroup must still be the one we measured.
		const step = edited(
			changes.some((change) => change._tag === "Ungroup")
				? changes.map((change) =>
						change._tag === "SetStyle"
							? {
									...change,
									strict: true,
									before:
										stored.find((each) => each.id === change.layer)?.styles[change.prop] ?? null,
								}
							: change,
					)
				: changes,
		)
		return sized ? step.evolve({ widths: null }) : step
	}
	const edited = (changes: ReadonlyArray<Change>) => {
		// a motion is the design's, whatever part of it is being edited
		const motions = changes.filter((change) => change._tag === "SetMotion")
		const variant = variantEdits(changes.filter((change) => change._tag !== "SetMotion"))
		if (variant !== null) {
			return variant.refused
				? turnedAway(LEAVE_VARIANT_EDITING)
				: variant.changes.length + motions.length === 0
					? $.evolve({ error: null })
					: editPlain([...motions, ...variant.changes])
		}
		const picked = pickedOf($.model.selected)
		if (picked?._tag === "part") {
			const { changes: forPart, refused } = restyled(picked, changes)
			if (refused) {
				return turnedAway(DETACH_TO_REARRANGE)
			}
			return forPart.length === 0 ? $.evolve({ error: null }) : editPlain(forPart)
		}
		// SEEN: a gradient typed where a color goes was kept as the color's text and drew nothing.
		// What is no color is not sent: the field keeps what it had, and says why
		if (
			changes.some(
				(change) =>
					change._tag === "SetStyle" &&
					change.value !== null &&
					notAColour(change.prop, change.value),
			)
		) {
			return turnedAway(NOT_A_COLOUR)
		}
		// SEEN (KIR-1325, KIR-1394): -50 and abc typed in W, or -10 in Font size, were written, and
		// the browser drew nothing of them. What the property can't take is not sent either: the
		// field shows what it had again
		// a token is read among the tokens as this edit leaves them: one renamed names the new one
		const palette = new Map(tokensOf(canvas).map((token) => [token.name, token]))
		for (const change of changes) {
			if (change._tag !== "SetToken") {
				continue
			}
			if (change.value === null) {
				palette.delete(change.token)
			} else {
				palette.set(change.token, {
					name: change.token,
					value: change.value,
					deleted: false,
					...valuesAfter(palette.get(change.token), change),
				})
			}
		}
		const tokensAfter = [...palette.values()]
		const refused =
			changes
				.flatMap((change) =>
					change._tag === "SetStyle" && change.value !== null
						? (refusedValue(change.prop, change.value) ?? [])
						: change._tag === "SetToken" && change.value !== null
							? (refusedToken(change.token, change.value, tokensAfter) ?? [])
							: change._tag === "SetMotion" && change.steps !== null
								? (refusedStep(change.steps) ??
									change.steps.flatMap(({ styles }) =>
										Object.entries(styles).flatMap(
											([prop, value]) => refusedValue(prop, value) ?? [],
										),
									))
								: change._tag === "SetTextStyle" && change.value !== null
									? TEXT_STYLE_PARTS.flatMap(
											(part) =>
												refusedValue(TEXT_STYLE_PROPS[part], change.value?.[part] ?? "") ?? [],
										)
									: [],
				)
				.at(0) ??
			(changes.some((change) => change._tag === "SetToken") ? refusedModes(tokensAfter) : undefined)
		if (refused !== undefined) {
			return turnedAway(refused)
		}
		return editPlain(changes)
	}
	/**
	 * While a variant of the picked component is being edited, its edits go into that option's
	 * parts: a style, words or hiding on one of the component's layers, at the path the layer is
	 * inside the component. Anything else is said in `refused`, so the caller asks to leave
	 * variant editing first.
	 */
	const variantEdits = (
		changes: ReadonlyArray<Change>,
	): { readonly changes: ReadonlyArray<Change>; readonly refused: boolean } | null => {
		const editing = $.model.editing
		const component =
			selected !== undefined && selected.id === editing?.component ? selected : undefined
		if (editing === undefined || component === undefined) {
			return null
		}
		const path = (id: string): string | null => {
			const steps: Array<string> = []
			let at: string | null = id
			while (at !== null && at !== component.id) {
				const held = layers.find((each) => each.id === at)
				if (held === undefined) {
					return null
				}
				steps.unshift(held.id)
				at = held.parent
			}
			return at === component.id ? steps.join(DRAWN_APART) : null
		}
		const prop = (component.props ?? []).find((each) => each.id === editing.prop)
		if (prop === undefined || prop._tag !== "Choice") {
			return null
		}
		const refused = changes.some(
			(change) =>
				!(
					(change._tag === "SetStyle" || change._tag === "SetLayer") &&
					"layer" in change &&
					path(change.layer) !== null
				),
		)
		if (refused) {
			return { changes: [], refused: true }
		}
		const touched = changes
			.flatMap((change) => {
				const at = "layer" in change ? path(change.layer) : null
				return at === null ? [] : [{ at, change }]
			})
			.toSorted((one, other) => other.at.length - one.at.length)
		if (touched.length === 0) {
			return { changes: [], refused: false }
		}
		const props = component.props ?? []
		const edited = variantEdited(
			props,
			editing.prop,
			editing.option,
			touched.flatMap(({ at, change }): ReadonlyArray<{ at: string; edit: VariantEdit }> => {
				if (change._tag === "SetStyle") {
					return [{ at, edit: { _tag: "Style", prop: change.prop, value: change.value } }]
				}
				if (change._tag === "SetLayer" && change.slot === "content") {
					return [{ at, edit: { _tag: "Content", content: change.value } }]
				}
				if (change._tag === "SetLayer" && change.slot === "hidden") {
					return [{ at, edit: { _tag: "Hidden", hidden: change.value === "1" } }]
				}
				return []
			}),
		)
		if (edited === undefined) {
			return { changes: [], refused: true }
		}
		return {
			changes: [
				{
					_tag: "SetLayer",
					layer: component.id,
					slot: "props",
					value: JSON.stringify(edited),
					// written only over the props these edits were made on
					strict: true,
					before: JSON.stringify(props),
				},
			],
			refused: false,
		}
	}
	const editPlain = (changes: ReadonlyArray<Change>) => {
		const typing = typedNow()
		const { sent, rich } = divided(changes, layers, typing)
		const next =
			rich !== null && sent.length === 0
				? $.evolve({ error: null })
				: $.evolve({ error: null, steps: cleared }).run(editing(sent, []))
		return rich === null || typing === null
			? next
			: next
					.evolve({
						mode: (mode) => wordsTyped(mode, typing.layer.id, rich.content, rich.runs),
					})
					.run(DrawText.make({ layer: typing.layer.id, ...rich, part: typing.part }))
	}
	/** The names given here a moment ago, so that a button pressed twice gives two. */
	const given = () => ($.model.given ?? []).map((name) => ({ name }))
	const taken = () => [...tokensOf(canvas), ...given()]
	const naming = (changes: ReadonlyArray<Change>, as?: "kept") =>
		edit(changes, as).evolve({
			given: [
				...($.model.given ?? []),
				...changes.flatMap((change) =>
					change._tag === "SetToken"
						? [change.token]
						: change._tag === "SetTextStyle"
							? [change.style]
							: [],
				),
			],
		})
	/** ⌘B, ⌘I and ⌘U on the words picked, or on the whole text while only the caret is in it. */
	const mark = (how: TextMark) => {
		const typing = typedNow()
		if (typing === null) {
			return $.model
		}
		const [prop, value] = marked(typing, how)
		return edit([{ _tag: "SetStyle", layer: typing.layer.id, prop, value }])
	}
	// layers added: on their way until the answer, which waits for the canvas read to hold them
	const adding = (changes: ReadonlyArray<Change>) => {
		if (isLocked($)) {
			return $.evolve({})
		}
		const coming = comingOf(changes)
		const unread = ($.model.coming ?? []).filter(
			(each) => !layers.some((layer) => layer.id === each.id),
		)
		return $.evolve({ error: null, steps: cleared, coming: [...unread, ...coming] }).run(
			editing(
				changes,
				coming.map((each) => each.id),
			).pipe(Command.afterRefetch(READ_BACK)),
		)
	}
	// the selected layer one step back or forward among the layers beside it
	// a press picks one layer; with shift it adds to the layers picked, or takes one away
	// a drawing the pen could have drawn shows its points, to be carried
	const openPoints = (id: string) => {
		const layer = layers.find((each) => each.id === id)
		const read =
			layer === undefined || layer.kind !== "vector" || layer.locked
				? undefined
				: pathIn(layer.content)
		return read === undefined || isLocked($)
			? $.model
			: enter(
					Mode.Editing({
						points: {
							layer: id,
							closed: read.closed,
							points: [...read.points],
							held: null,
							current: null,
						},
					}),
				).evolve({ selected: id, also: { with: id, layers: [] } })
	}
	// the points as they are now, written: the path, and the drawing fit around it in place
	const writePoints = (editing: Points, layer: Layer) => {
		const shaped = reshaped(layer.content, editing.points, editing.closed)
		const after = pathIn(shaped.content)
		const changes = refitted(layer, shaped.content, shaped.box)
		return (changes.length === 0 ? $.evolve({}) : edit(changes)).evolve({
			mode:
				after === undefined
					? Mode.Idle()
					: Mode.Editing({ points: { ...editing, points: [...after.points], held: null } }),
		})
	}
	const pick = (layer: string | null, shift: boolean) => {
		const picked =
			shift && layer !== null
				? widened($.model.selected, alsoOf($.model), layer)
				: { selected: layer, also: [] }
		return $.evolve({
			selected: picked.selected,
			also: { with: picked.selected, layers: [...picked.also] },
			mode: pointsClosed,
			picking: null,
			showing: null,
			tint: null,
			recolor: null,
			resizing: null,
			// a pick, on the canvas or in the list, is the press that puts the stacking hint away
			...hintRested($.model.stacking),
		})
	}
	/** The layers picked as a resize begins: as the stage found them, where they were measured. */
	const beganWith = (found: ReadonlyArray<Found>): ReadonlyArray<Began> => {
		const { box, lie, alsoBoxes, camera } = $.model
		if (selected === undefined || selected.locked || box === null || lie === null) {
			return []
		}
		const { zoom } = camera
		const also = alsoOf($.model)
		const middleOf = (at: Box) => ({
			x: (at.x + at.width / 2) / zoom,
			y: (at.y + at.height / 2) / zoom,
		})
		const lead = found.find((each) => each.layer === selected.id)
		return [
			{
				layer: selected.id,
				width: lie.width / zoom,
				height: lie.height / zoom,
				turn: lead?.turn ?? 0,
				place: lead?.place ?? null,
				middle: middleOf(box),
				lies: lie.turn,
			},
			...alsoBoxes.flatMap(({ layer, box: at }) => {
				const drawn = found.find((each) => each.layer === layer)
				return drawn === undefined || !also.includes(layer)
					? []
					: [{ ...drawn, middle: middleOf(at), lies: drawn.turn }]
			}),
		]
	}
	/** How large each layer picked is drawn, in the canvas's pixels; none that is locked. */
	const pickedSizes = () => {
		const { box, lie, alsoBoxes, camera } = $.model
		const also = alsoOf($.model)
		return [
			...(selected === undefined || (lie ?? box) === null
				? []
				: [{ layer: selected.id, ...(lie ?? box ?? { width: 0, height: 0 }) }]),
			...alsoBoxes.flatMap((each) =>
				also.includes(each.layer) ? [{ layer: each.layer, ...each.box }] : [],
			),
		].map(({ layer, width, height }) => ({
			layer,
			width: width / camera.zoom,
			height: height / camera.zoom,
		}))
	}
	/** Copies made by a carry, added in one edit and picked in place of the layers they are of. */
	/** The frames folded in the list from now on, kept in this browser when they are others. */
	const folds = $.model.folded ?? NONE_FOLDED
	const fold = (folded: ReadonlyArray<string>) =>
		folded === folds
			? $.evolve({})
			: $.evolve({ folded: [...folded] }).run(
					KeepFolds.make({ design: $.props.id, folded: [...folded] }).pipe(Command.asNoop),
				)
	const revealRow = (layer: string) =>
		fold(openedTo(folds, layers, layer)).evolve({
			rowTo: { layer, count: ($.model.rowTo?.count ?? 0) + 1 },
		})
	const addCopies = (changes: ReadonlyArray<Change>, copies: ReadonlyArray<string>) => {
		const [first] = copies
		return (first === undefined ? $.evolve({}) : adding(changes)).evolve({
			drag: released,
			made,
			...(first === undefined
				? {}
				: { selected: first, also: { with: first, layers: copies.slice(1) } }),
		})
	}
	/** Several picked together, the first the one the inspector shows; none changes nothing. */
	const pickAll = (found: ReadonlyArray<string>) => {
		const [first] = found
		return first === undefined
			? $.evolve({})
			: $.evolve({
					selected: first,
					also: { with: first, layers: found.filter((each) => each !== first) },
					picking: null,
					tint: null,
					recolor: null,
					resizing: null,
				})
	}
	/** A text opened to be written in, its caret where it was pressed; an archived one is picked. */
	const openText = (layer: string, at?: { readonly x: number; readonly y: number }) =>
		isLocked($) || !typable(layer)
			? $.evolve({ selected: ownerOf(layer), refused: refusals })
			: enter(Mode.Typing(at === undefined ? { layer } : { layer, at })).evolve({
					selected: ownerOf(layer),
				})
	/** The frame that holds what is picked, or the one asked for, played where it stands. */
	const play = (asked?: string) => {
		const from = asked === undefined ? selected : layers.find((each) => each.id === asked)
		const frame = from === undefined ? undefined : topOf(layers, from)
		return frame === undefined
			? $.model
			: enter(Mode.Playing({ frame: frame.id, trail: [], arriving: false }))
	}
	/** A frame come to by a link or by Back, played on the page it is on. */
	const playOn = (frame: string, trail: ReadonlyArray<string>) => {
		const page = linkTarget(layers, frame)?.page ?? undefined
		return page === undefined
			? $.model
			: $.evolve({
					mode: Mode.Playing({ frame, trail, arriving: true }),
					// what was picked stays picked, unless it is left behind on another page
					...(page === shownPage()?.id ? {} : { page, selected: frame }),
				})
	}
	const showPage = (page: string) => $.evolve({ page, selected: null, camera: FIRST_VIEW })
	/** The layer a menu opens for is picked, unless it is among those picked: it is then for them all. */
	const menuFor = (layer: string | null) =>
		(layer !== null && [$.model.selected, ...alsoOf($.model)].includes(layer)
			? $.evolve({})
			: pick(layer, false)
		).evolve({ choice: { menu: $.model.choice?.menu ?? contextMenuClosed, under: [] } })
	/** What is picked, as the canvas holds it: the selected layer and those beside it. */
	const pickedLayers = () =>
		layers.filter((each) => each.id === selected?.id || alsoOf($.model).includes(each.id))
	/** What is picked in the flow of the selected layer's frame, a place earlier or later there. */
	const steppedIn = (way: 1 | -1) => {
		if (selected === undefined || selected.parent === null) {
			return []
		}
		const frame = layers.find((each) => each.id === selected.parent)?.styles ?? {}
		const back = laysOut(frame) && (frame["flex-direction"] ?? "").endsWith("-reverse")
		return movedAlong(
			arranged(layers, selected.page ?? undefined)
				.inside(selected.parent)
				.filter((each) => !isAbsolute(each.styles)),
			pickedLayers().map((each) => each.id),
			back ? (way === 1 ? -1 : 1) : way,
		)
	}
	/** Every layer picked leaves its frame's flow; when all have, they join it again. */
	/** Every picked layer sized another way along these axes: one edit. */
	const sizedTo = (axes: ReadonlyArray<"width" | "height">, as: Sizing) => {
		const { spots, lie, camera } = $.model
		const changes = pickedLayers().flatMap((layer) => {
			const parent = parentOf(layer)
			const spot = spots.find((each) => each.layer === layer.id)
			const room = isAbsolute(layer.styles) ? spot?.room : spot?.inner
			const empty =
				layer.kind === "frame" &&
				arranged(layers, layer.page ?? selected?.page ?? undefined)
					.inside(layer.id)
					.every((each) => each.hidden)
			return layer.locked
				? []
				: axes.flatMap((axis) =>
						sizedAs(
							layer,
							parent,
							axis,
							as,
							spot?.[axis] ??
								(layer.id === selected?.id && lie !== null ? lie[axis] / camera.zoom : null),
							room?.[axis] ?? null,
							empty,
						).flatMap(([prop, value]) =>
							(layer.styles[prop] ?? "") === value
								? []
								: [
										{
											_tag: "SetStyle" as const,
											layer: layer.id,
											prop,
											value: value === "" ? null : value,
										},
									],
						),
					)
		})
		return changes.length === 0 || isLocked($) ? $.evolve({}) : edit(changes)
	}
	const toggleAbsolute = () => {
		const held = pickedLayers().filter((each) => each.parent !== null && !each.locked)
		if (held.length === 0 || isLocked($)) {
			return $.model
		}
		const { spots } = $.model
		const going = held.filter((each) => !isAbsolute(each.styles))
		return edit(
			going.length === 0
				? intoFlow(held, spots, (frame) =>
						arranged(layers, selected?.page ?? undefined).inside(frame),
					)
				: [
						...outOfFlow(going, spots),
						...anchors(
							layers,
							going.map((each) => each.id),
						),
					],
		)
	}
	const order = (direction: 1 | -1, end = false) => {
		if (selected === undefined || selected.locked) {
			return $.model
		}
		const { tops, inside } = arranged(layers, selected.page ?? undefined)
		const beside = selected.parent === null ? tops : inside(selected.parent)
		const at = beside.findIndex((each) => each.id === selected.id)
		const over = beside[at + direction]
		if (at === -1 || over === undefined) {
			return $.model
		}
		const past = end ? (direction === 1 ? beside.length - 1 : 0) : at + direction
		const there = beside[past]?.place ?? over.place
		const place =
			direction === 1
				? placeBetween(there, beside[past + 1]?.place ?? null)
				: placeBetween(beside[past - 1]?.place ?? "", there)
		const home =
			selected.parent === null ? { page: selected.page ?? "" } : { parent: selected.parent }
		return edit([{ _tag: "MoveLayer", layer: selected.id, home, place }])
	}
	// the frame a new layer goes in: the selected frame, or the one the selected layer is in
	const frameOf = () => holderFor(layers, selected)
	/** Keeps pictures with the design, and puts those kept at the spot once they are. */
	const bring = (pictures: ReadonlyArray<GivenFile>, spot: PictureSpot) =>
		isLocked($)
			? $.model
			: pictures.length === 0
				? $.evolve({ error: "Only a picture can be put on a canvas." })
				: $.evolve({ error: null }).run(
						BringPictures.make({ id: $.props.id, pictures }).pipe(
							Command.map((brought) => DesignPageMessage.BroughtPictures({ brought, spot })),
						),
					)
	/** Where the middle of what the stage shows is on the page; null before it has said its size. */
	const middleShown = () => {
		const { view, camera } = $.model
		return view === null
			? null
			: {
					x: camera.x + view.width / 2 / camera.zoom,
					y: camera.y + view.height / 2 / camera.zoom,
				}
	}
	/** Into the frame picked, as any layer goes; with none, in the middle of what the stage shows. */
	const pictureSpot = (): PictureSpot => {
		const frame = frameOf()
		return frame === undefined
			? PictureSpot.Free({ at: middleShown() })
			: PictureSpot.Into({ frame })
	}
	const lockedDestination = (frame: string) =>
		layers.some((each) => each.id === frame && each.locked)
			? said("The frame is locked. Unlock it and try again.")
			: undefined
	// HTML drawn at the end of a frame or of the page shown; what it draws is then selected
	const paste = (home: { readonly parent: string } | { readonly page: string }, html: string) =>
		("parent" in home ? lockedDestination(home.parent) : undefined) ??
		$.evolve({ error: null, steps: cleared }).run(pasting(home, html))
	const pasting = (home: { readonly parent: string } | { readonly page: string }, html: string) => {
		const goneInside = (there: ReadonlyArray<string> | null) =>
			there !== null && "parent" in home ? goneOf([home.parent], canvas?.layers ?? [], there) : []
		const parts =
			html.length < FEW_WORDS ? undefined : inParts(engineCanvas(canvas), home, html, minted)
		if (parts !== undefined) {
			return DrawInParts.make({ id: $.props.id, calls: parts.calls, pasted: parts.pasted }).pipe(
				Command.match({
					onSuccess: ({ refused, there }) => {
						const gone = goneInside(there)
						return DesignPageMessage.DrewInParts({
							layer: gone.length === 0 ? (parts.tops[0] ?? null) : null,
							refused,
							gone,
						})
					},
					onFailure: (failure) =>
						DesignPageMessage.Added({ layer: null, reason: failureText(failure) }),
				}),
			)
		}
		return PasteCanvas.make({ id: $.props.id, home, html }).pipe(
			Command.match({
				onSuccess: ({ layers, there }) => {
					const gone = goneInside(there)
					return DesignPageMessage.Added({
						// what nobody sees is not picked
						layer: gone.length === 0 ? (layers[0] ?? null) : null,
						reason: null,
						gone,
					})
				},
				onFailure: (failure) =>
					DesignPageMessage.Added({ layer: null, reason: failureText(failure) }),
			}),
		)
	}
	/**
	 * HTML put where it is asked for. What may hold layers copied in another design app is first
	 * read for them: they go in the frame picked, else on the page, as frames of their own.
	 */
	const pasted = (html: string, near: string | null) => {
		const picked = frameOf()
		const page = shownPage()
		if (isCode(html) && !isLocked($)) {
			return $.evolve({ error: null }).run(
				ReadCode.make({ code: html, tokens: [...engineCanvas(canvas).tokens.keys()] }).pipe(
					Command.map((read) => DesignPageMessage.ReadHtml({ read, near })),
				),
			)
		}
		if (hasSheets(html) && !mayHoldLayers(html) && !isLocked($)) {
			return $.evolve({ error: null }).run(
				ResolvePasted.make({ html }).pipe(
					Command.map((read) => DesignPageMessage.ReadHtml({ read, near })),
				),
			)
		}
		if (!mayHoldLayers(html) || isLocked($) || (picked === undefined && page === undefined)) {
			return pastedHtml(html, near)
		}
		const home = picked === undefined ? { page: page?.id ?? "" } : { parent: picked }
		return $.evolve({ error: null }).run(
			ReadLayers.make({
				html,
				page: picked === undefined ? { middle: middleShown() } : null,
			}).pipe(Command.map((read) => DesignPageMessage.ReadLayers({ html, near, home, read }))),
		)
	}
	/** HTML as it is: in what is picked, else in the frame there, else on the page. */
	const pastedHtml = (html: string, near: string | null) => {
		// into what is selected, else into the frame in view: a page itself takes only frames
		const inView = layers.find(
			(each) => each.id === near && each.kind === "frame" && !each.deleted && !each.locked,
		)
		const frame = frameOf() ?? inView?.id
		const page = shownPage()
		if (isLocked($) || (frame === undefined && page === undefined)) {
			return $.set($.model)
		}
		// no frame to take it: the page takes frames, and for anything else its person is
		// told what to do, here, in their words
		if (frame === undefined && !pageTakes(html)) {
			return $.evolve({ error: NO_FRAME })
		}
		return drawnIn(frame === undefined ? { page: page?.id ?? "" } : { parent: frame }, html)
	}
	/** A page brought in: a frame of its own on the page shown, whatever is picked. */
	const onThePage = (html: string) => {
		const page = shownPage()
		return isLocked($) || page === undefined ? $.set($.model) : drawnIn({ page: page.id }, html)
	}
	const drawnIn = (home: { readonly parent: string } | { readonly page: string }, html: string) => {
		// its pictures on other sites are kept with the design first: a canvas shows only its own
		const elsewhere = picturesElsewhere(html)
		return elsewhere.length === 0
			? paste(home, html)
			: $.evolve({ error: null }).run(
					BringPictures.make({
						id: $.props.id,
						pictures: elsewhere.map((uri) => ({ name: nameElsewhere(uri), type: "", uri })),
					}).pipe(
						Command.map((brought) => DesignPageMessage.BroughtForPaste({ html, home, brought })),
					),
				)
	}
	/** Asks the browser for the clipboard, to paste it plainly or in one of the other ways. */
	const askClipboard = (way: PasteWay | undefined) => {
		const near = $.model.over ?? null
		return $.run(
			ReadClipboard.make().pipe(
				Command.map((held) =>
					DesignPageMessage.ReadClipboard({ held, near, ...(way !== undefined && { way }) }),
				),
			),
		)
	}
	/** Layers copied here, over themselves or in place of those picked. From elsewhere: as any paste. */
	const pastedOn = (html: string, near: string | null, way: PasteWay) => {
		if (isLocked($)) {
			return $.model
		}
		const copied = copiedHere(html, $.props.id, stored)
		const stem = `pasted-${minted}`
		if (way === "onTop") {
			const over = copied.length === 0 ? undefined : onTop(stored, copied, shownPage()?.id, stem)
			return over === undefined ? pasted(html, near) : addCopies(over.changes, over.made)
		}
		const picked = new Set([selected?.id, ...alsoOf($.model)])
		const put = instead(
			stored,
			copied,
			stored.filter((each) => picked.has(each.id)),
			stem,
		)
		return copied.length === 0
			? said(ONLY_COPIED_HERE)
			: put.made.length === 0
				? $.model
				: addCopies(put.changes, put.made)
	}
	/** Something that could not be done, in a toast. */
	/** An edit not made, and why: a field that was typed in shows again what is kept. */
	const turnedAway = (error: string) => $.evolve({ error, refusals: ($.model.refusals ?? 0) + 1 })
	const said = (title: string) =>
		$.send(ToastProvider, showToast({ id: "design:said", title, variant: "danger" }))
	// the path drawn, as a drawing in the frame its first point was put in, or in a frame of
	// its own when that was put where no frame was; the pen is put away
	const endPen = (closed: boolean) => {
		const pen = penOf($.model.mode)
		if (pen === null || pen.points.length < 2) {
			return $.evolve({ mode: penAway })
		}
		if (pen.onto !== undefined) {
			const { onto } = pen
			const layer = layers.find((each) => each.id === onto.layer)
			const read = layer === undefined ? undefined : pathIn(layer.content)
			if (layer === undefined || read === undefined) {
				return $.evolve({ mode: penAway })
			}
			const points = drawnPoints(pen.points, read.box, onto)
			const shaped = reshaped(layer.content, points, closed)
			const changes = refitted(layer, shaped.content, shaped.box)
			return (changes.length === 0 ? $.evolve({}) : edit(changes)).evolve({
				selected: layer.id,
				mode: penAway,
			})
		}
		if (pen.frame === null) {
			const page = shownPage()
			if (page === undefined) {
				return $.evolve({ mode: penAway })
			}
			// a change of the page's own, as any paste is: nothing is left to redo
			return paste({ page: page.id }, framedDrawingOf(pen.points, closed, "Path")).evolve({
				mode: penAway,
			})
		}
		// One edit, so one undo takes all of it back: the drawing, read as the board reads it, and
		// with it the frame made the origin of what is placed in it by offsets, when it was not.
		const held = pen.frame
		const frame = layers.find((each) => each.id === held.id)
		const read = fromHtml(drawingOf(pen.points, closed, held))
		const [drawing] = typeof read === "string" ? [] : read.layers
		if (drawing === undefined) {
			return $.evolve({ mode: penAway })
		}
		const { inside } = arranged(layers, frame?.page ?? undefined)
		const fresh = `added-${minted}-${drawing.kind}`
		return edit([
			...(frame !== undefined && (frame.styles.position ?? "static") === "static"
				? [{ _tag: "SetStyle" as const, layer: frame.id, prop: "position", value: "relative" }]
				: []),
			{
				_tag: "AddLayer",
				layer: fresh,
				kind: drawing.kind,
				home: { parent: held.id },
				place: placeBetween(inside(held.id).at(-1)?.place ?? "", null),
				name: drawing.name,
				content: drawing.content,
				styles: Object.fromEntries(drawing.styles),
			},
		]).evolve({ selected: fresh, made, mode: penAway })
	}
	// another use of the canvas starts: what the one left holds is kept or let go as
	// `leaving` says, in this one place
	const enter = (next: Mode) => {
		if (leaving($.model.mode) === "keep-path") {
			return endPen(false).evolve({ mode: next })
		}
		// a text left before it was open says nothing as it goes: the words typed for it are kept here
		const { mode: left, held } = $.model
		const text =
			((left._tag === "Typing" && left.words === undefined) || left._tag === "Ending") &&
			held.trim() !== ""
				? withComing(layers, $.model.coming ?? []).find((each) => each.id === left.layer)
				: undefined
		return text === undefined
			? $.evolve({ mode: next })
			: edit(wordsTypedIn(text, { content: held })).evolve({
					mode: next,
					held: "",
					written: {
						layer: text.id,
						content: held,
						runs: undefined,
						was: text.content,
						wasRuns: text.runs,
					},
				})
	}
	const shownPage = () => pageShown(canvas?.pages ?? [], $.model.page)
	/**
	 * The camera as the first measure leaves it. It waits for the places this browser kept; then a
	 * page the person left somewhere is put back there (never somewhere with nothing of the page
	 * in it), and any other is brought in to the stage as before.
	 */
	const framedAs = (places: Places | undefined, view: NonNullable<(typeof $.model)["view"]>) => {
		if (places === undefined && $.model.framing === "waiting") {
			return {}
		}
		const all = openedOn(view)
		const page = shownPage()?.id
		const place = page === undefined ? undefined : places?.[page]
		if (
			$.model.framing === "waiting" &&
			place !== undefined &&
			all !== null &&
			stillOnPage(place, boardBox($.model.camera, all), view)
		) {
			return { camera: place, framing: "done" as const, fitted: FIRST_VIEW }
		}
		const framed = framedOnView(
			$.model.camera,
			$.model.framing,
			all,
			view,
			FIRST_VIEW,
			($.model.made ?? 0) > 0,
		)
		return { ...framed, ...(framed.framing === $.model.framing ? {} : { fitted: framed.camera }) }
	}
	const zoomBoxes = () => {
		const { box, alsoBoxes } = $.model
		if (selected === undefined || box === null) {
			return []
		}
		const also = new Set(alsoOf($.model))
		return [box, ...alsoBoxes.flatMap((each) => (also.has(each.layer) ? [each.box] : []))]
	}
	// The selection, or everything on the page, brought to fill the stage.
	const fit = (whole: boolean) => {
		const { view, camera, box } = $.model
		const fitted =
			whole || selected === undefined ? view?.all : box === null ? null : boxAround(zoomBoxes())
		if (view === null || fitted === null || fitted === undefined) {
			return $.evolve({})
		}
		return $.evolve({
			camera: fitBounds(
				{
					x: fitted.x / camera.zoom + camera.x,
					y: fitted.y / camera.zoom + camera.y,
					w: fitted.width / camera.zoom,
					h: fitted.height / camera.zoom,
				},
				{ w: view.width, h: view.height },
				{ padding: 48, maxZoom: whole ? 1 : 2 },
			),
		})
	}
	// to a level, about the middle of what is picked or of the stage: your place is kept
	const zoomTo = (level: number) => {
		const { view, camera } = $.model
		return $.evolve({ camera: zoomAt(camera, zoomPivot(view, zoomBoxes()), level) })
	}
	// one step in or out, or to 100%
	const zoom = (direction: 1 | -1 | 0) =>
		zoomTo(direction === 0 ? 1 : stepZoom($.model.camera.zoom, direction))
	// a copy of the selected layer beside it, with what is in it
	// the layers picked beside the selected one, in their order, drawn again after them
	const duplicate = () => {
		if (selected === undefined) {
			return $.model
		}
		const picked = new Set([selected.id, ...alsoOf($.model)])
		// an instance duplicated is another instance, with its own look and words
		if (picked.size === 1 && selected.master !== null) {
			const fresh = `${selected.id}-i${minted}`
			return edit(instanced(stored, storedOf(selected), fresh)).evolve({ selected: fresh, made })
		}
		const beside = stored
			.filter(
				(each) =>
					picked.has(each.id) &&
					!each.deleted &&
					each.parent === selected.parent &&
					each.page === selected.page,
			)
			.toSorted(byPlace)
		if (beside.length === 0 || isLocked($)) {
			return $.model
		}
		const { changes, made: copies } = duplicatesOf(stored, beside, `copy-${minted}`)
		return addCopies(changes, copies)
	}
	// the layers picked, put in a new frame where the first of them stood
	/** Every layer picked given the styles `of` says for it; "" clears one. */
	const restyledAll = (of: (layer: Layer) => ReadonlyArray<readonly [string, string]>) =>
		selected === undefined
			? []
			: [selected.id, ...alsoOf($.model)].flatMap((id) => {
					const layer = layers.find((each) => each.id === id)
					return (layer === undefined ? [] : of(layer)).map(([prop, value]) => ({
						_tag: "SetStyle" as const,
						layer: id,
						prop,
						value: value === "" ? null : value,
					}))
				})
	/** The picked layers lined up by their edges or middles, or spread evenly. */
	const alignTo = (how: Alignment | Spread | typeof TIDY) => {
		const box = $.model.box
		if (selected === undefined || box === null || isLocked($)) {
			return $.model
		}
		const drawnAt = new Map([
			[selected.id, box],
			...$.model.alsoBoxes.map(({ layer, box: at }) => [layer, at] as const),
		])
		const picked = [selected.id, ...alsoOf($.model)].flatMap((id) => {
			const layer = layers.find((each) => each.id === id)
			const at = drawnAt.get(id)
			return layer === undefined || at === undefined
				? []
				: [{ id, box: at, styles: layer.styles, locked: layer.locked }]
		})
		const zoom = $.model.camera.zoom
		const changes =
			how === TIDY
				? tidied(picked, zoom)
				: how === "across" || how === "down"
					? spread(picked, how, zoom)
					: aligned(picked, how, zoom)
		if (changes.length > 0) {
			return edit(changes)
		}
		// nothing to move: said when that is because their frame lays them out
		return heldByFrame(picked, how) ? $.evolve({ error: HELD_BY_FRAME }) : $.model
	}
	/** One edit, unless it is more than a canvas takes at once: then it says so. */
	const atOnce = (changes: ReadonlyArray<Change>, as?: "kept") =>
		changes.length > CANVAS_OPS
			? said(TOO_MANY)
			: changes.some((change) => change._tag === "AddLayer")
				? adding(changes)
				: edit(changes, as)
	/** The one frame picked, with what it holds, when its layout may be changed. */
	const flexible = () =>
		selected !== undefined &&
		alsoOf($.model).length === 0 &&
		selected.kind === "frame" &&
		selected.master === null &&
		!selected.locked &&
		!isLocked($)
			? {
					frame: selected,
					held: arranged(layers, selected.page ?? undefined).inside(selected.id),
				}
			: undefined
	/**
	 * With Keep proportions on and one layer picked, the other side that a width or a height
	 * typed or scrubbed takes along, so the layer keeps its shape.
	 */
	const alongside = (props: ReadonlyArray<string>, value: string) => {
		const [only] = props
		return selected !== undefined &&
			alsoOf($.model).length === 0 &&
			props.length === 1 &&
			(only === "width" || only === "height") &&
			($.model.eachSide ?? []).includes(KEEP_PROPORTIONS)
			? proportional(selected.styles, only, value)
			: undefined
	}
	/** The selected instance holds nothing it changed of its component's layers any more. */
	const resetted = () => {
		const { made, stored, selected, edit } = scopeOf($)
		if (selected === undefined || selected.master === null) {
			return $.model
		}
		const changes = resetInstance(canvasOfLayers(stored), selected.id, `r${minted}-`)
		return changes.length === 0 ? $.model : edit(changes, "kept").evolve({ made })
	}
	/** The selected instance becomes a plain frame that looks exactly as it did. */
	const detachedInstance = () => {
		const { made, minted, stored, selected, edit } = scopeOf($)
		return selected === undefined || selected.master === null
			? $.model
			: edit(
					detached(canvasOfLayers(stored), selected.id, `${selected.id}-d${minted}-`),
					"kept",
				).evolve({
					made,
				})
	}
	/** The component takes what the selected instance changed, and this one holds it no more. */
	const pushedInstance = () => {
		const { made, minted, stored, selected, edit } = scopeOf($)
		if (selected === undefined || selected.master === null) {
			return $.model
		}
		const changes = pushed(canvasOfLayers(stored), selected.id, `${selected.id}-p${minted}-`)
		return changes.length === 0 ? $.model : edit(changes, "kept").evolve({ made })
	}
	/** The selected frame becomes a component to use again, or stops being one. */
	const toggleComponent = () =>
		selected === undefined || selected.kind !== "frame" || isLocked($)
			? $.model
			: edit([
					{
						_tag: "SetLayer",
						layer: selected.id,
						slot: "component",
						value: selected.component ? "" : "1",
					},
				])
	/** A frame is put around what is picked: laying it out, or leaving each layer where it is. */
	const wrap = (flex: boolean) => {
		if (selected === undefined || isLocked($)) {
			return $.model
		}
		const id = `frame-${minted}`
		const changes = wrapped(layers, [selected.id, ...alsoOf($.model)], $.model.spots, {
			id,
			flex,
		})
		return changes.length === 0
			? $.model
			: atOnce([
					...changes,
					...(changes.some(
						(change) => change._tag === "AddLayer" && change.styles?.["position"] === "absolute",
					)
						? anchors(layers, [selected.id])
						: []),
				]).evolve({
					selected: id,
					also: { with: null, layers: [] },
					made,
				})
	}
	/** The picked shapes combined into one drawing, or a toast that says why they can't be. */
	const combineShapes = (how: Operation) => {
		if (selected === undefined || isLocked($)) {
			return $.model
		}
		const id = `shape-${minted}`
		const result = combining(layers, [selected.id, ...alsoOf($.model)], $.model.spots, how, id)
		return result._tag === "Refused"
			? said(NOT_COMBINED[result.why])
			: atOnce(result.changes).evolve({ selected: id, also: { with: null, layers: [] }, made })
	}
	/** A frame that lays nothing out starts to; anything else goes in a new frame that does. */
	const flexed = () => {
		const on = flexible()
		return on === undefined || laysOut(on.frame.styles)
			? wrap(true)
			: atOnce(addFlex(on.frame, on.held, $.model.within ?? null))
	}
	const unflexed = () => {
		const on = flexible()
		return on === undefined || !laysOut(on.frame.styles)
			? $.model
			: atOnce(removeFlex(on.frame, on.held, $.model.within ?? null))
	}
	// a text the canvas draws may be typed in: one kept, or one drawn in an instance at any
	// depth, whose words become that instance's change to the part it is drawn as
	const typable = (id: string) =>
		id === ownerOf(id)
			? true
			: seen().some((each) => each.id === id && each.kind === "text" && !each.deleted)
	// the copied look on every layer picked, as one edit: what it did not have goes
	const pasteStyles = () => {
		const copied = $.model.copiedStyles
		if (selected === undefined || copied === null) {
			return $.model
		}
		const picked = [selected.id, ...alsoOf($.model)].flatMap((id) => {
			const layer = stored.find((each) => each.id === id)
			return layer === undefined || layer.locked ? [] : [layer]
		})
		const ops = picked.flatMap((layer) => [
			...Object.keys(layer.styles)
				.filter((prop) => !(prop in copied))
				.map((prop) => ({ _tag: "SetStyle" as const, layer: layer.id, prop, value: null })),
			...Object.entries(copied)
				.filter(([prop, value]) => layer.styles[prop] !== value)
				.map(([prop, value]) => ({ _tag: "SetStyle" as const, layer: layer.id, prop, value })),
		])
		return ops.length === 0 ? $.model : edit(ops, "kept")
	}
	// every layer picked goes in one edit, but not a locked one
	const removePicked = () => {
		const gone =
			selected === undefined
				? []
				: [selected.id, ...alsoOf($.model)].filter(
						(id) => layers.find((each) => each.id === id)?.locked === false,
					)
		return gone.length === 0
			? $.model
			: edit(removed(canvasOfLayers(layers), gone, `x${minted}-`).ops).evolve({
					selected: null,
					made,
				})
	}
	// a comment opened: its layer selected and its page shown; opened again, it is let go
	const opened = (id: string) => {
		const thread = threadOf($.queries.thread)
		const spot = thread.find((message) => message.id === id)?.spot
		const layer = layers.find((each) => each.id === spot?.item && !each.deleted)
		// its layer is gone: the page it was pinned on is shown, where its pin still is
		const open = openComment($.model.side)
		if (layer === undefined && spot?.place !== undefined && open !== id) {
			return $.evolve({
				side: opening(id),
				selected: null,
				page: spot.place.page,
				camera: centredOn($.model.camera, $.model.view, spot.place),
			})
		}
		return layer === undefined || open === id
			? $.evolve({ side: closed })
			: $.evolve({
					side: opening(id),
					selected: layer.id,
					page: pageOf(layers, layer) ?? $.model.page,
					picking: null,
					tint: null,
					recolor: null,
					resizing: null,
				})
	}
	// the selected layer at the size it is drawn at, whatever the zoom; none before it is drawn
	// With nothing picked, a page of one frame saves that frame: the stage reads where it is
	// drawn (KIR-252: Save as was off until a frame was picked, on a page of one)
	const lone = selected === undefined ? loneFrame(layers, shownPage()?.id) : undefined
	// every layer picked, the selected one first: a page of one frame is that frame with none
	const drawnNow = () => {
		const { box, camera, loneBox, alsoBoxes } = $.model
		const also = new Set(alsoOf($.model))
		const found =
			selected === undefined
				? lone === undefined || loneBox === undefined || loneBox === null
					? []
					: [{ layer: lone, box: loneBox }]
				: box === null
					? []
					: [
							{ layer: selected, box },
							...alsoBoxes.flatMap((each) => {
								const layer = layers.find((one) => one.id === each.layer)
								return layer === undefined || !also.has(each.layer)
									? []
									: [{ layer, box: each.box }]
							}),
						]
		return found.map(({ layer, box: at }) => ({
			layer,
			x: at.x,
			y: at.y,
			width: at.width / camera.zoom,
			height: at.height / camera.zoom,
		}))
	}
	const carriedFonts = () => fontSources(fontsOf(canvas))
	const bringingFonts = (from: FontsFrom, texts: ReadonlyArray<string>, replaces?: string) =>
		BringFonts.make({ id: $.props.id, from }).pipe(
			Command.map((brought) => DesignPageMessage.BroughtFonts({ brought, texts, replaces })),
		)
	// a picture is cut from the whole frame its layer is in, which gives it its place and type
	const framesHtml = (layer: string) => framesOf(engineCanvas(canvas), [layer]).html
	const takenPicture = () => {
		const [first] = drawnNow()
		return first === undefined
			? undefined
			: {
					html: framesHtml(first.layer.id),
					layer: first.layer.id,
					width: first.width,
					height: first.height,
					fonts: carriedFonts(),
				}
	}
	const save = (name: string, files: ReadonlyArray<ExportFile>) =>
		files.length === 0
			? $.model
			: $.evolve({ error: null }).run(
					ExportLayers.make({
						name: baseName(name),
						files: namedApart(files),
						fonts: carriedFonts(),
					}).pipe(Command.map((notes) => DesignPageMessage.Exported({ notes }))),
				)
	// its size as the browser laid it out, which the one picked is read with; the box the stage
	// measured is in whole pixels of the screen, so words given it could break a line early
	const laidOut = (layer: string, box: Size): Size => {
		const read = (side: "width" | "height") =>
			layer === selected?.id ? Number.parseFloat($.model.computed[side] ?? "") : Number.NaN
		const [width, height] = [read("width"), read("height")]
		return width > 0 && height > 0 ? { width, height } : box
	}
	// each layer picked, each way asked: a drawing's SVG is its own markup
	const saveAs = (quick?: ReadonlyArray<ExportSetting>) => {
		const drawn = drawnNow().map((each) => ({
			...each,
			settings: quick ?? settingsFor(each.layer, $.model.exports),
		}))
		for (const { layer, settings } of drawn) {
			const offered = formatsFor($.model.formats ?? [])
			const unsupported = settings.find(({ as }) => !offered.includes(as))
			if (unsupported) {
				return said(
					`${layer.name} can't be exported as ${FORMAT_NAMES[unsupported.as]} here. Choose another format to download.`,
				)
			}
		}
		const [first] = drawn
		return first === undefined
			? $.model
			: save(
					first.layer.name,
					drawn.flatMap(({ layer, width, height, settings }) => {
						return settings.flatMap((setting): ReadonlyArray<ExportFile> => {
							const { as } = setting
							const file = {
								name: `${baseName(layer.name)}${setting.suffix}`,
								scale: scaleOf(setting.size, { width, height }),
							}
							const page = { layer: layer.id, width, height }
							if (as === "html") {
								const html = aloneHtml(engineCanvas(canvas), layer.id, {
									size: laidOut(layer.id, page),
									page: true,
								})
								return [{ ...file, as, pages: [{ ...page, html }] }]
							}
							const pages = [{ ...page, html: framesHtml(layer.id) }]
							return as === "svg"
								? [
										{
											...file,
											as,
											markup:
												layer.kind === "vector"
													? (standing(layer.content, { width, height }) ?? null)
													: null,
											pages,
										},
									]
								: [{ ...file, as, pages }]
						})
					}),
				)
	}
	const copyPng = () => {
		const picture = takenPicture()
		return picture === undefined
			? $.model
			: $.run(
					CopyLayerPng.make(picture).pipe(
						Command.map((how) =>
							DesignPageMessage.CopySettled({
								title: PNG_COPIED[how],
								copied: how === "copied",
							}),
						),
					),
				)
	}
	// a link to the file, the page shown or the layer picked: with no layer picked, the page's
	const copyLinkTo = (of: LinkTo) => {
		const page = shownPage()?.id
		const asked = of === "layer" && selected === undefined ? "page" : of
		return $.run(
			CopyText.make({
				text: designHref($.props.id, {
					...(asked === "file" || page === undefined ? {} : { page }),
					...(asked === "layer" && selected !== undefined ? { layer: selected.id } : {}),
				}),
				here: true,
				title: linkCopied(LINK_OF[asked]),
			}),
		)
	}
	const copyCode = (as: Code) => {
		const drawn = engineCanvas(canvas)
		const layer = selected === undefined ? undefined : drawn.layers.get(selected.id)
		const picture = takenPicture()
		if (as === "svg" && layer?.kind !== "vector") {
			return picture === undefined
				? $.model
				: $.run(
						CopyLayerSvg.make(picture).pipe(
							Command.map(({ how, notes }) =>
								DesignPageMessage.CopySettled({
									title: how === "copied" ? (svgSaid(notes) ?? CODE_COPIED.svg) : PNG_COPIED[how],
									copied: how === "copied",
								}),
							),
						),
					)
		}
		const text = layer === undefined ? undefined : codeOf(drawn, layer, as, siteOrigin())
		return text === undefined ? $.model : $.run(CopyText.make({ text, title: CODE_COPIED[as] }))
	}
	/** The prompt that updates the picked component in code, copied for the person's agent. */
	const copyPrompt = (text: string) => $.run(CopyText.make({ text, title: "Prompt copied" }))
	return {
		copyPrompt,
		canvas,
		made,
		minted,
		stored,
		storedOf,
		seen,
		layers,
		selected,
		parentOf,
		tell,
		follows,
		ledByBot,
		led,
		untold,
		frameOnPage,
		whole,
		farNudge,
		togglePixels,
		addLayer,
		take,
		typedNow,
		edit,
		given,
		taken,
		naming,
		mark,
		adding,
		openPoints,
		writePoints,
		pick,
		beganWith,
		pickedSizes,
		folds,
		fold,
		revealRow,
		addCopies,
		pickAll,
		openText,
		showPage,
		menuFor,
		pickedLayers,
		steppedIn,
		sizedTo,
		toggleAbsolute,
		order,
		bring,
		pictureSpot,
		paste,
		pasted,
		pastedHtml,
		onThePage,
		askClipboard,
		pastedOn,
		lockedDestination,
		said,
		turnedAway,
		endPen,
		enter,
		play,
		playOn,
		shownPage,
		framedAs,
		fit,
		zoomTo,
		zoom,
		duplicate,
		restyledAll,
		alignTo,
		atOnce,
		flexible,
		alongside,
		toggleComponent,
		detachedInstance,
		pushedInstance,
		resetted,
		wrap,
		combineShapes,
		flexed,
		unflexed,
		pasteStyles,
		removePicked,
		opened,
		drawnNow,
		bringingFonts,
		framesHtml,
		save,
		saveAs,
		copyPng,
		copyLinkTo,
		copyCode,
	}
}
