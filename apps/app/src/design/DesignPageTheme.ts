import { isMotionName, motionsNamed } from "@kira/board/Motion"
import { motionRenamed, motionUsed, playingOf, PlayMotion, stepMoved } from "./Motions.ts"
import { drawnIn, keyedIn, stateOf } from "./LayerStates.ts"
import {
	motionsOf,
	isLocked,
	themeModeOf,
	tokensOf,
	textStylesOf,
	PLAIN_TYPE,
	typeOf,
} from "./DesignPageRead.ts"
import { tokenAdded, tokenCopied, themePasted, textStylesPasted } from "./ThemeEdits.ts"
import { modeRenamed, tokenPatch } from "@kira/board/Canvas"
import { TOO_MANY } from "./DesignPageParts.ts"
import { tokenDeleted } from "@kira/board/TokenEdits"
import { isModeName, modesOf, saidByMode } from "@kira/board/TokenKinds"
import { CopyText } from "../Clipboard.ts"
import { themeCss, readTheme } from "@kira/board/ThemeCss"
import { ReadWords } from "./ReadClipboard.ts"
import { Command, Component } from "effect/ui"
import { DesignPageMessage } from "./DesignPageMessages.ts"
import { CANVAS_OPS } from "@kira/board/Designs"
import { ToastProvider, showToast } from "../ui/uicontext/components/Toast.ts"
import { HtmlCommand } from "effect/ui/html"
import { ThemeSearchRef } from "./Theme.ts"
import { engineCanvas, nextToken } from "./Layers.ts"
import { DesignPageSpec } from "./DesignPageSpec.ts"
import { INSIDE, up } from "./SideLevel.ts"
import { scopeOf } from "./DesignPageScope.ts"

