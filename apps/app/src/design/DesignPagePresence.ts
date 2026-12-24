import { heard, waited } from "./AtWork.ts"
import { DrawLook } from "../Kira.ts"
import { alsoOf, readFile } from "./DesignPageRead.ts"
import { Command } from "effect/ui"
import { DesignPageMessage, CanvasPoint } from "./DesignPageMessages.ts"
import { saidOf } from "./Drag.ts"
import { Schema, Option } from "effect"
import { Following, ledToFrame, pointsHeard, stillHere } from "./Follow.ts"
import { panelsAsked } from "./Panels.ts"
import { Side, shown } from "./Side.ts"
import { Mode, disarmed } from "./Mode.ts"
import { HtmlCommand } from "effect/ui/html"
import { WordsField, WORDS_MOST, wordsSaid, saidEnded } from "./CursorChat.ts"
import { commentAt, placeLeft } from "./CommentTool.ts"
import { DesignPageSpec } from "./DesignPageSpec.ts"
import { scopeOf } from "./DesignPageScope.ts"
import { backToCanvas, hintRested } from "./DesignPageParts.ts"

/** What the design page does on each message of the presence group: one handler for each. */
export const presenceUpdates = {
	Viewed: DesignPageSpec.update("Viewed", ($, view) => {
		const { framedAs } = scopeOf($)
		return $.evolve({ view, ...framedAs($.model.places, view) })
	}),
	BotWorked: DesignPageSpec.update("BotWorked", ($, said) => {
		const atWork = heard($.model.atWork ?? [], said)
		return $.evolve({ atWork, following: stillHere($.model.following, $.model.here, atWork) })
	}),
	BotWaited: DesignPageSpec.update("BotWaited", ($, over) => {
		const atWork = waited($.model.atWork ?? [], over)
		return $.evolve({ atWork, following: stillHere($.model.following, $.model.here, atWork) })
	}),
	Reread: DesignPageSpec.update("Reread", ($) => {
		return $.model
	}),
	AskedLook: DesignPageSpec.update("AskedLook", ($, { look }) => {
		const { selected } = scopeOf($)
		return $.set($.model).run(
			DrawLook.make({
				look,
				selected: selected === undefined ? [] : [selected.id, ...alsoOf($.model)],
			}).pipe(Command.as(DesignPageMessage.LookDrawn())),
		)
	}),
	LookDrawn: DesignPageSpec.update("LookDrawn", ($) => {
		return $.model
	}),
	Here: DesignPageSpec.update("Here", ($, { people }) => {
		return $.evolve({
			here: people,
			points: (points) => points.filter((point) => people.includes(point.from)),
			following: stillHere($.model.following, people, $.model.atWork ?? []),
		})
	}),
	MovedPointer: DesignPageSpec.update("MovedPointer", ($, { at, over }) => {
		const { tell } = scopeOf($)
		const { camera } = $.model
		const aim =
			at === null
				? null
				: {
						x: Math.round(at.x / camera.zoom + camera.x),
						y: Math.round(at.y / camera.zoom + camera.y),
					}
		return $.evolve({ aim, over: over ?? null }).run(tell(saidOf($.model.drag), aim))
	}),
	Pointed: DesignPageSpec.update("Pointed", ($) => {
		return $.model
	}),
	PointedBy: DesignPageSpec.update("PointedBy", ($, { from, tab, at }) => {
		const { follows, led } = scopeOf($)
		const read = Schema.decodeUnknownOption(CanvasPoint)(at)
		const points = pointsHeard($.model.points, { from, tab }, Option.getOrNull(read))
		const leader = follows()
		return $.evolve({
			points,
			// heard from someone else, whoever is followed has gone nowhere
			...(leader === null ? led(null, points) : {}),
			...(leader?._tag === "Person" && leader.person === from ? led(from, points) : {}),
		})
	}),
	AskedPanels: DesignPageSpec.update("AskedPanels", ($, { panels }) => {
		return $.evolve({
			panels: panelsAsked($.model.panels ?? "shown", panels),
			side: Side.Inspector(),
		})
	}),
	ShowedPanels: DesignPageSpec.update("ShowedPanels", ($) => {
		return $.evolve({ panels: "shown" })
	}),
	PressedPerson: DesignPageSpec.update("PressedPerson", ($, { person }) => {
		const { follows, led } = scopeOf($)
		const leader = follows()
		const pressed = leader?._tag === "Person" && leader.person === person
		return $.evolve(led(pressed ? null : person, $.model.points))
	}),
	PressedBot: DesignPageSpec.update("PressedBot", ($, { bot }) => {
		const { follows, ledByBot } = scopeOf($)
		const leader = follows()
		return leader?._tag === "Bot" && leader.bot === bot
			? $.evolve({ following: null })
			: $.evolve(ledByBot(bot))
	}),
	MeasuredLed: DesignPageSpec.update("MeasuredLed", ($, measured) => {
		const { follows } = scopeOf($)
		const leader = follows()
		const { view } = $.model
		if (leader?._tag !== "Bot" || view === null) {
			return $.model
		}
		const camera = ledToFrame(leader, measured, view)
		return camera === undefined
			? $.model
			: $.evolve({ camera, following: { ...leader, frame: measured.frame, camera } })
	}),
	StoppedFollowing: DesignPageSpec.update("StoppedFollowing", ($) => {
		return $.evolve({ following: null })
	}),
	LeaderPageRead: DesignPageSpec.update("LeaderPageRead", ($) => {
		const { follows, led, ledByBot } = scopeOf($)
		const leader = follows()
		return leader === null
			? $.model
			: Following.match(leader, {
					Person: ({ person }) => $.evolve(led(person, $.model.points)),
					Bot: ({ bot }) => $.evolve(ledByBot(bot)),
				})
	}),
	ViewMoved: DesignPageSpec.update("ViewMoved", ($) => {
		const { tell } = scopeOf($)
		return $.run(tell(saidOf($.model.drag), $.model.aim))
	}),
	PressedSay: DesignPageSpec.update("PressedSay", ($) => {
		const { said, enter } = scopeOf($)
		return $.model.mode._tag === "Typing"
			? $.model
			: $.model.here.length < 2
				? said("No one else has this design open to say it to.")
				: enter(Mode.Saying({ words: "" })).run(
						HtmlCommand.focus(WordsField, () => DesignPageMessage.Pointed()),
					)
	}),
	SaidWords: DesignPageSpec.update("SaidWords", ($, { words }) => {
		const { tell } = scopeOf($)
		if ($.model.mode._tag !== "Saying") {
			return $.model
		}
		const mode = Mode.Saying({ words: words.slice(0, WORDS_MOST) })
		return $.evolve({ mode }).run(tell(null, $.model.aim, wordsSaid(mode)))
	}),
	EndedWords: DesignPageSpec.update("EndedWords", ($, { by }) => {
		const { tell } = scopeOf($)
		if ($.model.mode._tag !== "Saying") {
			return $.model
		}
		const ended = $.evolve({ mode: saidEnded }).run(tell(null, $.model.aim, null))
		// left for another part of the page, the caret is there already
		return by === "leaving" ? ended : ended.run(backToCanvas())
	}),
	HintSaid: DesignPageSpec.update("HintSaid", ($) => {
		return $.evolve(hintRested($.model.stacking))
	}),
	ToggledComment: DesignPageSpec.update("ToggledComment", ($) => {
		const { enter } = scopeOf($)
		return $.model.mode._tag === "Commenting"
			? $.evolve({ mode: disarmed })
			: $.model.mode._tag === "Typing" || readFile($.queries)?.archived === true
				? $.model
				: enter(Mode.Commenting({ at: null })).evolve({
						side: shown,
						marquee: null,
						pinsHidden: false,
					})
	}),
	CommentedAt: DesignPageSpec.update("CommentedAt", ($, { x, y, layer }) => {
		const { layers, shownPage } = scopeOf($)
		const page = shownPage()
		return page === undefined || $.model.mode._tag !== "Commenting"
			? $.model
			: $.evolve({
					mode: Mode.Commenting({
						at: commentAt(
							{ x, y, layer: layers.find((each) => each.id === layer) },
							page,
							$.model.camera,
						),
					}),
				})
	}),
	LeftPlace: DesignPageSpec.update("LeftPlace", ($) => {
		return $.evolve({ mode: placeLeft })
	}),
}
