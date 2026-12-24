import { foldToggled, openedTo } from "./Folds.ts"
import { readFile, alsoOf, anchors, nudged, comingOf } from "./DesignPageRead.ts"
import { ownerOf } from "@kira/board/Instances"
import { carriedOf } from "./Carried.ts"
import { copiedTo, copiesOf, heldIn, after } from "./Copies.ts"
import { contextMenuClosed } from "../ui/uicontext/components/ContextMenu.ts"
import { layerOfMenuRow } from "./SidePanel.ts"
import { pageOfMenu } from "./Pages.ts"
import { RereadCanvas } from "../Kira.ts"
import { Command } from "effect/ui"
import { DesignPageMessage } from "./DesignPageMessages.ts"
import { released, dragging, Drag } from "./Drag.ts"
import { arranged } from "./Stage.ts"
import { placeBetween } from "@kira/board/Body"
import { canTake } from "./Walk.ts"
import { outOfFlow, carriedInto } from "./Flow.ts"
import { cropOf, covering } from "./Crop.ts"
import { kept } from "./Pixels.ts"
import { constraintOf, shifted } from "./Constraints.ts"
import { canvasOfLayers, instanced, inserted, detached } from "./Components.ts"
import { combined, givenSet, removed, resetPart, resetSlots } from "@kira/board/InstanceEdits"
import { codeOf } from "./CopyAs.ts"
import { droppedTogether, engineCanvas, pageOf, stays } from "./Layers.ts"
import { siteOrigin } from "../SiteOrigin.ts"
import { DesignPageSpec } from "./DesignPageSpec.ts"
import { cameraUpdates } from "./DesignPageCamera.ts"
import { scopeOf } from "./DesignPageScope.ts"
import { hintRested } from "./DesignPageParts.ts"

