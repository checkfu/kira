import { arranged } from "./Stage.ts"
import { topOf } from "./Layers.ts"
import { Mode, playEnded, presentingOf, presented } from "./Mode.ts"
import { broughtIn, stillThere } from "./DesignPageRead.ts"
import { backToCanvas } from "./DesignPageParts.ts"
import { presentKey } from "./Present.ts"
import { DesignPageSpec } from "./DesignPageSpec.ts"
import { scopeOf } from "./DesignPageScope.ts"

/** What the design page does on each message of the present group: one handler for each. */
export const presentUpdates = {
	ClickedPresent: DesignPageSpec.update("ClickedPresent", ($) => {
		const { layers, selected, enter, shownPage } = scopeOf($)
		const shown = shownPage()
		const { tops } = arranged(layers, shown?.id)
		if (tops.length === 0) {
			return $.model
		}
		const top = selected === undefined ? undefined : topOf(layers, selected)
		const at = tops.findIndex((each) => each.id === top?.id)
		return enter(Mode.Presenting({ at: Math.max(0, at), trail: [] }))
	}),
	ClickedPlay: DesignPageSpec.update("ClickedPlay", ($, { frame }) => scopeOf($).play(frame)),
	PlayPlaced: DesignPageSpec.update("PlayPlaced", ($, { box }) => {
		const { mode, view, camera } = $.model
		return mode._tag !== "Playing" || !mode.arriving
			? $.model
			: $.evolve({
					mode: Mode.Playing({ ...mode, arriving: false }),
					camera: view === null ? camera : broughtIn(camera, box, view),
				})
	}),
	PlayFollowed: DesignPageSpec.update("PlayFollowed", ($, { frame }) => {
		const { mode } = $.model
		return mode._tag !== "Playing" ? $.model : scopeOf($).playOn(frame, [...mode.trail, mode.frame])
	}),
	PlayBack: DesignPageSpec.update("PlayBack", ($) => {
		const { mode } = $.model
		const { layers, playOn } = scopeOf($)
		const trail = mode._tag === "Playing" ? stillThere(layers, mode.trail) : []
		const back = trail.at(-1)
		return back === undefined ? $.model : playOn(back, trail.slice(0, -1))
	}),
	PlayStopped: DesignPageSpec.update("PlayStopped", ($) =>
		$.evolve({ mode: playEnded }).run(backToCanvas()),
	),
	PressedOffPlay: DesignPageSpec.update("PressedOffPlay", ($) => $.evolve({ mode: playEnded })),
	TriedChoice: DesignPageSpec.update("TriedChoice", ($, { trial }) => {
		const showing = presentingOf($.model.mode)
		return showing === null ? $.model : $.evolve({ mode: Mode.Presenting({ ...showing, trial }) })
	}),
	TriedMode: DesignPageSpec.update("TriedMode", ($, { mode }) => {
		const showing = presentingOf($.model.mode)
		return showing === null ? $.model : $.evolve({ mode: Mode.Presenting({ ...showing, mode }) })
	}),
	TriedWidth: DesignPageSpec.update("TriedWidth", ($, { width }) => {
		const showing = presentingOf($.model.mode)
		return showing === null ? $.model : $.evolve({ mode: Mode.Presenting({ ...showing, width }) })
	}),
	ClosedPresent: DesignPageSpec.update("ClosedPresent", ($) => {
		return $.evolve({ mode: presented })
	}),
	PressedPresentKey: DesignPageSpec.update("PressedPresentKey", ($, { key }) => {
		const { layers, shownPage } = scopeOf($)
		const showing = presentingOf($.model.mode)
		if (showing === null) {
			return $.model
		}
		// Escape goes back along the links followed before it ends the presentation
		if (key === "Escape" && showing.trail.length > 0) {
			return $.evolve({
				mode: Mode.Presenting({
					...showing,
					trail: stillThere(layers, showing.trail.slice(0, -1)),
				}),
			})
		}
		const { tops } = arranged(layers, shownPage()?.id)
		const next = presentKey(showing.at, key, tops.length)
		return next === undefined
			? $.model
			: $.evolve({
					mode: next === null ? Mode.Idle() : Mode.Presenting({ ...showing, at: next, trail: [] }),
				})
	}),
}
