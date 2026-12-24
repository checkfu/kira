import { armedOf, Mode } from "./Mode.ts"
import { isAbsolute, laysOut } from "./Flow.ts"
import { constraintOf, constrained } from "./Constraints.ts"
import {
	readFile,
	anchors,
	tokensOf,
	readCanvas,
	REFUSED,
	alsoOf,
	storedAs,
} from "./DesignPageRead.ts"
import { layoutKind } from "./InspectorLayout.ts"
import { addFlex } from "./Flex.ts"
import { turnBegan, dragging, Drag, released } from "./Drag.ts"
import { turnOf, TURN_REACH, along, turned } from "./Turn.ts"
import { cropOf, cutShown, recropped, scaledWith, cropChanges } from "./Crop.ts"
import { resized, pullsOf, draggedSize } from "./Resize.ts"
import {
	isColor,
	isPickingUsed,
	pickingOf,
	recolorChanges,
	pickedWithin,
} from "./SelectionColors.ts"
import { DRAWN_APART } from "@kira/board/Canvas"
import { iconOf, iconSwapped } from "@kira/board/Icons"
import { RUN_PROPS, reworded } from "@kira/board/Runs"
import { shared } from "./Inspector.ts"
import { PickScreenColor, coloredBy } from "./ScreenColor.ts"
import { Command } from "effect/ui"
import { DesignPageMessage } from "./DesignPageMessages.ts"
import { ToastProvider, showToast } from "../ui/uicontext/components/Toast.ts"
import { CopyText } from "../Clipboard.ts"
import { wordsTypedIn } from "./TextParts.ts"
import { viewBoxOf, withStrokeWidth, refitted } from "./Drawing.ts"
import { sidesOf, withUnit } from "./Units.ts"
import { ownerOf } from "@kira/board/Instances"
import { topOf, unfilled } from "./Layers.ts"
import { keptSize, looseSize } from "./FixedSize.ts"
import { spacedTo } from "./Spacing.ts"
import { pictured, readFills, writeFills } from "./Fills.ts"
import { pictureOf } from "./Pictures.ts"
import { DesignPageSpec } from "./DesignPageSpec.ts"
import { drawnIn, keyedIn, stateOf } from "./LayerStates.ts"
import { scopeOf } from "./DesignPageScope.ts"
import { changesOf } from "./DesignPageParts.ts"