/** What the design page does on each message of the layers group: one handler for each. */
export const layersUpdates = {
	ReadFolds: DesignPageSpec.update("ReadFolds", ($, { folded }) => {
		return $.evolve({ folded: [...folded] })
	}),
	ToggledFold: DesignPageSpec.update("ToggledFold", ($, { frame }) => {
		const { folds, fold } = scopeOf($)
		return fold(foldToggled(folds, frame))
	}),
	ShownPicked: DesignPageSpec.update("ShownPicked", ($, { layer }) => {
		const { layers, folds, fold } = scopeOf($)
		return fold(openedTo(folds, layers, layer)).evolve({
			rowTo: { layer, count: ($.model.rowTo?.count ?? 0) + 1 },
		})
	}),
	ToggledFlag: DesignPageSpec.update("ToggledFlag", ($, { layer, slot }) => {
		const { layers, edit } = scopeOf($)
		const held = layers.find((each) => each.id === layer)
		if (held === undefined || readFile($.queries)?.archived === true) {
			return $.model
		}
		if (held[slot] === undefined) {
			return $.model
		}
		return edit([{ _tag: "SetLayer", layer, slot, value: held[slot] ? "" : "1" }])
	}),
	ClickedResetSlots: DesignPageSpec.update("ClickedResetSlots", ($, { path }) => {
		const { made, minted, stored, selected, edit } = scopeOf($)
		if (selected === undefined || selected.master === null) {
			return $.model
		}
		const changes = resetSlots(
			canvasOfLayers(stored),
			selected.id,
			path ?? undefined,
			`r${minted}-`,
		)
		return changes.length === 0 ? $.model : edit(changes, "kept").evolve({ made })
	}),
	DraggedOver: DesignPageSpec.update("DraggedOver", ($, { mark }) => {
		return $.evolve({ drop: mark })
	}),
	DroppedLayer: DesignPageSpec.update("DroppedLayer", ($, drop) => {
		const { minted, stored, storedOf, layers, edit, addCopies } = scopeOf($)
		const layer = ownerOf(drop.layer)
		const own = layers.find((each) => each.id === layer)
		if (drop.copy === true) {
			const spot =
				own === undefined || readFile($.queries)?.archived === true
					? undefined
					: copiedTo(layers, own, ownerOf(drop.over), drop.where)
			if (own === undefined || spot === undefined) {
				return $.model
			}
			const { changes, made: copies } = copiesOf(
				stored,
				[{ layer: storedOf(own), spot }],
				`copy-${minted}`,
			)
			return addCopies(changes, copies)
		}
		// one of the layers picked takes the others with it; a locked layer stays where it is
		const picked = [$.model.selected, ...alsoOf($.model)].flatMap((id) =>
			id === null ? [] : [ownerOf(id)],
		)
		const going = new Set(
			(picked.includes(layer) ? picked : [layer]).filter(
				(id) => layers.find((each) => each.id === id)?.locked === false,
			),
		)
		const over = ownerOf(drop.over)
		const moves = droppedTogether(layers, going, over, drop.where).filter((move) => {
			// a landing where it already stands changes nothing, and keeps no line of history
			const was = layers.find((each) => each.id === move.layer)
			const parent = "parent" in move.home ? move.home.parent : null
			const page = "page" in move.home ? move.home.page : null
			return (
				was === undefined || was.parent !== parent || was.page !== page || was.place !== move.place
			)
		})
		return moves.length === 0 ||
			over === layer ||
			own?.locked !== false ||
			readFile($.queries)?.archived === true
			? $.model
			: edit(moves.map((move) => ({ _tag: "MoveLayer" as const, ...move })))
	}),
	LetGo: DesignPageSpec.update("LetGo", ($, { layer, over, where }) => {
		const { layers } = scopeOf($)
		return stays(layers, ownerOf(layer), over === null ? null : ownerOf(over), where)
			? $.evolve({ stacking: "saying" })
			: $.model
	}),
	PressedDuplicate: DesignPageSpec.update("PressedDuplicate", ($) => {
		const { duplicate } = scopeOf($)
		return duplicate()
	}),
	CutLayer: DesignPageSpec.update("CutLayer", ($) => {
		const { made, minted, layers, selected, edit } = scopeOf($)
		if (selected === undefined || readFile($.queries)?.archived === true) {
			return $.model
		}
		const gone = [selected.id, ...alsoOf($.model)].filter(
			(id) => layers.find((each) => each.id === id)?.locked === false,
		)
		// the frame it was cut from is what stays selected: a paste then goes back into it. With
		// nothing selected the paste would aim at the bare page, which takes only frames
		return gone.length === 0
			? $.model
			: edit(removed(canvasOfLayers(layers), gone, `x${minted}-`).ops).evolve({
					selected: gone.includes(selected.parent ?? "") ? null : selected.parent,
					made,
				})
	}),
	ClickedDuplicate: DesignPageSpec.update("ClickedDuplicate", ($) => {
		const { duplicate } = scopeOf($)
		return duplicate()
	}),
	PickedLayer: DesignPageSpec.update("PickedLayer", ($, { layer, shift }) => {
		const { pick } = scopeOf($)
		return pick(layer, shift)
	}),
	PressedLayer: DesignPageSpec.update("PressedLayer", ($, { layer, shift }) => {
		const { pick, layers } = scopeOf($)
		const owner = layer === null ? null : carriedOf(layers, ownerOf(layer))
		const group = [$.model.selected, ...alsoOf($.model)]
		// a press picks what is under it, a part of an instance among them; a shift press that
		// joins what an instance draws gathers the instance instead
		return !shift && owner !== null && group.length > 1 && group.includes(owner)
			? $.evolve({
					selected: owner,
					also: {
						with: owner,
						layers: group.flatMap((each) => (each === null || each === owner ? [] : [each])),
					},
					...hintRested($.model.stacking),
				})
			: // a part of an instance is picked as it is; any other layer is picked as what a press on it
				// carries: the frame made about it, while that frame holds only it
				pick(layer !== null && ownerOf(layer) !== layer ? layer : owner, shift)
	}),
	SearchedComponents: DesignPageSpec.update("SearchedComponents", ($, { text }) => {
		return $.evolve({ componentFind: text })
	}),
	ClickedUpdateInCode: DesignPageSpec.update("ClickedUpdateInCode", ($) => {
		const { copyPrompt, selected, canvas } = scopeOf($)
		const component = selected !== undefined && selected.component ? selected : undefined
		const source = component?.source
		if (component === undefined || source === undefined || source === null) {
			return $.model
		}
		const drawn = engineCanvas(canvas)
		const layer = drawn.layers.get(component.id)
		const code = layer === undefined ? undefined : codeOf(drawn, layer, "react", siteOrigin())
		if (code === undefined) {
			return $.model
		}
		return copyPrompt(
			`Update the design component ${component.name} in ${source.path} (export ${source.export}): ` +
				`keep it in step with this drawing.\n\n${code}`,
		)
	}),
	PickedInstances: DesignPageSpec.update("PickedInstances", ($, { component }) => {
		const { layers, shownPage } = scopeOf($)
		const on = layers.filter(
			(each) =>
				!each.deleted && each.master === component && each.page === (shownPage()?.id ?? null),
		)
		if (on.length === 0) {
			return $.model
		}
		// the instances alone, as many as the count says: the component is not one of them
		const [first, ...rest] = on
		return first === undefined
			? $.model
			: $.evolve({
					selected: first.id,
					also: { with: first.id, layers: rest.map((each) => each.id) },
				})
	}),
	Hovered: DesignPageSpec.update("Hovered", ($, { layer }) => {
		return $.evolve({ hovered: layer })
	}),
	Listed: DesignPageSpec.update("Listed", ($, { layers: under }) => {
		return $.evolve({ choice: { menu: $.model.choice?.menu ?? contextMenuClosed, under } })
	}),
	AskedMenu: DesignPageSpec.update("AskedMenu", ($, { layer }) => {
		const { menuFor } = scopeOf($)
		return menuFor(layer === null ? null : ownerOf(layer))
	}),
	ChangedChoice: DesignPageSpec.update("ChangedChoice", ($, { menu }) => {
		const { menuFor } = scopeOf($)
		const row = menu.open ? layerOfMenuRow(menu.target) : null
		const opened = row === null ? $.evolve({}) : menuFor(row)
		// closed, it forgets what was under the pointer: it is the layer menu again
		const under =
			menu.open && row === null && pageOfMenu(menu.target) === null
				? ($.model.choice?.under ?? [])
				: []
		return opened.evolve({ choice: { menu, under } })
	}),
	TappedLayer: DesignPageSpec.update("TappedLayer", ($, { layer }) => {
		const { pick, layers } = scopeOf($)
		const owner = carriedOf(layers, ownerOf(layer))
		return alsoOf($.model).length > 0 && $.model.selected === owner ? pick(owner, false) : $.model
	}),
	ToggledAbsolute: DesignPageSpec.update("ToggledAbsolute", ($) => {
		const { toggleAbsolute } = scopeOf($)
		return toggleAbsolute()
	}),
	Aligned: DesignPageSpec.update("Aligned", ($, { how }) => {
		const { alignTo } = scopeOf($)
		return alignTo(how)
	}),
	Nudged: DesignPageSpec.update("Nudged", ($) => {
		return $.set($.model).run(
			RereadCanvas.make({ id: $.props.id }).pipe(Command.as(DesignPageMessage.Reread())),
		)
	}),
	TypedFind: DesignPageSpec.update("TypedFind", ($, { text }) => {
		return $.evolve({ find: text })
	}),
	SteppedRow: DesignPageSpec.update("SteppedRow", ($, { layer, shift }) => {
		const { pick } = scopeOf($)
		return pick(layer, shift).evolve({ stepped: layer })
	}),
	// the row the key was heard on may be drawn again (a group made, a frame taken apart): the
	// caret goes on to the row of what is picked after it, so the next key is heard there too
	PressedRowKey: DesignPageSpec.update("PressedRowKey", ($, pressed) => {
		const heard = cameraUpdates.PressedStageKey($, { ...pressed, _tag: "PressedStageKey" })
		const step = "evolve" in heard ? heard : $.set(heard)
		return step.evolve({ stepped: step.model.selected })
	}),
	TogglePicker: DesignPageSpec.update("TogglePicker", ($, { prop }) => {
		const { untold } = scopeOf($)
		return $.evolve({ picking: prop, tint: null, recolor: null, drag: released }).run(...untold())
	}),
	MovedInto: DesignPageSpec.update("MovedInto", ($, { frame }) => {
		const { layers, pickedLayers, edit } = scopeOf($)
		// a locked layer stays where it is, and one in that frame already keeps its place there
		const going = pickedLayers().filter((each) => !each.locked && each.parent !== frame)
		const moves = droppedTogether(layers, new Set(going.map(({ id }) => id)), frame, "inside")
		return moves.length === 0
			? $.model
			: edit(moves.map((move) => ({ _tag: "MoveLayer" as const, ...move })))
	}),
	Freed: DesignPageSpec.update("Freed", ($, { frame, spot }) => {
		const { layers, edit } = scopeOf($)
		const own = layers.find((each) => each.id === spot.layer)
		if (
			own === undefined ||
			own.locked ||
			readFile($.queries)?.archived === true ||
			!canTake(layers, frame, own.id)
		) {
			return $.model
		}
		const last = arranged(layers, own.page ?? undefined)
			.inside(frame)
			.at(-1)
		return edit([
			...(own.parent === frame
				? []
				: [
						{
							_tag: "MoveLayer" as const,
							layer: own.id,
							home: { parent: frame },
							place: placeBetween(last?.place ?? "", null),
						},
					]),
			...outOfFlow([own], [spot]),
			...anchors([...layers, { id: own.id, parent: frame, styles: {} }], [own.id]),
		])
	}),
	MovedLayer: DesignPageSpec.update(
		"MovedLayer",
		($, { layer, phase, dx, dy, from, copy, into: entered }) => {
			const scope = scopeOf($)
			const { minted, layers, stored, storedOf } = scope
			const { parentOf, tell, untold, whole, edit, addCopies } = scope
			const zoom = $.model.camera.zoom
			// A layer its frame lays out followed the pointer for now: it is drawn where it was
			// taken, and comes back when the carry ends, since only the landing is kept.
			if (from === undefined) {
				if (phase === "end") {
					return $.evolve({ drag: released }).run(...untold())
				}
				const following = {
					layer,
					styles: { transform: `translate(${dx / zoom}px, ${dy / zoom}px)` },
				}
				return $.evolve({
					drag: dragging($.model.drag, Drag.Moving({ said: following, along: [] })),
				}).run(tell(following, $.model.aim))
			}
			const crop = cropOf(layers, parentOf(layers.find((each) => each.id === layer)))
			// a picture carried in its crop is put right under it: it stays in it, and covers it
			const into = crop === undefined ? entered : null
			const to = {
				left: kept(from.x + dx / zoom, whole),
				top: kept(from.y + dy / zoom, whole),
			}
			const { left, top } = crop === undefined ? to : covering(crop, to)
			// the layers picked with it, placed by offsets in pixels and not locked, go as far
			const along = nudged(
				$.model.selected === layer
					? layers.filter((each) => each.id !== layer && alsoOf($.model).includes(each.id))
					: [],
				{ x: kept(dx / zoom, whole), y: kept(dy / zoom, whole) },
			)
			const carried = [...new Set(along.map((change) => change.layer))].map((id) => ({
				layer: id,
				styles: Object.fromEntries(
					along.flatMap((change) =>
						change._tag === "SetStyle" && change.layer === id
							? [[change.prop, change.value ?? ""]]
							: [],
					),
				),
			}))
			const own = layers.find((each) => each.id === layer)
			const was = own?.styles ?? {}
			const by = { x: kept(dx / zoom, whole), y: kept(dy / zoom, whole) }
			// kept to another edge than its frame's left or top, it goes as far by that one
			const gesture = {
				layer,
				styles: {
					...(constraintOf(was, "x") === "start"
						? { left: `${left}px` }
						: shifted(was, "x", by.x, by.x)),
					...(constraintOf(was, "y") === "start"
						? { top: `${top}px` }
						: shifted(was, "y", by.y, by.y)),
				},
			}
			// with alt the layers stay, and copies of them go that far, each just over its own
			if (copy === true) {
				const going = [gesture, ...carried]
				const { changes, made: copies } = copiesOf(
					stored,
					going.flatMap(({ layer: id, styles }) => {
						const own = layers.find((each) => each.id === id)
						return own === undefined || heldIn(layers, own, going)
							? []
							: [{ layer: storedOf(own), spot: { ...after(layers, own), styles } }]
					}),
					`copy-${minted}`,
				)
				return phase === "end"
					? addCopies(changes, copies).run(...untold())
					: $.evolve({
							drag: dragging($.model.drag, Drag.Copying({ layers: [...comingOf(changes)] })),
						}).run(tell(null, $.model.aim))
			}
			if (phase !== "end") {
				return $.evolve({
					drag: dragging($.model.drag, Drag.Moving({ said: gesture, along: carried })),
				}).run(tell(gesture, $.model.aim))
			}
			// carried alone into another frame, it goes there
			const { lie } = $.model
			const size = lie === null ? undefined : { width: lie.width / zoom, height: lie.height / zoom }
			if (
				into !== undefined &&
				into !== null &&
				own !== undefined &&
				!own.locked &&
				alsoOf($.model).length === 0 &&
				canTake(layers, into.frame, layer)
			) {
				return edit([
					...carriedInto(
						own,
						// one kept to the middle is drawn half its size before its left or top
						{
							left: left - (constraintOf(was, "x") === "center" ? (size?.width ?? 0) / 2 : 0),
							top: top - (constraintOf(was, "y") === "center" ? (size?.height ?? 0) / 2 : 0),
						},
						into,
						arranged(layers, own.page ?? undefined).inside(into.frame),
						size,
					),
					...(into.slot === null
						? anchors([...layers, { id: layer, parent: into.frame, styles: {} }], [layer])
						: []),
				])
					.evolve({ drag: released })
					.run(...untold())
			}
			const placed = Object.entries(gesture.styles).filter(([prop, value]) => was[prop] !== value)
			const changes = [
				...placed.map(([prop, value]) => ({
					_tag: "SetStyle" as const,
					layer,
					prop,
					value,
				})),
				...along,
			]
			return (changes.length === 0 ? $.evolve({}) : edit(changes))
				.evolve({ drag: released })
				.run(...untold())
		},
	),
	ToggledComponent: DesignPageSpec.update("ToggledComponent", ($) => {
		const { toggleComponent, layers, selected } = scopeOf($)
		// instances of it draw it: stopping is asked about, and detaches them all on a yes
		const used =
			selected !== undefined &&
			selected.component &&
			layers.some((each) => !each.deleted && each.master === selected.id)
		return used ? $.evolve({ stopComponent: selected.id }) : toggleComponent()
	}),
	ConfirmedStopComponent: DesignPageSpec.update("ConfirmedStopComponent", ($) => {
		const { made, minted, stored, edit } = scopeOf($)
		// what was asked about when the dialog opened, not what is picked now
		const stopping = $.model.stopComponent
		if (stopping === undefined) {
			return $.model
		}
		const instances = stored.filter((each) => !each.deleted && each.master === stopping)
		const changes = [
			...instances.flatMap((each, at) => detached(stored, each, `${stopping}-d${minted}-${at}-`)),
			{ _tag: "SetLayer" as const, layer: stopping, slot: "component" as const, value: "" },
		]
		return edit(changes, "kept").evolve({ made, stopComponent: undefined })
	}),
	CanceledStopComponent: DesignPageSpec.update("CanceledStopComponent", ($) => {
		return $.evolve({ stopComponent: undefined })
	}),
	ClickedResetPart: DesignPageSpec.update("ClickedResetPart", ($, { path }) => {
		const { made, minted, stored, selected, edit } = scopeOf($)
		if (selected === undefined || selected.master === null) {
			return $.model
		}
		const changes = resetPart(canvasOfLayers(stored), selected.id, path, `p${minted}-`)
		return changes.length === 0 ? $.model : edit(changes, "kept").evolve({ made })
	}),
	ClickedResetInstance: DesignPageSpec.update("ClickedResetInstance", ($) => {
		const { resetted } = scopeOf($)
		return resetted()
	}),
	ChangedPropValue: DesignPageSpec.update("ChangedPropValue", ($, { prop, value }) => {
		const { made, minted, selected, edit } = scopeOf($)
		if (selected === undefined || selected.master === null) {
			return $.model
		}
		const changes = givenSet(selected.id, prop, value ?? null, `g${minted}-`)
		return changes.length === 0 ? $.model : edit(changes, "kept").evolve({ made })
	}),
	CombinedVariants: DesignPageSpec.update("CombinedVariants", ($) => {
		const { made, minted, stored, selected, edit } = scopeOf($)
		const picks = selected === undefined ? [] : [selected.id, ...alsoOf($.model)]
		if (picks.length < 2) {
			return $.model
		}
		const changes = combined(canvasOfLayers(stored), picks, "Variant", `v${minted}`)
		return changes.length === 0 ? $.model : edit(changes, "kept").evolve({ made })
	}),
	PushedToComponent: DesignPageSpec.update("PushedToComponent", ($) => {
		const { pushedInstance } = scopeOf($)
		return pushedInstance()
	}),
	AddedInstance: DesignPageSpec.update("AddedInstance", ($) => {
		const { made, minted, stored, storedOf, selected, edit } = scopeOf($)
		if (selected === undefined || (!selected.component && selected.master === null)) {
			return $.model
		}
		const fresh = `${selected.id}-i${minted}`
		return edit(instanced(stored, storedOf(selected), fresh)).evolve({ selected: fresh, made })
	}),
	InsertedInstance: DesignPageSpec.update("InsertedInstance", ($, { component: id }) => {
		const { made, minted, layers, selected, edit, shownPage } = scopeOf($)
		const component = layers.find((each) => each.id === id && each.component && !each.deleted)
		const home = shownPage()
		if (component === undefined || home === undefined) {
			return $.model
		}
		// in the middle of what the stage shows, each a step from the last so two never hide one
		// another; unmeasured, a little in from the page's corner
		const { camera, view } = $.model
		const step = (made % 8) * 24
		const spot = {
			x: (view === null ? camera.x + 48 : camera.x + view.width / 2 / camera.zoom - 100) + step,
			y: (view === null ? camera.y + 48 : camera.y + view.height / 2 / camera.zoom - 100) + step,
		}
		const fresh = `${id}-i${minted}`
		// a frame picked holds it, laying it out; an instance's parts are not its own to add to
		const into = selected?.kind === "frame" && selected.master === null ? selected : undefined
		return edit(inserted(layers, component, fresh, { page: home.id, spot, into })).evolve({
			selected: fresh,
			made,
		})
	}),
	PutIcon: DesignPageSpec.update("PutIcon", ($, { html }) =>
		scopeOf($).pastedHtml(html, $.model.over ?? null),
	),
	DroppedIcon: DesignPageSpec.update("DroppedIcon", ($, { html, frame }) =>
		frame === null
			? $.evolve({ error: "An icon goes in a frame: let go of it over one." })
			: scopeOf($).paste({ parent: frame }, html),
	),
	DroppedComponent: DesignPageSpec.update(
		"DroppedComponent",
		($, { component: id, x, y, frame }) => {
			const { made, minted, layers, edit, shownPage } = scopeOf($)
			const component = layers.find((each) => each.id === id && each.component && !each.deleted)
			const home = shownPage()
			if (component === undefined || home === undefined) {
				return $.model
			}
			const { camera } = $.model
			const spot = { x: camera.x + x / camera.zoom, y: camera.y + y / camera.zoom }
			const fresh = `${id}-i${minted}`
			// a frame it is let go on holds it, laying it out; an instance's parts are not its own to add to
			const held = layers.find((each) => each.id === frame && !each.deleted)
			const into = held?.kind === "frame" && held.master === null ? held : undefined
			return edit(inserted(layers, component, fresh, { page: home.id, spot, into })).evolve({
				selected: fresh,
				made,
			})
		},
	),
	WentToComponent: DesignPageSpec.update("WentToComponent", ($) => {
		const { layers, selected } = scopeOf($)
		const component = layers.find((each) => each.id === selected?.master && !each.deleted)
		return component === undefined
			? $.model
			: $.evolve({
					selected: component.id,
					page: pageOf(layers, component) ?? $.model.page,
				})
	}),
	Detached: DesignPageSpec.update("Detached", ($) => {
		const { detachedInstance } = scopeOf($)
		return detachedInstance()
	}),
}