/** What the design page does on each message of the theme group: one handler for each. */
export const themeUpdates = {
	PickedMint: DesignPageSpec.update("PickedMint", ($, { mint }) => {
		return $.evolve({ mint })
	}),
	SetToken: DesignPageSpec.update("SetToken", ($, { name, value }) => {
		const { canvas, edit, atOnce, said } = scopeOf($)
		if (canvas === undefined || isLocked($)) {
			return $.model
		}
		if (value !== null) {
			const token = tokensOf(canvas).find((each) => each.name === name)
			return token === undefined
				? $.model
				: edit([{ _tag: "SetToken", token: name, value, strict: true, before: token.value }])
		}
		const changes = tokenDeleted(canvas, name)
		return typeof changes === "string" ? said(changes) : atOnce(changes, "kept")
	}),
	SetTokenInMode: DesignPageSpec.update("SetTokenInMode", ($, { name, value }) => {
		const { canvas, edit } = scopeOf($)
		const token = tokensOf(canvas).find((each) => each.name === name)
		const mode = themeModeOf(canvas, $.model.themeMode)
		return token === undefined || mode === null || isLocked($)
			? $.model
			: edit([tokenPatch(token, saidByMode({ [mode]: value === "" ? null : value }))])
	}),
	PickedThemeMode: DesignPageSpec.update("PickedThemeMode", ($, { mode }) => {
		return $.evolve({ themeMode: mode })
	}),
	// a mode is there once a token has a value in it: until then only the theme shows it
	AddedMode: DesignPageSpec.update("AddedMode", ($) => {
		const { canvas } = scopeOf($)
		const taken = [...modesOf(tokensOf(canvas)), themeModeOf(canvas, $.model.themeMode) ?? ""]
		return $.evolve({
			themeMode: {
				draft: nextToken(
					taken.map((name) => ({ name })),
					"mode",
				),
			},
		})
	}),
	RenamedMode: DesignPageSpec.update("RenamedMode", ($, { to: written }) => {
		const { canvas, atOnce, said } = scopeOf($)
		const from = themeModeOf(canvas, $.model.themeMode)
		const to = written === null ? null : written.trim()
		if (canvas === undefined || from === null || to === from) {
			return $.model
		}
		if (to !== null && !isModeName(to)) {
			return said("A mode's name is small letters, digits and hyphens, starting with a letter.")
		}
		const modes = modesOf(tokensOf(canvas))
		if (to !== null && modes.includes(to)) {
			return said(`There is a mode named ${to} already.`)
		}
		const change = modeRenamed(engineCanvas(canvas), from, to)
		if (typeof change === "string") {
			return said(change)
		}
		const count = Object.keys(change.values).length + change.frames.length
		if (count > CANVAS_OPS) {
			return said(TOO_MANY)
		}
		return count === 0
			? $.evolve({ themeMode: to === null ? null : { draft: to } })
			: atOnce([change]).evolve({ themeMode: to })
	}),
	AddedToken: DesignPageSpec.update("AddedToken", ($, { kind }) => {
		const { taken, naming } = scopeOf($)
		return isLocked($) ? $.model : naming(tokenAdded(taken(), kind))
	}),
	CopiedToken: DesignPageSpec.update("CopiedToken", ($, { name }) => {
		const { canvas, taken, naming } = scopeOf($)
		return isLocked($) ? $.model : naming(tokenCopied(tokensOf(canvas), name, taken()))
	}),
	CopiedTheme: DesignPageSpec.update("CopiedTheme", ($) => {
		const { canvas } = scopeOf($)
		return $.run(
			CopyText.make({
				text: themeCss(tokensOf(canvas), textStylesOf(canvas)),
				title: "Copied the theme as CSS",
			}),
		)
	}),
	PressedPasteTheme: DesignPageSpec.update("PressedPasteTheme", ($) => {
		return $.run(
			ReadWords.make().pipe(Command.map((css) => DesignPageMessage.PastedTheme({ css }))),
		)
	}),
	PastedTheme: DesignPageSpec.update("PastedTheme", ($, { css }) => {
		const { canvas, edit, said } = scopeOf($)
		if (css === null) {
			return said("Couldn't paste: the browser didn't allow the clipboard.")
		}
		if (isLocked($)) {
			return $.model
		}
		const { tokens, styles, skipped } = readTheme(css)
		if (tokens.length + styles.length === 0) {
			return said("The clipboard holds no theme: copy CSS with an @theme block, or its lines.")
		}
		const named = themePasted(tokensOf(canvas), tokens)
		const typed = textStylesPasted(textStylesOf(canvas), styles)
		const changes = [...named, ...typed]
		const counted = [
			...(named.length === 0 ? [] : [`${named.length} ${named.length === 1 ? "token" : "tokens"}`]),
			...(typed.length === 0
				? []
				: [`${typed.length} text ${typed.length === 1 ? "style" : "styles"}`]),
		].join(" and ")
		const left =
			skipped === 0
				? ""
				: ` ${skipped} left out: the theme can't hold ${skipped === 1 ? "it" : "them"}.`
		const title = `${
			changes.length === 0 ? "That theme is here already." : `Pasted ${counted}.`
		}${left}`
		if (changes.length > CANVAS_OPS) {
			return said("That is too much to paste at once.")
		}
		return (changes.length === 0 ? $.evolve({}) : edit(changes)).send(
			ToastProvider,
			showToast({ id: "design:theme", title }),
		)
	}),
	// a tab is of the design's own side: it brings the column back to the design
	PickedSideTab: DesignPageSpec.update("PickedSideTab", ($, { tab }) => {
		return $.evolve({ sideTab: tab, level: INSIDE })
	}),
	ClickedUp: DesignPageSpec.update("ClickedUp", ($) => {
		return $.evolve({ level: up($.model.level ?? INSIDE) })
	}),
	OpenedDesign: DesignPageSpec.update("OpenedDesign", ($) => {
		return $.evolve({ level: INSIDE })
	}),
	SearchedTheme: DesignPageSpec.update("SearchedTheme", ($, { query }) => {
		return $.evolve({ themeQuery: query })
	}),
	PressedFindTheme: DesignPageSpec.update("PressedFindTheme", ($) => {
		return $.evolve({ panels: "shown", level: INSIDE }).run(
			HtmlCommand.focus(ThemeSearchRef, () => Component.noop),
		)
	}),
	UsedTextStyle: DesignPageSpec.update("UsedTextStyle", ($, { style }) => {
		const { selected, edit } = scopeOf($)
		return selected === undefined || style === (selected.textStyle ?? "")
			? $.model
			: edit([{ _tag: "SetLayer", layer: selected.id, slot: "textStyle", value: style }])
	}),
	UsedMotion: DesignPageSpec.update("UsedMotion", ($, { name }) => {
		const { canvas, selected, restyledAll, edit } = scopeOf($)
		if (selected === undefined || isLocked($)) {
			return $.model
		}
		const state = stateOf($.model.showing, selected.id)
		const keyed = (prop: string) => keyedIn(state, [prop])[0] ?? prop
		const playing = motionsNamed(selected.styles[keyed("animation-name")]).length > 0
		const { motion, styles } = motionUsed(motionsOf(canvas), name, playing)
		// the last said of a property wins
		const played = [...new Map(styles.map(([prop, value]) => [keyed(prop), value]))]
		return edit([...motion, ...restyledAll(() => played)])
	}),
	SetMotion: DesignPageSpec.update("SetMotion", ($, { name, steps }) => {
		const { edit } = scopeOf($)
		return isLocked($) ? $.model : edit([{ _tag: "SetMotion", motion: name, steps }])
	}),
	MovedMotionStep: DesignPageSpec.update("MovedMotionStep", ($, { name, index, to }) => {
		const { canvas, edit, turnedAway } = scopeOf($)
		const motion = motionsOf(canvas).find((each) => each.name === name)
		if (motion === undefined || isLocked($)) {
			return $.model
		}
		const steps = stepMoved(motion.steps, index, to)
		return typeof steps === "string"
			? turnedAway(steps)
			: edit([{ _tag: "SetMotion", motion: name, steps }])
	}),
	RenamedMotion: DesignPageSpec.update("RenamedMotion", ($, { from, to }) => {
		const { canvas, turnedAway, atOnce } = scopeOf($)
		if (to === from || canvas === undefined || isLocked($)) {
			return $.model
		}
		if (!isMotionName(to)) {
			return turnedAway(
				"A motion's name is small letters, digits and hyphens, starting with a letter.",
			)
		}
		return motionsOf(canvas).some((each) => each.name === to)
			? turnedAway(`There is a motion named ${to} already.`)
			: atOnce(motionRenamed(canvas, from, to))
	}),
	PressedPlayMotion: DesignPageSpec.update("PressedPlayMotion", ($) => {
		const { canvas, seen, selected } = scopeOf($)
		const shown = drawnIn(seen(), $.model.showing).find((each) => each.id === selected?.id)
		return shown === undefined
			? $.model
			: $.run(
					PlayMotion.make({
						layer: shown.id,
						playing: playingOf(shown.styles, motionsOf(canvas), tokensOf(canvas)),
					}).pipe(Command.map((reason) => DesignPageMessage.PlayedMotion({ reason }))),
				)
	}),
	PlayedMotion: DesignPageSpec.update("PlayedMotion", ($, { reason }) =>
		reason === null ? $.model : scopeOf($).said(reason),
	),
	SetTextStyle: DesignPageSpec.update("SetTextStyle", ($, { name, value }) => {
		const { edit } = scopeOf($)
		return isLocked($) ? $.model : edit([{ _tag: "SetTextStyle", style: name, value }])
	}),
	AddedTextStyle: DesignPageSpec.update("AddedTextStyle", ($) => {
		const { canvas, given, naming } = scopeOf($)
		return isLocked($)
			? $.model
			: naming([
					{
						_tag: "SetTextStyle",
						style: nextToken([...textStylesOf(canvas), ...given()], "text"),
						value: PLAIN_TYPE,
					},
				])
	}),
	MadeTextStyle: DesignPageSpec.update("MadeTextStyle", ($) => {
		const { canvas, selected, given, naming } = scopeOf($)
		if (selected === undefined || selected.kind !== "text") {
			return $.model
		}
		const style = nextToken([...textStylesOf(canvas), ...given()], "text")
		return naming([
			{ _tag: "SetTextStyle", style, value: typeOf(selected.styles) },
			{ _tag: "SetLayer", layer: selected.id, slot: "textStyle", value: style },
		])
	}),
}