/** What the design page does on each message of the properties group: one handler for each. */
export const propertiesUpdates = {
	Drew: DesignPageSpec.update("Drew", ($, { box, over, homes }) => {
		const { addLayer } = scopeOf($)
		const shape = armedOf($.model.mode)
		return shape === null
			? $.model
			: // a text is open to be written in once put down: the add's own typing mode
				addLayer(
					shape,
					{ box, over, homes },
					shape === "text" ? { marquee: null } : { mode: Mode.Idle(), marquee: null },
				)
	}),
	PickedConstraint: DesignPageSpec.update("PickedConstraint", ($, { axis, as }) => {
		const { layers, edit, pickedLayers } = scopeOf($)
		const going = pickedLayers().filter(
			(each) =>
				each.parent !== null &&
				!each.locked &&
				isAbsolute(each.styles) &&
				constraintOf(each.styles, axis) !== as,
		)
		const changes = going.flatMap((each) => {
			const spot = $.model.spots.find((one) => one.layer === each.id)
			return spot?.room === undefined
				? []
				: Object.entries(
						constrained(
							each.styles,
							axis,
							as,
							axis === "x"
								? { near: spot.left, size: spot.width, room: spot.room.width }
								: { near: spot.top, size: spot.height, room: spot.room.height },
							each.kind === "image" || each.kind === "vector",
						),
					).flatMap(([prop, value]) =>
						(each.styles[prop] ?? "") === value
							? []
							: [
									{
										_tag: "SetStyle" as const,
										layer: each.id,
										prop,
										value: value === "" ? null : value,
									},
								],
					)
		})
		return changes.length === 0 || readFile($.queries)?.archived === true
			? $.model
			: edit([
					...changes,
					...anchors(
						layers,
						going.map((each) => each.id),
					),
				])
	}),
	PickedLayout: DesignPageSpec.update("PickedLayout", ($, { as }) => {
		const { atOnce, flexible, unflexed } = scopeOf($)
		const on = flexible()
		if (on === undefined || layoutKind(on.frame.styles) === as) {
			return $.model
		}
		if (as === "freeform") {
			return unflexed()
		}
		const display = {
			_tag: "SetStyle" as const,
			layer: on.frame.id,
			prop: "display",
			value: as,
		}
		// one that lays its layers out already only does it the other way
		return atOnce([
			...(laysOut(on.frame.styles) ? [] : addFlex(on.frame, on.held, $.model.within ?? null)),
			display,
		])
	}),
	Turned: DesignPageSpec.update("Turned", ($, { phase, dx, dy, shift }) => {
		const { selected, tell, untold, edit } = scopeOf($)
		const lie = $.model.lie
		if (selected === undefined || lie === null || selected.locked) {
			return $.model
		}
		const began = turnBegan($.model.drag, phase === "start")
		// the handle stands off the layer's own top, itself turned as the layer was when pressed
		const turning = began ?? {
			from: turnOf(selected.styles.rotate),
			reach: lie.height / 2 + TURN_REACH,
			stood: lie.turn,
		}
		const by = along({ turn: turning.stood }, dx, dy)
		const degrees = turned(turning.from, turning.reach, by.dx, by.dy, shift)
		if (phase !== "end") {
			const gesture = { layer: selected.id, styles: { rotate: `${degrees}deg` } }
			return $.evolve({
				drag: dragging($.model.drag, Drag.Turning({ ...turning, said: gesture })),
			}).run(tell(gesture, $.model.aim))
		}
		const value = degrees === 0 ? null : `${degrees}deg`
		const moved = Math.abs(dx) >= 1 || Math.abs(dy) >= 1
		return (
			!moved || value === (selected.styles.rotate ?? null)
				? $.evolve({})
				: edit([{ _tag: "SetStyle", layer: selected.id, prop: "rotate", value }])
		)
			.evolve({ drag: released })
			.run(...untold())
	}),
	DraggedHandle: DesignPageSpec.update(
		"DraggedHandle",
		($, { edge, phase, dx, dy, keep, centre, crop, found }) => {
			const { made, minted, layers, selected, parentOf, tell, untold, whole, edit, beganWith } =
				scopeOf($)
			const zoom = $.model.camera.zoom
			const going = $.model.resizing?.began ?? []
			const began =
				phase === "start" || going[0]?.layer !== selected?.id ? beganWith(found ?? []) : going
			if (selected === undefined || began.length === 0) {
				return $.model
			}
			const pull = { edge, dx: dx / zoom, dy: dy / zoom, centre: centre === true }
			const sizing = { ...pull, keep: keep === true, fine: !whole }
			const [one] = began
			const alone = began.length === 1 ? one : undefined
			const held = cropOf(layers, selected)
			// with ⌘ a picture is cut, and shown cut until it is let go: then it is put in a frame.
			// One in a crop already is sized: the crop is its frame's to change
			const cuts =
				crop === true &&
				alone !== undefined &&
				selected.kind === "image" &&
				cropOf(layers, parentOf(selected)) === undefined
			const sized = cuts
				? cutShown(selected, alone, pull)
				: crop === true && alone !== undefined && held !== undefined
					? recropped(held, alone, pull)
					: alone !== undefined && held !== undefined
						? scaledWith(held, alone, resized(layers, began, sizing))
						: // with ⌘ what is placed in a frame stays where it is on the canvas
							resized(layers, began, { ...sizing, still: crop === true })
			const resizing = { began, sized }
			if (phase !== "end") {
				// the others are told of the selected one; those sized with it they see once kept
				const gesture = { layer: selected.id, styles: sized[0]?.styles ?? {} }
				return $.evolve({
					resizing,
					drag: dragging($.model.drag, Drag.Sizing({ said: gesture })),
				}).run(tell(gesture, $.model.aim))
			}
			const frame = `crop-${minted}`
			const changes = cuts ? cropChanges(selected, alone, pull, frame) : changesOf(sized)
			// a press that moved nothing changes nothing
			return (
				changes.length === 0 || (Math.abs(dx) < 1 && Math.abs(dy) < 1)
					? $.evolve({ resizing: null })
					: edit(changes).evolve({ resizing, ...(cuts ? { selected: frame, made } : {}) })
			)
				.evolve({ drag: released })
				.run(...untold())
		},
	),
	FittedHandle: DesignPageSpec.update("FittedHandle", ($, { edge, fill }) => {
		const { sizedTo } = scopeOf($)
		const sides = pullsOf(edge)
		const axes = [
			...(sides.x === 0 ? [] : ["width" as const]),
			...(sides.y === 0 ? [] : ["height" as const]),
		]
		return sizedTo(axes, fill ? "fill" : "fit").evolve({ resizing: null })
	}),
	PickedSizing: DesignPageSpec.update("PickedSizing", ($, { axis, as }) => {
		const { sizedTo } = scopeOf($)
		return sizedTo([axis], as)
	}),
	ShowedState: DesignPageSpec.update("ShowedState", ($, { state }) => {
		const { selected } = scopeOf($)
		return selected === undefined
			? $.model
			: $.evolve({
					showing: state === null ? null : { layer: selected.id, state },
					picking: null,
					tint: null,
				})
	}),
	ShowedWidth: DesignPageSpec.update("ShowedWidth", ($, { width, from }) => {
		const { stored } = scopeOf($)
		const picked = $.model.selected
		// a part drawn in an instance is in the frame its instance is in
		const layer = picked === null ? undefined : stored.find((each) => each.id === ownerOf(picked))
		const frame = layer === undefined ? undefined : topOf(stored, layer)
		return frame === undefined
			? $.model
			: $.evolve({
					widths: width === null ? null : { frame: frame.id, width, from },
					picking: null,
					tint: null,
				})
	}),
	PickedBorderSide: DesignPageSpec.update("PickedBorderSide", ($, { side }) => {
		const { selected } = scopeOf($)
		return selected === undefined ? $.model : $.evolve({ borderSide: { layer: selected.id, side } })
	}),
	ToggledEachSide: DesignPageSpec.update("ToggledEachSide", ($, { label }) => {
		const open = $.model.eachSide ?? []
		return $.evolve({
			eachSide: open.includes(label) ? open.filter((each) => each !== label) : [...open, label],
		})
	}),
	Recolored: DesignPageSpec.update("Recolored", ($, { from, to, live }) => {
		const { stored, selected, edit } = scopeOf($)
		if (selected === undefined) {
			return $.model
		}
		const tokens = tokensOf(readCanvas($.queries))
		const recolor = { from, to: to.trim() }
		if (!isColor(recolor.to, tokens)) {
			return $.evolve({ error: REFUSED.get("BadStyle") ?? null, recolor: null })
		}
		const next = {
			recolor,
			tint: null,
			// the row open stays open as its color changes
			picking: isPickingUsed($.model.picking) ? pickingOf(from) : $.model.picking,
		}
		const changes = live
			? []
			: recolorChanges(pickedWithin(stored, [selected.id, ...alsoOf($.model)]), recolor, tokens)
		return changes.length === 0 ? $.evolve(next) : edit(changes, "kept").evolve(next)
	}),
	Tinted: DesignPageSpec.update("Tinted", ($, { props, value, live }) => {
		const { selected, tell, untold, typedNow, edit, alongside } = scopeOf($)
		if (selected === undefined) {
			return $.model
		}
		// on the words picked, each color is drawn on them as the picker moves
		const typing = typedNow()
		if (
			typing !== null &&
			typing.part !== null &&
			typing.layer.id === selected.id &&
			props.every((prop) => RUN_PROPS.has(prop))
		) {
			return edit(
				props.map((prop) => ({ _tag: "SetStyle" as const, layer: selected.id, prop, value })),
			)
		}
		const was = shared(selected, props)
		const tint = { layer: selected.id, props, value, was }
		// scrubbed with Keep proportions on, the other side goes with it, drawn as it goes
		const along = alongside(props, value)
		const alongStyles = along === undefined ? {} : { [along.prop]: along.value }
		if (live && value !== was) {
			const gesture = {
				layer: selected.id,
				styles: { ...Object.fromEntries(props.map((prop) => [prop, value])), ...alongStyles },
			}
			return $.evolve({
				tint,
				recolor: null,
				drag: dragging($.model.drag, Drag.Tinting({ said: gesture })),
			}).run(tell(gesture, $.model.aim))
		}
		return (
			value === was
				? $.evolve({ tint })
				: edit([
						...props.map((prop) => ({
							_tag: "SetStyle" as const,
							layer: selected.id,
							prop,
							value,
						})),
						...(along === undefined
							? []
							: [
									{
										_tag: "SetStyle" as const,
										layer: selected.id,
										prop: along.prop,
										value: along.value,
									},
								]),
					]).evolve({ tint })
		)
			.evolve({ drag: released })
			.run(...untold())
	}),
	SetContent: DesignPageSpec.update("SetContent", ($, { content, live }) => {
		const { selected, edit } = scopeOf($)
		if (selected === undefined || (selected.kind !== "shader" && selected.kind !== "control")) {
			return $.model
		}
		const written = { layer: selected.id, content, was: selected.content }
		return live
			? $.evolve({ written })
			: (content === selected.content
					? $.evolve({ written })
					: edit(wordsTypedIn(selected, { content })).evolve({ written })
				).evolve({ typing: null })
	}),
	PressedEyedropper: DesignPageSpec.update("PressedEyedropper", ($) => {
		return $.model.mode._tag === "Typing"
			? $.model
			: $.run(
					PickScreenColor.make({}).pipe(
						Command.map((picked) => DesignPageMessage.PickedScreenColor({ picked })),
					),
				)
	}),
	PickedScreenColor: DesignPageSpec.update("PickedScreenColor", ($, { picked }) => {
		const { layers, selected, edit } = scopeOf($)
		switch (picked._tag) {
			case "PutAway":
				return $.model
			case "Unsupported":
				return $.send(
					ToastProvider,
					showToast({
						id: "eyedropper",
						title: "This browser can't pick a color off the screen",
						variant: "danger",
					}),
				)
			case "Found": {
				const { color } = picked
				if (selected === undefined || readFile($.queries)?.archived === true) {
					return $.run(CopyText.make({ text: color, title: `Copied ${color}` }))
				}
				const ids = new Set([selected.id, ...alsoOf($.model)])
				return edit(
					seen()
						.filter((layer) => ids.has(layer.id))
						.flatMap((layer) => coloredBy(layer, color)),
				).evolve({ tint: null, recolor: null })
			}
		}
	}),
	Wrote: DesignPageSpec.update("Wrote", ($, { content }) => {
		const { selected, edit } = scopeOf($)
		return selected === undefined || content === selected.content
			? $.evolve({ typing: null })
			: edit(wordsTypedIn(selected, reworded(selected, content))).evolve({ typing: null })
	}),
	SwappedIcon: DesignPageSpec.update("SwappedIcon", ($, { icon }) => {
		const { selected, edit } = scopeOf($)
		if (selected === undefined) {
			return $.model
		}
		const now = iconSwapped(selected.content, icon)
		return edit([
			...wordsTypedIn(selected, { content: now }),
			// one called after its icon is called after the new one; a part of an instance has no name of its own
			...(selected.name === iconOf(selected.content) && !selected.id.includes(DRAWN_APART)
				? [
						{
							_tag: "SetLayer" as const,
							layer: selected.id,
							slot: "name" as const,
							value: icon.name,
						},
					]
				: []),
		])
	}),
	Stroked: DesignPageSpec.update("Stroked", ($, { width }) => {
		const { selected, edit } = scopeOf($)
		const box = selected === undefined ? undefined : viewBoxOf(selected.content)
		if (selected === undefined || selected.kind !== "vector" || box === undefined) {
			return $.model
		}
		const set = withStrokeWidth(selected.content, width)
		const changes = refitted(selected, set.content, {
			x: -set.by,
			y: -set.by,
			width: box.width + 2 * set.by,
			height: box.height + 2 * set.by,
		})
		return changes.length === 0 ? $.model : edit(changes)
	}),
	Styled: DesignPageSpec.update("Styled", ($, { props, value }) => {
		const { layers, selected, parentOf, edit, alongside } = scopeOf($)
		if (selected === undefined) {
			return $.model
		}
		const picked = [selected.id, ...alsoOf($.model)]
		// over a box's sides, "8 16" is CSS's shorthand: 8 above and below, 16 at the sides
		const values = sidesOf(props, value)
		const along = alongside(props, value)
		return edit([
			...picked.flatMap((layer) =>
				props.map((prop, index) => {
					const each = values[index] ?? ""
					return {
						_tag: "SetStyle" as const,
						layer,
						prop,
						// a number typed alone is what its property measures in: 56 is 56px
						value: each === "" ? null : withUnit(prop, each),
					}
				}),
			),
			// a width or a height typed is the layer's own: it no longer fills its frame that way
			...picked.flatMap((id) => {
				const [axis] = props
				const layer = layers.find((each) => each.id === id)
				return layer === undefined || value === "" || (axis !== "width" && axis !== "height")
					? []
					: [
							...unfilled(layer, parentOf(layer), axis),
							...(withUnit(axis, value).endsWith("px")
								? keptSize(layer, parentOf(layer), axis)
								: looseSize(layer, parentOf(layer), axis)),
						].flatMap(([prop, to]) =>
							(layer.styles[prop] ?? "") === to
								? []
								: [
										{
											_tag: "SetStyle" as const,
											layer: id,
											prop,
											value: to === "" ? null : to,
										},
									],
						)
			}),
			// with Keep proportions on, the other side goes with the one typed, to keep the shape
			...(along === undefined
				? []
				: [
						{
							_tag: "SetStyle" as const,
							layer: selected.id,
							prop: along.prop,
							value: along.value,
						},
					]),
			// a width or a height typed past the layer's own least or most size takes it along,
			// as one dragged does: see draggedSize
			...picked.flatMap((id) => {
				const [prop] = props
				const to = /^(\d+(?:\.\d+)?)px$/u.exec(withUnit(prop ?? "", value))?.[1]
				if (props.length !== 1 || (prop !== "width" && prop !== "height") || to === undefined) {
					return []
				}
				const styles = layers.find((each) => each.id === id)?.styles ?? {}
				const size = Number(to)
				return Object.entries(
					draggedSize(styles, prop === "width" ? size : null, prop === "height" ? size : null),
				).flatMap(([limit, moved]) =>
					limit === prop
						? []
						: [{ _tag: "SetStyle" as const, layer: id, prop: limit, value: moved }],
				)
			}),
			// a border given a width or a color and no style is drawn: solid, as a stroke is
			...(value === ""
				? []
				: picked.flatMap((id) => {
						const styles = layers.find((each) => each.id === id)?.styles ?? {}
						return props.flatMap((prop) => {
							const [, state = "", side] =
								/^(\w+:)?border-(top|right|bottom|left)-(?:width|color)$/u.exec(prop) ?? []
							const style = `${state}border-${side}-style`
							if ((styles[`border-${side}-style`] ?? "") !== "") {
								return []
							}
							return side === undefined || (styles[style] ?? "") !== ""
								? []
								: [{ _tag: "SetStyle" as const, layer: id, prop: style, value: "solid" }]
						})
					})),
			// a layer placed by its offsets is placed in its frame, which is then their origin
			...(props.includes("position") && value === "absolute" ? anchors(layers, picked) : []),
			// a color dragged before this is drawn while the layer holds what it held before that:
			// set back to exactly that here, the dragged one would be drawn again
		]).evolve({ tint: null, recolor: null })
	}),
	SpacingPulled: DesignPageSpec.update("SpacingPulled", ($, { pull }) => {
		const { selected, tell, untold, edit } = scopeOf($)
		if (pull._tag === "GaveUp") {
			return $.evolve({ drag: released }).run(...untold())
		}
		if (selected === undefined || selected.locked || readFile($.queries)?.archived === true) {
			return $.model
		}
		const { zoom } = $.model.camera
		const moved = along($.model.lie ?? { turn: 0 }, pull.dx / zoom, pull.dy / zoom)
		const { value, styles: spaced } = spacedTo(selected.styles, pull.spacing, {
			...moved,
			alt: pull.alt,
			shift: pull.shift,
			zoom,
		})
		const said = { layer: selected.id, styles: spaced }
		if (pull.phase !== "end") {
			return $.evolve({
				drag: dragging($.model.drag, Drag.Spacing({ spacing: pull.spacing, value, said })),
			}).run(tell(said, $.model.aim))
		}
		const still = Math.abs(pull.dx) < 1 && Math.abs(pull.dy) < 1
		const changes = Object.entries(spaced).flatMap(([prop, now]) =>
			still || selected.styles[prop] === now
				? []
				: [{ _tag: "SetStyle" as const, layer: selected.id, prop, value: now }],
		)
		return (changes.length === 0 ? $.evolve({}) : edit(changes))
			.evolve({ drag: released })
			.run(...untold())
	}),
	PickedFill: DesignPageSpec.update("PickedFill", ($, { file: picked }) => {
		const { selected } = scopeOf($)
		if (selected === undefined) {
			return $.model
		}
		const layer = selected.id
		return picked.type.startsWith("image/")
			? $.evolve({ error: null }).run(
					storedAs($.props.id, picked, (file, reason) =>
						DesignPageMessage.StoredFill({ layer, file, reason }),
					),
				)
			: $.evolve({ error: "Only a picture can fill a layer." })
	}),
	StoredFill: DesignPageSpec.update("StoredFill", ($, { layer, file, reason }) => {
		const { seen, edit } = scopeOf($)
		const state = stateOf($.model.showing, layer)
		if (file === null) {
			return $.evolve({ error: reason ?? "That picture could not be stored." })
		}
		const held = drawnIn(seen(), $.model.showing).find((each) => each.id === layer)
		if (held?.kind === "image") {
			return edit(pictureOf(layer, `/api/files/${file}`))
		}
		const text = held?.kind === "text"
		const fills = [pictured(`/api/files/${file}`), ...readFills(held?.styles ?? {}, text)]
		return edit(
			writeFills(fills, text).map(([prop, value]) => ({
				_tag: "SetStyle" as const,
				layer,
				prop: keyedIn(state, [prop])[0] ?? prop,
				value: value === "" ? null : value,
			})),
		)
	}),
}
