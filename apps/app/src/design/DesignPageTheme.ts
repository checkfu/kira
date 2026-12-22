import { readFile, tokensOf, textStylesOf, PLAIN_TYPE, typeOf } from "./DesignPageRead.ts"
import { tokenAdded, tokenCopied, themePasted, textStylesPasted } from "./ThemeEdits.ts"
import { tokenDeleted } from "@kira/board/TokenEdits"
import { CopyText } from "../Clipboard.ts"
import { themeCss, readTheme } from "@kira/board/ThemeCss"
import { ReadWords } from "./ReadClipboard.ts"
import { Command, Component } from "effect/ui"
import { DesignPageMessage } from "./DesignPageMessages.ts"
import { CANVAS_OPS } from "@kira/board/Designs"
import { ToastProvider, showToast } from "../ui/uicontext/components/Toast.ts"
import { HtmlCommand } from "effect/ui/html"
import { ThemeSearchRef } from "./Theme.ts"
import { nextToken } from "./Layers.ts"
import { DesignPageSpec } from "./DesignPageSpec.ts"
import { INSIDE, up } from "./SideLevel.ts"
import { scopeOf } from "./DesignPageScope.ts"

/** What the design page does on each message of the theme group: one handler for each. */
export const themeUpdates = {
	PickedMint: DesignPageSpec.update("PickedMint", ($, { mint }) => {
		return $.evolve({ mint })
	}),
	SetToken: DesignPageSpec.update("SetToken", ($, { name, value, dark }) => {
		const { canvas, edit, atOnce, said } = scopeOf($)
		if (canvas === undefined || readFile($.queries)?.archived === true) {
			return $.model
		}
		if (value !== null) {
			return edit([{ _tag: "SetToken", token: name, value, ...(dark !== undefined && { dark }) }])
		}
		const changes = tokenDeleted(canvas, name)
		return typeof changes === "string" ? said(changes) : atOnce(changes)
	}),
	AddedToken: DesignPageSpec.update("AddedToken", ($, { kind }) => {
		const { taken, naming } = scopeOf($)
		return readFile($.queries)?.archived === true ? $.model : naming(tokenAdded(taken(), kind))
	}),
	CopiedToken: DesignPageSpec.update("CopiedToken", ($, { name }) => {
		const { canvas, taken, naming } = scopeOf($)
		return readFile($.queries)?.archived === true
			? $.model
			: naming(tokenCopied(tokensOf(canvas), name, taken()))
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
		if (readFile($.queries)?.archived === true) {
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
	SetTextStyle: DesignPageSpec.update("SetTextStyle", ($, { name, value }) => {
		const { edit } = scopeOf($)
		return readFile($.queries)?.archived === true
			? $.model
			: edit([{ _tag: "SetTextStyle", style: name, value }])
	}),
	AddedTextStyle: DesignPageSpec.update("AddedTextStyle", ($) => {
		const { canvas, given, naming } = scopeOf($)
		return readFile($.queries)?.archived === true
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
