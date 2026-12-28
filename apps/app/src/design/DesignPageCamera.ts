import { searchFold } from "@kira/board/SearchTerms"
import { carriedOf } from "./Carried.ts"
import { penOf, disarmed, penAway, playEnded, Mode } from "./Mode.ts"
import { scrolled, pinched } from "./StageReads.ts"
import { zoomAt, stepZoom } from "../ui/uicontext/components/canvas/Camera.ts"
import { isLocked, alsoOf, nudged } from "./DesignPageRead.ts"
import { commentingAt, placeLeft } from "./CommentTool.ts"
import { askedBy, lookedOn } from "./NumberZoom.ts"
import { ungrouped, allBeside, besideOf, byPlace } from "./Layers.ts"
import { keptPlaces } from "./Flex.ts"
import { arranged } from "./Stage.ts"
import { Side } from "./Side.ts"
import { HtmlCommand } from "effect/ui/html"
import { ExportRef } from "./ExportSection.ts"
import { Component, Command } from "effect/ui"
import { ALIGN_KEYS, textKeyOf, textStyled } from "./Keys.ts"
import { clips } from "./InspectorLayout.ts"
import { lockedOn } from "./Unlock.ts"
import { lookSwapped } from "./Drawing.ts"
import { resizedBy } from "./Resize.ts"
import { allFolded } from "./Folds.ts"
import { INSIDE } from "./SideLevel.ts"
import { focusLayerName, matchesLayer } from "./SidePanel.ts"
import { others, within, outside, beside, nextFrame } from "./Walk.ts"
import { aheadAfter } from "./WordsAhead.ts"
import { afterStep, redoLine, waited } from "./Steps.ts"
import type { Step, Steps } from "./Steps.ts"
import { NOT_DRAGGED, DesignPageSpec } from "./DesignPageSpec.ts"
import { undoChange, undoLastIn, NOTHING_TO_REDO } from "../Kira.ts"
import { ToastProvider, showToast } from "../ui/uicontext/components/Toast.ts"
import { Option } from "effect"
import { scopeOf } from "./DesignPageScope.ts"
import type { PageUpdate } from "./DesignPageScope.ts"
import { backToCanvas, changesOf, waitingText, steppedBy, stepToast } from "./DesignPageParts.ts"

/** ⌘Z or ⌘⇧Z: taken now, or once the one on its way has landed. */
const step = ($: PageUpdate, from: Steps, by: Step) => {
	if (from.busy) {
		return $.evolve({ steps: waited(from, by) })
	}
	const busy = $.evolve({ steps: { ...from, busy: true }, ...NOT_DRAGGED })
	if (by === "undo") {
		return busy.run(
			undoLastIn({ type: "doc", id: $.props.id }).pipe(
				Command.map((settled) => steppedBy("undo", null, settled)),
			),
		)
	}
	const line = redoLine(from)
	return line === undefined
		? $.evolve({ steps: { ...from, waiting: [] } }).send(ToastProvider, showToast(NOTHING_TO_REDO))
		: busy.run(undoChange(line).pipe(Command.map((settled) => steppedBy("redo", line, settled))))
}

