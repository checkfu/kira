import { arranged } from "./Stage.ts"
import { topOf } from "./Layers.ts"
import { Mode, presentingOf, presented } from "./Mode.ts"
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
	TriedChoice: DesignPageSpec.update("TriedChoice", ($, { trial }) => {
		const showing = presentingOf($.model.mode)
		return showing === null ? $.model : $.evolve({ mode: Mode.Presenting({ ...showing, trial }) })
	}),
	TriedMode: DesignPageSpec.update("TriedMode", ($, { mode }) => {
		const showing = presentingOf($.model.mode)
		return showing === null ? $.model : $.evolve({ mode: Mode.Presenting({ ...showing, mode }) })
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
				mode: Mode.Presenting({ ...showing, trail: showing.trail.slice(0, -1) }),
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
