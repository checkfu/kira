import { heightProp } from "./FramePresets.ts"
import { toggled, fromPin, closed, opening } from "./Side.ts"
import { armedOf, Mode, pointsClosed } from "./Mode.ts"
import { alsoOf, isLocked } from "./DesignPageRead.ts"
import { sweptWith, inView } from "./Walk.ts"
import { rulerGuidesIn, rulerGuidesText } from "@kira/board/RulerGuides"
import { guidesAfter } from "./Rulers.ts"
import { DesignPageSpec } from "./DesignPageSpec.ts"
import { scopeOf } from "./DesignPageScope.ts"
import { hintRested } from "./DesignPageParts.ts"

/** What the design page does on each message of the guides group: one handler for each. */
export const guidesUpdates = {
	ReadPlaces: DesignPageSpec.update("ReadPlaces", ($, { places }) => {
		const { framedAs } = scopeOf($)
		return $.evolve({ places, ...($.model.view === null ? {} : framedAs(places, $.model.view)) })
	}),
	Pinned: DesignPageSpec.update("Pinned", ($, { pins }) => {
		return $.evolve({ pins: [...pins] })
	}),
	Screened: DesignPageSpec.update("Screened", ($, { width, height }) => {
		const { selected, edit } = scopeOf($)
		return selected === undefined || width === ""
			? $.model
			: edit([
					{ _tag: "SetStyle", layer: selected.id, prop: "width", value: width },
					{
						_tag: "SetStyle",
						layer: selected.id,
						prop: heightProp(selected.styles),
						value: height,
					},
				]).evolve({ framing: "asked" })
	}),
	LinkedComment: DesignPageSpec.update("LinkedComment", ($, { id }) =>
		$.evolve({ side: opening(id) }),
	),
	ClickedComments: DesignPageSpec.update("ClickedComments", ($) => {
		return $.evolve({ side: toggled })
	}),
	OpenedComment: DesignPageSpec.update("OpenedComment", ($, { id }) => {
		const { opened } = scopeOf($)
		return opened(id)
	}),
	ClickedPin: DesignPageSpec.update("ClickedPin", ($, { comment }) => {
		const { opened } = scopeOf($)
		return opened(comment).evolve({ side: fromPin($.model.side) })
	}),
	CanceledComment: DesignPageSpec.update("CanceledComment", ($) => {
		return $.evolve({ selected: null, side: closed })
	}),
	Marquee: DesignPageSpec.update("Marquee", ($, { box }) => {
		const shape = armedOf($.model.mode)
		return shape === null
			? $.evolve({ marquee: box })
			: $.evolve({
					marquee: box,
					mode: box === null ? Mode.Armed({ shape }) : Mode.Shaping({ shape, box }),
				})
	}),
	Guided: DesignPageSpec.update("Guided", ($, { lines }) => {
		return $.evolve({ guides: [...lines] })
	}),
	Measuring: DesignPageSpec.update("Measuring", ($, { lines }) => {
		return $.evolve({ measures: [...lines] })
	}),
	Marqueed: DesignPageSpec.update("Marqueed", ($, { layers: swept, adds }) => {
		const { layers, pick, pickAll } = scopeOf($)
		const was = [$.model.selected, ...alsoOf($.model)].flatMap((each) => each ?? [])
		const all = sweptWith(layers, was, swept, adds)
		return all.length === 0
			? pick(null, false)
			: pickAll(all).evolve({ mode: pointsClosed, ...hintRested($.model.stacking) })
	}),
	Measured: DesignPageSpec.update("Measured", ($, { box, lie }) => {
		const { view, camera } = $.model
		const sought = box !== null && view !== null && $.model.seeking === $.model.selected
		return sought && $.model.selected !== null
			? $.evolve({ box, lie, seeking: null, camera: inView(camera, view, box) })
			: $.evolve({ box, lie })
	}),
	Computed: DesignPageSpec.update("Computed", ($, { values }) => {
		return $.evolve({ computed: { ...values } })
	}),
	MeasuredAlso: DesignPageSpec.update("MeasuredAlso", ($, { boxes }) => {
		return $.evolve({ alsoBoxes: [...boxes] })
	}),
	MeasuredSpots: DesignPageSpec.update("MeasuredSpots", ($, { spots, held }) => {
		return $.evolve({ spots: [...spots], within: held ?? null })
	}),
	MeasuredLone: DesignPageSpec.update("MeasuredLone", ($, { box }) => {
		return $.evolve({ loneBox: box })
	}),
	MeasuredGuided: DesignPageSpec.update("MeasuredGuided", ($, { box }) => {
		return $.evolve({ guidedBox: box })
	}),
	ToggledGuides: DesignPageSpec.update("ToggledGuides", ($) => {
		return $.evolve({ guidesHidden: $.model.guidesHidden !== true })
	}),
	ToggledRulers: DesignPageSpec.update("ToggledRulers", ($) => {
		return $.evolve({ rulers: $.model.rulers !== true, guiding: null })
	}),
	DraggedGuide: DesignPageSpec.update("DraggedGuide", ($, { axis, was, local, live }) => {
		const { edit, shownPage } = scopeOf($)
		const { camera } = $.model
		const at =
			local === null ? null : Math.round((axis === "x" ? camera.x : camera.y) + local / camera.zoom)
		if (live) {
			return $.evolve({ guiding: { axis, was, at } })
		}
		const page = shownPage()
		const held = rulerGuidesIn(page?.guides)
		const next = guidesAfter(held, { axis, was, at })
		return page === undefined || isLocked($) || rulerGuidesText(next) === rulerGuidesText(held)
			? $.evolve({ guiding: null })
			: edit([
					{
						_tag: "SetPage",
						page: page.id,
						slot: "guides",
						value: rulerGuidesText(next),
					},
				]).evolve({ guiding: null })
	}),
	ToggledPointers: DesignPageSpec.update("ToggledPointers", ($) => {
		return $.evolve({ pointersHidden: $.model.pointersHidden !== true })
	}),
	ToggledPins: DesignPageSpec.update("ToggledPins", ($) => {
		return $.evolve({ pinsHidden: $.model.pinsHidden !== true })
	}),
	GuidesSet: DesignPageSpec.update("GuidesSet", ($, { text }) => {
		const { selected, edit } = scopeOf($)
		return selected === undefined || selected.kind !== "frame" || selected.locked
			? $.model
			: edit([{ _tag: "SetLayer", layer: selected.id, slot: "guides", value: text }])
	}),
}