/** What the design page does on each message of the camera group: one handler for each. */
export const cameraUpdates = {
	PutToolAway: DesignPageSpec.update("PutToolAway", ($) => {
		const { endPen } = scopeOf($)
		return (
			(penOf($.model.mode)?.points.length ?? 0) > 1
				? endPen(false)
				: $.evolve({ mode: (mode) => disarmed(penAway(mode)), marquee: null })
		).run(backToCanvas())
	}),
	ScrolledWheel: DesignPageSpec.update("ScrolledWheel", ($, wheel) => {
		return $.evolve({ camera: scrolled($.model.camera, wheel) })
	}),
	Pinched: DesignPageSpec.update("Pinched", ($, pinch) => {
		return $.evolve({ camera: pinched($.model.camera, pinch) })
	}),
	ZoomedAt: DesignPageSpec.update("ZoomedAt", ($, { x, y, out }) => {
		return $.evolve({
			camera: zoomAt($.model.camera, { x, y }, stepZoom($.model.camera.zoom, out ? -1 : 1)),
		})
	}),
	ClickedZoom: DesignPageSpec.update("ClickedZoom", ($, { direction }) => {
		const { zoom } = scopeOf($)
		return zoom(direction)
	}),
	PickedZoom: DesignPageSpec.update("PickedZoom", ($, { value }) => {
		const { fit, zoomTo, zoom } = scopeOf($)
		// SEEN: after a pick the keys stayed with the menu's button, so Mod+0 and the others
		// did nothing until the canvas was pressed: a pick hands the keys back to the canvas
		switch (value) {
			case "in":
				return zoom(1).run(backToCanvas())
			case "out":
				return zoom(-1).run(backToCanvas())
			case "fit":
				return fit(true).run(backToCanvas())
			case "selection":
				return fit(false).run(backToCanvas())
			// 100% is what Mod+0 does: the design at its own size, where you are
			case "1":
				return zoom(0).run(backToCanvas())
		}
		const level = Number(value)
		return (Number.isFinite(level) && level > 0 ? zoomTo(level) : $.evolve({})).run(backToCanvas())
	}),
	PressedTool: DesignPageSpec.update("PressedTool", ($, { kind }) => {
		const { take } = scopeOf($)
		return isLocked($) || $.model.mode._tag === "Typing" ? $.model : take(kind)
	}),
	PressedStageKey: DesignPageSpec.update("PressedStageKey", ($, pressed) => {
		const {
			canvas,
			layers,
			selected,
			follows,
			farNudge,
			togglePixels,
			edit,
			openPoints,
			pick,
			pickedSizes,
			folds,
			fold,
			revealRow,
			pickAll,
			openText,
			showPage,
			pickedLayers,
			steppedIn,
			sizedTo,
			toggleAbsolute,
			order,
			askClipboard,
			shownPage,
			take,
			fit,
			zoom,
			restyledAll,
			alignTo,
			atOnce,
			toggleComponent,
			detachedInstance,
			pushedInstance,
			wrap,
			combineShapes,
			flexed,
			unflexed,
			pasteStyles,
			removePicked,
			copyPng,
			copyLinkTo,
			copyCode,
			play,
			storedOf,
		} = scopeOf($)
		// Escape stops following first, and leaves what is picked as it is
		if (pressed.key === "Escape" && follows() !== null) {
			return $.evolve({ following: null })
		}
		// a frame being played has the canvas: Escape ends it, and no other key edits what is picked
		if ($.model.mode._tag === "Playing") {
			return pressed.key === "Escape" ? $.evolve({ mode: playEnded }) : $.model
		}
		// Escape puts the tool in hand down
		if (pressed.key === "Escape" && disarmed($.model.mode) !== $.model.mode) {
			// a place picked to comment on is let go first, then the tool
			return commentingAt($.model.mode) === null
				? $.evolve({ mode: disarmed, marquee: null })
				: $.evolve({ mode: placeLeft })
		}
		// while a drawing's points are open their sheet answers the keys: Backspace there
		// takes a point away, and must not take the layer with it; while a text is open for
		// writing the keys are its words, and none acts on the canvas
		if ($.model.mode._tag === "Editing" || $.model.mode._tag === "Typing") {
			return $.model
		}
		const action = askedBy(pressed, $.model.digits === true)
		switch (action) {
			case "addFlex":
				return flexed()
			case "removeFlex":
				return unflexed()
			case "wrap":
				return wrap(false)
			case "union":
			case "subtract":
			case "intersect":
			case "exclude":
				return combineShapes(action)
			case "toggleComponent":
				return toggleComponent()
			case "detachInstance":
				return detachedInstance()
			case "pushToComponent":
				return pushedInstance()
			case "ungroup": {
				if (selected === undefined) {
					return $.model
				}
				const changes = ungrouped(layers, selected.id)
				if (changes.length === 0) {
					return $.model
				}
				return edit([
					...changes,
					...keptPlaces(
						selected,
						arranged(layers, selected.page ?? undefined).inside(selected.id),
						$.model.spots,
						$.model.within?.frame === selected.id ? $.model.within.spots : [],
					),
				]).evolve({ selected: null })
			}
			// a layer's look, copied and put on the layers picked: its styles, not its words
			case "copyStyles":
				return selected === undefined
					? $.model
					: $.evolve({ copiedStyles: { ...storedOf(selected).styles } })
			case "pasteStyles":
				return pasteStyles()
			case "copyReact":
				return copyCode("react")
			case "copyTailwind":
				return copyCode("tailwind")
			case "copyPng":
				return copyPng()
			case "saveVersion":
				return isLocked($) ? $.model : $.evolve({ labelling: { was: "" } })
			case "copyLink":
				return copyLinkTo("layer")
			// the inspector shows, and its Export button has the keys: Enter saves
			case "toExport":
				return selected === undefined
					? $.model
					: $.evolve({ side: Side.Inspector(), panels: "shown" }).run(
							HtmlCommand.focus(ExportRef, () => Component.noop),
						)
			case "align": {
				const how = ALIGN_KEYS.find(
					([letter]) => pressed.code === `Key${letter.toUpperCase()}`,
				)?.[1]
				return how === undefined ? $.model : alignTo(how)
			}
			case "textStyle": {
				const text = textKeyOf(pressed)
				return selected === undefined || text === undefined
					? $.model
					: edit(
							[selected.id, ...alsoOf($.model)].flatMap((id) => {
								const layer = layers.find((each) => each.id === id)
								if (layer === undefined) {
									return []
								}
								const value = textStyled(
									text,
									layer.styles[text.prop],
									id === selected.id ? $.model.computed[text.prop] : undefined,
								)
								return value === undefined
									? []
									: [{ _tag: "SetStyle" as const, layer: id, prop: text.prop, value }]
							}),
						)
			}
			// a digit is the picked layers' opacity in tenths; 0 is all of it, no opacity kept
			case "opacity": {
				const digit = Number(pressed.code.slice("Digit".length))
				return selected === undefined
					? $.model
					: edit(
							[selected.id, ...alsoOf($.model)].map((layer) => ({
								_tag: "SetStyle" as const,
								layer,
								prop: "opacity",
								value: digit === 0 ? null : `0.${digit}`,
							})),
						)
			}
			case "sizeToFit":
				return sizedTo(["width", "height"], "fit")
			case "sizeToFill":
				return sizedTo(["width", "height"], "fill")
			case "toggleClip": {
				const on = selected !== undefined && clips(selected.styles)
				const changes = restyledAll((layer) =>
					layer.kind === "frame" && !layer.locked
						? [
								["overflow-x", on ? "" : "hidden"],
								["overflow-y", on ? "" : "hidden"],
							]
						: [],
				)
				return changes.length === 0 || isLocked($) ? $.model : edit(changes)
			}
			case "toggleAbsolute":
				return toggleAbsolute()
			case "toggleHidden":
			case "toggleLocked": {
				const slot = pressed.code === "KeyH" ? "hidden" : "locked"
				return selected === undefined
					? $.model
					: edit([{ _tag: "SetLayer", layer: selected.id, slot, value: selected[slot] ? "" : "1" }])
			}
			// every layer of the page is let go of, the ones inside frames too
			case "unlockAll": {
				const locked = lockedOn(layers, shownPage()?.id)
				return locked.length === 0 || isLocked($)
					? $.model
					: atOnce(
							locked.map((layer) => ({
								_tag: "SetLayer" as const,
								layer,
								slot: "locked" as const,
								value: "",
							})),
						)
			}
			case "forward":
				return order(1)
			case "toFront":
				return order(1, true)
			case "toBack":
				return order(-1, true)
			case "pasteOnTop":
				return askClipboard("onTop")
			case "pasteInstead":
				return selected === undefined ? $.model : askClipboard("instead")
			case "swapLook": {
				const changes = [...new Set([selected?.id, ...alsoOf($.model)])].flatMap((id) => {
					const layer = layers.find((each) => each.id === id)
					return layer === undefined || layer.kind !== "vector" || layer.locked
						? []
						: [
								{
									_tag: "SetLayer" as const,
									layer: layer.id,
									slot: "content" as const,
									value: lookSwapped(layer.content),
								},
							]
				})
				return selected === undefined || changes.length === 0 || isLocked($)
					? $.model
					: edit(changes)
			}
			case "back":
				return order(-1)
			case "delete":
				return removePicked()
			case "deselect":
				return $.evolve({ selected: null })
			// the selected one stays the one the inspector shows; the rest are picked beside it
			case "selectAll": {
				const all = allBeside(layers, selected, shownPage()?.id)
				return pickAll(selected === undefined ? all : [selected.id, ...all])
			}
			// what is placed by offsets is moved a pixel, or further with shift
			case "nudgeLeft":
			case "nudgeRight":
			case "nudgeUp":
			case "nudgeDown": {
				const step = pressed.shift ? farNudge : 1
				const by =
					action === "nudgeLeft"
						? { x: -step, y: 0 }
						: action === "nudgeRight"
							? { x: step, y: 0 }
							: action === "nudgeUp"
								? { x: 0, y: -step }
								: { x: 0, y: step }
				// nothing to move: the view moves instead
				if (selected === undefined) {
					return $.evolve({ camera: lookedOn($.model.camera, by, pressed.shift) })
				}
				// one alone in the frame made about it takes that frame along, as a drag of it does
				const going = new Set(
					pickedLayers().flatMap((each) => (each.locked ? [] : [carriedOf(layers, each.id)])),
				)
				const changes = isLocked($)
					? []
					: [
							...nudged(
								layers.filter((each) => going.has(each.id)),
								by,
							),
							// one in its frame's flow goes a place earlier or later in it
							...steppedIn(by.x + by.y < 0 ? -1 : 1),
						]
				return changes.length === 0 ? $.model : edit(changes)
			}
			case "narrower":
			case "wider":
			case "shorter":
			case "taller": {
				const by =
					(action === "wider" || action === "taller" ? 1 : -1) * (pressed.shift ? farNudge : 1)
				const axis = action === "wider" || action === "narrower" ? "width" : "height"
				const changes = isLocked($) ? [] : changesOf(resizedBy(layers, pickedSizes(), axis, by))
				return changes.length === 0 ? $.model : edit(changes).evolve({ resizing: null })
			}
			case "foldAll":
				return fold(allFolded(folds, layers))
			case "rename": {
				if (selected === undefined || isLocked($)) {
					return $.model
				}
				const find = $.model.find ?? ""
				const words = searchFold(find.trim())
				return revealRow(selected.id)
					.evolve({
						renaming: selected.id,
						panels: "shown",
						level: INSIDE,
						sideTab: "design",
						find:
							words === "" || matchesLayer(selected, besideOf(layers, selected), words) ? find : "",
					})
					.run(...focusLayerName())
			}
			case "showDesign":
				return $.evolve({ sideTab: "design" })
			case "showTheme":
				return $.evolve({ sideTab: "theme" })
			case "showIcons":
				return $.evolve({ sideTab: "icons" })
			case "togglePixelGrid":
				return togglePixels("grid")
			case "togglePixelSnap":
				return togglePixels("snap")
			case "togglePins":
				return $.evolve({ pinsHidden: $.model.pinsHidden !== true })
			case "toggleGuides":
				return $.evolve({ guidesHidden: $.model.guidesHidden !== true })
			case "toggleRulers":
				return $.evolve({ rulers: $.model.rulers !== true })
			case "togglePointers":
				return $.evolve({ pointersHidden: $.model.pointersHidden !== true })
			case "zoomIn":
				return zoom(1)
			case "zoomOut":
				return zoom(-1)
			case "zoomReset":
				return zoom(0)
			case "fitAll":
				return fit(true)
			case "fitSelected":
				return fit(false)
			case "selectOthers":
				return pickAll(
					others(
						layers,
						selected,
						selected === undefined ? [] : [selected.id, ...alsoOf($.model)],
						shownPage()?.id,
					),
				)
			// a text is written in and a drawing's points moved; a frame, or several, is gone into
			case "goIn": {
				// with a tool in hand it adds its layer, as the tool pressed a second time does
				if ($.model.mode._tag === "Armed") {
					return take($.model.mode.shape)
				}
				// with nothing picked it is the way in from the keyboard: the page's first frame
				if ($.model.selected === null) {
					const first = nextFrame(layers, undefined, shownPage()?.id, 1)
					return first === undefined ? $.model : pick(first, false).evolve({ seeking: first })
				}
				const picked = [$.model.selected, ...alsoOf($.model)].flatMap(
					(id) => layers.find((each) => each.id === id) ?? [],
				)
				const [one] = picked
				return one !== undefined && picked.length === 1 && one.kind !== "frame"
					? one.kind === "text"
						? openText(one.id)
						: openPoints(one.id)
					: pickAll(within(layers, picked))
			}
			case "play":
				return play()
			case "goOut":
				return pick(outside(layers, selected), false)
			case "nextBeside":
			case "previousBeside": {
				const next =
					selected === undefined
						? undefined
						: beside(layers, selected, action === "nextBeside" ? 1 : -1)
				return next === undefined ? $.model : pick(next, false).evolve({ seeking: next })
			}
			case "nextFrame":
			case "previousFrame": {
				const next = nextFrame(layers, selected, shownPage()?.id, action === "nextFrame" ? 1 : -1)
				return next === undefined ? $.model : pick(next, false).evolve({ seeking: next })
			}
			// past the last page there is none: the canvas stays where it is
			case "nextPage":
			case "previousPage": {
				const pages = [...(canvas?.pages ?? [])].sort(byPlace)
				const at = pages.findIndex((each) => each.id === shownPage()?.id)
				const next = pages[at + (action === "nextPage" ? 1 : -1)]
				return at === -1 || next === undefined ? $.model : showPage(next.id)
			}
			// the tools' letters are the page's (PressedTool), answered wherever focus is
			case "addFrame":
			case "addText":
			case "addBox":
			case "addEllipse":
			case "addShader":
				return $.model
			case undefined:
				return $.model
		}
	}),
	PickedSelect: DesignPageSpec.update("PickedSelect", ($) => {
		return $.model.mode._tag === "Drawing"
			? $.evolve({ mode: penAway })
			: $.evolve({ mode: disarmed, marquee: null })
	}),
	ToggledPan: DesignPageSpec.update("ToggledPan", ($) => {
		const { enter } = scopeOf($)
		return $.model.mode._tag === "Panning"
			? $.evolve({ mode: disarmed })
			: $.model.mode._tag === "Typing"
				? $.model
				: enter(Mode.Panning()).evolve({ marquee: null })
	}),
	HeldKey: DesignPageSpec.update("HeldKey", ($, { key }) => {
		const { layers } = scopeOf($)
		if (!waitingText($.model.mode, layers)) {
			return $.model
		}
		// Escape ends the words, as it does in a text that is open, and keeps them: the text is
		// made with them. With nothing typed there is nothing to keep
		if (key === "Escape") {
			return $.model.held === "" || $.model.mode._tag !== "Typing"
				? $.evolve({ mode: Mode.Idle(), held: "" })
				: $.evolve({ mode: Mode.Ending({ layer: $.model.mode.layer }) })
		}
		return $.evolve({
			held: (held) => aheadAfter({ words: held, ended: false }, key)?.words ?? held,
		})
	}),
	PressedUndo: DesignPageSpec.update("PressedUndo", ($) =>
		isLocked($) ? $.model : step($, $.model.steps, "undo"),
	),
	PressedRedo: DesignPageSpec.update("PressedRedo", ($) =>
		isLocked($) ? $.model : step($, $.model.steps, "redo"),
	),
	Stepped: DesignPageSpec.update("Stepped", ($, stepped) => {
		const { by, from, reason, line } = stepped
		const settled = afterStep($.model.steps, { by, from, done: reason === null, line })
		const [after, ...waiting] = settled.waiting
		const next =
			after === undefined ? $.evolve({ steps: settled }) : step($, { ...settled, waiting }, after)
		const toast = stepToast($.props.id, stepped)
		// a toast is heard as it shows; a step without one is said for a screen reader here
		return Option.isSome(toast)
			? next.send(ToastProvider, showToast(toast.value))
			: next.evolve({
					said: (said) => ({
						words: by === "undo" ? "Undone" : "Redone",
						count: said.count + 1,
					}),
				})
	}),
}
