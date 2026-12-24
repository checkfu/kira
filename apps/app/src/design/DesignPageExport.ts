import { withKept, leftBehind } from "./Pictures.ts"
import { ToastProvider, showToast } from "../ui/uicontext/components/Toast.ts"
import { ReadAs, whatCame } from "./ReadLayers.ts"
import { savedExports, WIDEST } from "@kira/board/ExportSettings"
import { ExportSize, asRead, baseName } from "./ExportSettings.ts"
import { readFile, alsoOf, linkTarget } from "./DesignPageRead.ts"
import { CopyHtml } from "./CopyHtml.ts"
import { aloneHtml, engineCanvas, pickedHtml } from "./Layers.ts"
import { CopyText, linkCopied } from "../Clipboard.ts"
import { svgSaid } from "./CopyAs.ts"
import { copiedHtml } from "@kira/board/CopiedWords"
import { Clipped } from "./ReadClipboard.ts"
import { OpenTab } from "../OpenTab.ts"
import { Command } from "effect/ui"
import { Mode } from "./Mode.ts"
import { linkToOf } from "./LinkTo.ts"
import { designHref } from "../routes.ts"
import { DesignPageSpec } from "./DesignPageSpec.ts"
import { scopeOf } from "./DesignPageScope.ts"
import { ONLY_COPIED_HERE } from "./DesignPageParts.ts"

