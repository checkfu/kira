import { isLocked, tokensOf, alsoOf } from "./DesignPageRead.ts"
import { stepNaming, NAME_SHOWN } from "./FileTitle.ts"
import { DesignPageMessage } from "./DesignPageMessages.ts"
import { ToastProvider, showToast } from "../ui/uicontext/components/Toast.ts"
import { HtmlCommand } from "effect/ui/html"
import { ThemeWordsRef } from "./Theme.ts"
import { focusLayerName } from "./SidePanel.ts"
import { Component } from "effect/ui"
import { describedAs } from "@kira/board/ThemeCss"
import { keyOf, recolorChanges, pickedWithin } from "./SelectionColors.ts"
import { nextToken } from "./Layers.ts"
import { shownAs } from "./TextParts.ts"
import { RUN_PROPS } from "@kira/board/Runs"
import type { Change } from "./DesignPageRead.ts"
import { CANVAS_OPS } from "@kira/board/Designs"
import { TOKEN_NAME } from "@kira/board/Canvas"
import { tokenRenamed } from "@kira/board/TokenEdits"
import { DesignPageSpec } from "./DesignPageSpec.ts"
import { scopeOf } from "./DesignPageScope.ts"
import { TOO_MANY } from "./DesignPageParts.ts"

/** What the design page does on each message of the naming group: one handler for each. */
export const namingUpdates = {
	RenamingLayer: DesignPageSpec.update("RenamingLayer", ($, { layer }) => {
		if (isLocked($)) {
			return $.model
		}
		const next = $.evolve({ renaming: layer })
		return layer === null ? next : next.run(...focusLayerName())
	}),
	RenamedLayer: DesignPageSpec.update("RenamedLayer", ($, { layer, name }) => {
		const { layers, edit } = scopeOf($)
		if ($.model.renaming !== layer) {
			return $.model
		}
		const held = layers.find((each) => each.id === layer)
		const named = name.trim()
		return held === undefined || named === held.name
			? $.evolve({ renaming: null })
			: edit([{ _tag: "SetLayer", layer, slot: "name", value: named }]).evolve({
					renaming: null,
				})
	}),
	Naming: DesignPageSpec.update("Naming", ($, { step }) => {
		const next = stepNaming($.model.naming ?? NAME_SHOWN, step, $.props.id, (step) =>
			DesignPageMessage.Naming({ step }),
		)
		const named = $.evolve({ naming: next.naming }).run(...next.commands)
		return next.said === null
			? named
			: named.send(
					ToastProvider,
					showToast({ id: "file:refused", title: next.said, variant: "danger" }),
				)
	}),
	RenamingPage: DesignPageSpec.update("RenamingPage", ($, { page }) => {
		return isLocked($) ? $.model : $.evolve({ renamingPage: page })
	}),
	DescribingToken: DesignPageSpec.update("DescribingToken", ($, { name }) => {
		return name === null
			? $.evolve({ describing: null })
			: $.evolve({ describing: name }).run(HtmlCommand.focus(ThemeWordsRef, () => Component.noop))
	}),
	DescribedToken: DesignPageSpec.update("DescribedToken", ($, { name, words }) => {
		const { canvas, edit } = scopeOf($)
		const token = tokensOf(canvas).find((each) => each.name === name)
		const description = describedAs(words)
		return token === undefined || isLocked($) || description === (token.description ?? "")
			? $.evolve({ describing: null })
			: edit([{ _tag: "SetToken", token: name, value: token.value, description }]).evolve({
					describing: null,
				})
	}),
	NamedColor: DesignPageSpec.update("NamedColor", ($, { color }) => {
		const { canvas, stored, selected, typedNow, taken, naming, said } = scopeOf($)
		if (selected === undefined) {
			return $.model
		}
		const tokens = tokensOf(canvas)
		const from = keyOf(color, tokens)
		if (from === undefined) {
			return $.model
		}
		const token = nextToken(taken(), "color")
		const typing = typedNow()
		// with words picked inside a text, those words alone name it
		if (typing !== null && typing.part !== null && typing.layer.id === selected.id) {
			const on = Object.entries(shownAs(typing.layer, typing).layer.styles).flatMap(
				([prop, value]) =>
					RUN_PROPS.has(prop) && keyOf(value, tokens) === from
						? [
								{
									_tag: "SetStyle" as const,
									layer: selected.id,
									prop,
									value: `var(--${token})`,
								},
							]
						: [],
			)
			if (on.length > 0) {
				return naming([{ _tag: "SetToken", token, value: color }, ...on])
			}
		}
		const changes: ReadonlyArray<Change> = [
			{ _tag: "SetToken", token, value: color },
			...recolorChanges(
				pickedWithin(stored, [selected.id, ...alsoOf($.model)]),
				{ from, to: `var(--${token})` },
				tokens,
			),
		]
		return changes.length > CANVAS_OPS ? said(TOO_MANY) : naming(changes, "kept")
	}),
	RenamedToken: DesignPageSpec.update("RenamedToken", ($, { from, to: written }) => {
		const { canvas, said, atOnce } = scopeOf($)
		// as it may be copied from a style sheet
		const name = written.trim().replace(/^--/u, "")
		if (name === from || canvas === undefined || isLocked($)) {
			return $.model
		}
		if (!TOKEN_NAME.test(name)) {
			return said("A token's name is small letters, digits and hyphens, starting with a letter.")
		}
		const renamed = tokenRenamed(canvas, from, name)
		return tokensOf(canvas).some((each) => each.name === name)
			? said(`There is a token named ${name} already.`)
			: typeof renamed === "string"
				? said(renamed)
				: atOnce(renamed, "kept")
	}),
	NamedPage: DesignPageSpec.update("NamedPage", ($, { page: id, name }) => {
		const { canvas, edit } = scopeOf($)
		const page = canvas?.pages.find((each) => each.id === id)
		const named = name.trim()
		return page === undefined || named === "" || named === page.name
			? $.model
			: edit([{ _tag: "SetPage", page: id, slot: "name", value: named }])
	}),
	RenamedPage: DesignPageSpec.update("RenamedPage", ($, { page: id, name }) => {
		const { canvas, edit } = scopeOf($)
		const named = name.trim()
		const was = canvas?.pages.find((each) => each.id === id)?.name
		return $.model.renamingPage !== id
			? $.model
			: named === "" || named === was
				? $.evolve({ renamingPage: null })
				: edit([{ _tag: "SetPage", page: id, slot: "name", value: named }]).evolve({
						renamingPage: null,
					})
	}),
	Named: DesignPageSpec.update("Named", ($, { name }) => {
		const { selected, edit } = scopeOf($)
		return selected === undefined || name === selected.name
			? $.model
			: edit([{ _tag: "SetLayer", layer: selected.id, slot: "name", value: name }])
	}),
	Typed: DesignPageSpec.update("Typed", ($, { content }) => {
		const { selected } = scopeOf($)
		return selected === undefined
			? $.model
			: $.evolve({ typing: { layer: selected.id, words: content } })
	}),
}
