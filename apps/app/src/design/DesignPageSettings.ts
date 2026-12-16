import { KeepDeepPick } from "./Reach.ts"
import { Command } from "effect/ui"
import { KeepFarNudge } from "./Nudge.ts"
import { KeepNumberZoom } from "./NumberZoom.ts"
import { KeepCalmBots } from "./AtWork.ts"
import { DesignPageSpec } from "./DesignPageSpec.ts"
import { scopeOf } from "./DesignPageScope.ts"

/** What the design page does on each message of the settings group: one handler for each. */
export const settingsUpdates = {
	ReadDeepPick: DesignPageSpec.update("ReadDeepPick", ($, { on }) => {
		return $.evolve({ deep: on })
	}),
	ToggledDeepPick: DesignPageSpec.update("ToggledDeepPick", ($) => {
		const on = $.model.deep !== true
		return $.evolve({ deep: on }).run(KeepDeepPick.make({ on }).pipe(Command.asNoop))
	}),
	ReadFarNudge: DesignPageSpec.update("ReadFarNudge", ($, { px }) => {
		return $.evolve({ farNudge: px })
	}),
	SetFarNudge: DesignPageSpec.update("SetFarNudge", ($, { px }) => {
		return $.evolve({ farNudge: px }).run(KeepFarNudge.make({ px }).pipe(Command.asNoop))
	}),
	ShownNudge: DesignPageSpec.update("ShownNudge", ($, { open }) => {
		return $.evolve({ nudging: open })
	}),
	ReadPixels: DesignPageSpec.update("ReadPixels", ($, { off }) => {
		return $.evolve({ pixelsOff: off })
	}),
	ToggledPixels: DesignPageSpec.update("ToggledPixels", ($, { choice }) => {
		const { togglePixels } = scopeOf($)
		return togglePixels(choice)
	}),
	ReadNumberZoom: DesignPageSpec.update("ReadNumberZoom", ($, { on }) => {
		return $.evolve({ digits: on })
	}),
	ToggledNumberZoom: DesignPageSpec.update("ToggledNumberZoom", ($) => {
		const on = $.model.digits !== true
		return $.evolve({ digits: on }).run(KeepNumberZoom.make({ on }).pipe(Command.asNoop))
	}),
	ReadCalmBots: DesignPageSpec.update("ReadCalmBots", ($, { on }) => {
		return $.evolve({ calm: on })
	}),
	ToggledCalmBots: DesignPageSpec.update("ToggledCalmBots", ($) => {
		const on = $.model.calm !== true
		return $.evolve({ calm: on }).run(KeepCalmBots.make({ on }).pipe(Command.asNoop))
	}),
}