/** What the design page does on each message of the export group: one handler for each. */
export const exportUpdates = {
	Pasted: DesignPageSpec.update("Pasted", ($, { html, near }) => {
		const { pasted } = scopeOf($)
		return pasted(html, near)
	}),
	BroughtForPaste: DesignPageSpec.update("BroughtForPaste", ($, { html, home, brought }) => {
		const { paste } = scopeOf($)
		const kept = withKept(html, brought)
		const pasted = paste(home, kept)
		const left = leftBehind(kept, brought)
		return left === undefined
			? pasted
			: pasted.send(
					ToastProvider,
					showToast({ id: "pictures:left", title: left, variant: "danger" }),
				)
	}),
	ReadLayers: DesignPageSpec.update("ReadLayers", ($, { html, near, home, read }) => {
		const { paste, pastedHtml, said } = scopeOf($)
		return ReadAs.match(read, {
			Plain: () => pastedHtml(html, near),
			Unread: ({ reason }) => said(reason),
			Layers: (layers) => {
				const drawn = paste(home, layers.html)
				const title = whatCame(layers.came)
				return title === undefined
					? drawn
					: drawn.send(ToastProvider, showToast({ id: "layers:left", title }))
			},
		})
	}),
	ClickedExport: DesignPageSpec.update("ClickedExport", ($, { as, scale }) => {
		const { saveAs } = scopeOf($)
		return saveAs([{ as, size: ExportSize.cases.Times.make({ by: scale }), suffix: "" }])
	}),
	ChangedExports: DesignPageSpec.update("ChangedExports", ($, { layer, settings }) => {
		return $.evolve({ exports: { ...$.model.exports, [layer]: settings } })
	}),
	ClickedSaveExports: DesignPageSpec.update("ClickedSaveExports", ($) => {
		const { selected, edit, said } = scopeOf($)
		if (!selected || readFile($.queries)?.archived === true || $.model.editing !== undefined) {
			return $.model
		}
		const { [selected.id]: draft, ...exports } = $.model.exports ?? {}
		if (!draft) {
			return $.model
		}
		const value = draft.length === 0 ? "" : JSON.stringify(draft)
		if (value && !savedExports(value)) {
			return said(
				`Use sizes up to ${WIDEST} pixels and filename endings without special characters.`,
			)
		}
		return edit([
			{
				_tag: "SetLayer",
				slot: "exportSettings",
				layer: selected.id,
				value,
				strict: true,
				before: selected.exportSettings ?? "",
			},
		]).evolve({ exports })
	}),
	ClickedExportAll: DesignPageSpec.update("ClickedExportAll", ($) => {
		const { selected, saveAs } = scopeOf($)
		return selected === undefined ? $.model : saveAs()
	}),
	ClickedCombinedPdf: DesignPageSpec.update("ClickedCombinedPdf", ($) => {
		const { drawnNow, framesHtml, save } = scopeOf($)
		const frames = asRead(drawnNow().filter(({ layer }) => layer.kind === "frame"))
		return save(readFile($.queries)?.title ?? "", [
			{
				name: baseName(readFile($.queries)?.title ?? ""),
				as: "pdf",
				scale: 2,
				pages: frames.map(({ layer, width, height }) => ({
					html: framesHtml(layer.id),
					layer: layer.id,
					width,
					height,
				})),
			},
		])
	}),
	ReadFormats: DesignPageSpec.update("ReadFormats", ($, { made }) => {
		return $.evolve({ formats: made })
	}),
	ClickedCopyPng: DesignPageSpec.update("ClickedCopyPng", ($) => {
		const { copyPng } = scopeOf($)
		return copyPng()
	}),
	ClickedCopyHtml: DesignPageSpec.update("ClickedCopyHtml", ($) => {
		const { canvas, selected } = scopeOf($)
		return selected === undefined
			? $.model
			: $.run(CopyHtml.make({ html: aloneHtml(engineCanvas(canvas), selected.id, { page: true }) }))
	}),
	ClickedCopyCode: DesignPageSpec.update("ClickedCopyCode", ($, { as }) => {
		const { copyCode } = scopeOf($)
		return copyCode(as)
	}),
	ClickedCopy: DesignPageSpec.update("ClickedCopy", ($) => {
		const { canvas, layers, selected } = scopeOf($)
		return selected === undefined
			? $.model
			: $.run(
					CopyText.make({
						text: copiedHtml(
							pickedHtml(engineCanvas(canvas), layers, [selected.id, ...alsoOf($.model)]),
							$.props.id,
						),
						title: "Copied",
					}),
				)
	}),
	ClickedPaste: DesignPageSpec.update("ClickedPaste", ($) => {
		const { askClipboard } = scopeOf($)
		return askClipboard(undefined)
	}),
	ReadClipboard: DesignPageSpec.update("ReadClipboard", ($, { held, near, way }) => {
		const { bring, pictureSpot, pasted, pastedOn, said } = scopeOf($)
		return Clipped.match(held, {
			Html: ({ html }) => (way === undefined ? pasted(html, near) : pastedOn(html, near, way)),
			Pictures: ({ pictures }) =>
				way === "instead" ? said(ONLY_COPIED_HERE) : bring(pictures, pictureSpot()),
			Nothing: () => said("The clipboard holds nothing a design takes."),
			Refused: () =>
				said("Couldn't paste: the browser didn't allow the clipboard. The paste key still works."),
		})
	}),
	ClickedOpenImage: DesignPageSpec.update("ClickedOpenImage", ($) => {
		const { selected } = scopeOf($)
		return selected === undefined || selected.kind !== "image"
			? $.model
			: $.run(OpenTab.make({ href: selected.content }).pipe(Command.asNoop))
	}),
	CopySettled: DesignPageSpec.update("CopySettled", ($, { title, copied }) => {
		return $.send(
			ToastProvider,
			showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
		)
	}),
	Exported: DesignPageSpec.update("Exported", ($, { notes }) => {
		const { said } = scopeOf($)
		if (notes === null) {
			return $.evolve({ error: "That could not be saved." })
		}
		const title = svgSaid(notes)
		return title === undefined ? $.model : said(title)
	}),
	Linked: DesignPageSpec.update("Linked", ($, { frame }) => {
		const { pickedLayers, edit } = scopeOf($)
		// a frame picked with others is not linked to itself
		const linked = pickedLayers().filter(
			(each) => !each.locked && each.id !== frame && (each.link ?? "") !== frame,
		)
		return linked.length === 0
			? $.model
			: edit(
					linked.map(({ id }) => ({
						_tag: "SetLayer" as const,
						layer: id,
						slot: "link" as const,
						value: frame,
					})),
				)
	}),
	FollowedLink: DesignPageSpec.update("FollowedLink", ($, { frame }) => {
		const { layers } = scopeOf($)
		return $.model.mode._tag !== "Presenting" || linkTarget(layers, frame) === undefined
			? $.model
			: $.evolve({
					mode: Mode.Presenting({
						...$.model.mode,
						trail: [...$.model.mode.trail, frame],
					}),
				})
	}),
	ClickedShareLink: DesignPageSpec.update("ClickedShareLink", ($, { value }) => {
		const { copyLinkTo } = scopeOf($)
		const of = linkToOf(value)
		return of === undefined ? $.model : copyLinkTo(of)
	}),
	ClickedCopyLink: DesignPageSpec.update("ClickedCopyLink", ($) => {
		return $.run(
			CopyText.make({
				text: designHref($.props.id),
				here: true,
				title: linkCopied("this design"),
			}),
		)
	}),
}
