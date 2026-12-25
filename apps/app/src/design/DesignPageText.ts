import { ownerOf } from "@kira/board/Instances"
import { wordedAt, drawn } from "./Components.ts"
import { DRAWN_APART } from "@kira/board/Canvas"
import { typed, wordsTyped, partPicked, wordsKept, Mode } from "./Mode.ts"
import { withComing, textsPicked } from "./DesignPageRead.ts"
import { engineCanvas, pageOf, writtenBy } from "./Layers.ts"
import { fontReplaced } from "@kira/board/FontsUsed"
import { sameRuns } from "@kira/board/Runs"
import { wordsTypedIn } from "./TextParts.ts"
import { boldToggled } from "./Keys.ts"
import { fontKindOf, fontChanges, fontsOf, fontStack } from "./Fonts.ts"
import { FontsFrom } from "../kira/DesignFonts.ts"
import { listed } from "../ScheduleWords.ts"
import { ToastProvider, showToast, closeToast } from "../ui/uicontext/components/Toast.ts"
import { oriented } from "./Orient.ts"
import { NOT_DRAGGED, DesignPageSpec } from "./DesignPageSpec.ts"
import { scopeOf } from "./DesignPageScope.ts"
import { FONTS_COMING, FONTS_WAIT, waitingText } from "./DesignPageParts.ts"

/** The toast's event for bringing back what was deleted under someone's work, one for each design. */
export const broughtBackEvent = (id: string) => `design:brought-back:${id}`

/** What the design page does on each message of the text group: one handler for each. */
export const textUpdates = {
	OpenedText: DesignPageSpec.update("OpenedText", ($, { layer, at }) => {
		const { openText } = scopeOf($)
		return openText(layer, at)
	}),
	ClosedText: DesignPageSpec.update("ClosedText", ($, { layer, content, runs }) => {
		const { layers, edit } = scopeOf($)
		if (layer !== ownerOf(layer)) {
			// a text an instance draws: its words are that instance's change to the part, at
			// any depth, runs included
			return content === null
				? $.evolve({ mode: (mode) => typed(mode, layer) })
				: edit(wordedAt(layers, layer, content, runs)).evolve({
						mode: (mode) => typed(mode, layer),
					})
		}
		// one still on its way is changed as if read: SEEN, words typed and ended by Escape
		// before the board answered the add were dropped
		const text = withComing(layers, $.model.coming ?? []).find((each) => each.id === layer)
		// its words all taken out: a text with none is a layer nobody can see or pick on the
		// canvas, so it goes, as a delete takes it; undo brings it back with its words
		if (content !== null && text !== undefined && content.trim() === "") {
			return edit([{ _tag: "SetLayer", layer, slot: "deleted", value: "1" }]).evolve({
				mode: (mode) => typed(mode, layer),
				held: "",
				selected: (selected) => (selected === layer ? null : selected),
			})
		}
		// the words the board holds, or will once a pause's are kept: those are not sent again
		const ahead = text === undefined ? undefined : writtenBy($.model.written ?? null)(text)
		return content === null ||
			text === undefined ||
			(content === ahead?.content && sameRuns(runs, ahead.runs))
			? $.evolve({ mode: (mode) => typed(mode, layer), held: "" })
			: edit(wordsTypedIn(text, { content, runs })).evolve({
					mode: (mode) => typed(mode, layer),
					held: "",
					written: { layer, content, runs, was: text.content, wasRuns: text.runs },
				})
	}),
	TypedText: DesignPageSpec.update("TypedText", ($, { layer, content, runs }) => {
		return $.evolve({ mode: (mode) => wordsTyped(mode, layer, content, runs) })
	}),
	PickedPart: DesignPageSpec.update("PickedPart", ($, { layer, from, to }) => {
		return $.evolve({ mode: (mode) => partPicked(mode, layer, { from, to }) })
	}),
	MarkedPart: DesignPageSpec.update("MarkedPart", ($, { mark: how }) => {
		const { mark } = scopeOf($)
		return mark(how)
	}),
	TypingPaused: DesignPageSpec.update("TypingPaused", ($, { layer, words, runs }) => {
		const { layers, edit } = scopeOf($)
		const mode = $.model.mode
		if (
			mode._tag !== "Typing" ||
			mode.layer !== layer ||
			mode.words !== words ||
			!sameRuns(mode.runs, runs)
		) {
			return $.model
		}
		const planned = withComing(layers, $.model.coming ?? [])
		// what the text is drawn with now: it goes on drawing that, as the board's words change
		const ahead = drawn(planned.map(writtenBy($.model.written ?? null))).find(
			(each) => each.id === layer,
		)
		const kept = wordsKept(mode, layer, ahead)
		const text = planned.find((each) => each.id === layer)
		if (
			(layer === ownerOf(layer) && text === undefined) ||
			words.trim() === "" ||
			(words === ahead?.content && sameRuns(runs, ahead.runs))
		) {
			return $.evolve({ mode: kept })
		}
		if (layer !== ownerOf(layer)) {
			const changes = wordedAt(layers, layer, words, runs)
			return changes.length === 0 ? $.evolve({ mode: kept }) : edit(changes).evolve({ mode: kept })
		}
		if (text === undefined) {
			return $.evolve({ mode: kept })
		}
		return edit(wordsTypedIn(text, { content: words, runs })).evolve({
			mode: kept,
			written: { layer, content: words, runs, was: text.content, wasRuns: text.runs },
		})
	}),
	PressedBold: DesignPageSpec.update("PressedBold", ($) => {
		const { layers, typedNow, edit, mark } = scopeOf($)
		if ((typedNow()?.part ?? null) !== null) {
			return mark("bold")
		}
		const texts = textsPicked($.model, layers)
		const weights = texts.map((text) =>
			boldToggled(
				text.styles["font-weight"],
				text.id === $.model.selected ? $.model.computed["font-weight"] : undefined,
			),
		)
		const value = weights.find((each) => each === "700") ?? "400"
		return texts.length === 0
			? $.model
			: edit(
					texts.map(({ id }) => ({
						_tag: "SetStyle" as const,
						layer: id,
						prop: "font-weight",
						value,
					})),
				)
	}),
	PickedFonts: DesignPageSpec.update("PickedFonts", ($, { files }) => {
		const { bringingFonts } = scopeOf($)
		const fonts = files.flatMap((file) => {
			const kind = fontKindOf(file.name, file.type)
			return kind === undefined ? [] : [new File([file], file.name, { type: kind })]
		})
		return fonts.length < files.length
			? $.evolve({ error: "A font is a .woff2, .woff, .ttf or .otf file." })
			: $.evolve({ error: null }).run(bringingFonts(FontsFrom.Files({ files: fonts }), []))
	}),
	WantedFont: DesignPageSpec.update("WantedFont", ($, { from, texts, replaces }) => {
		const { bringingFonts } = scopeOf($)
		return (
			$.evolve({ error: null })
				.run(bringingFonts(from, texts, replaces))
				// it goes by kira's server and back: said at once, and gone when the font is there
				.send(
					ToastProvider,
					showToast({
						id: FONTS_COMING,
						title: from._tag === "Files" ? "Adding the fonts…" : `Adding ${from.family}…`,
						timeout: FONTS_WAIT,
					}),
				)
		)
	}),
	BroughtFonts: DesignPageSpec.update("BroughtFonts", ($, { brought, texts, replaces }) => {
		const { canvas, atOnce } = scopeOf($)
		const missed = brought.flatMap((font) =>
			font._tag === "Missed" ? [`${font.name}: ${font.reason}`] : [],
		)
		const changes = fontChanges(fontsOf(canvas), brought)
		const [family] = changes.flatMap((change) => (change._tag === "SetFont" ? [change.family] : []))
		const worn =
			family === undefined
				? []
				: texts.map((layer) => ({
						_tag: "SetStyle" as const,
						layer,
						prop: "font-family",
						value: fontStack(family),
					}))
		const put = (
			changes.length === 0
				? $.evolve({ error: null })
				: atOnce([
						...changes,
						...worn,
						...(family === undefined || replaces === undefined
							? []
							: fontReplaced(engineCanvas(canvas), replaces, fontStack(family))),
					])
		).send(ToastProvider, closeToast(FONTS_COMING))
		// in a toast: the page's own line of what went wrong goes as the ones kept are carried
		return missed.length === 0
			? put
			: put.send(
					ToastProvider,
					showToast({ id: "fonts:missed", title: missed.join("\n"), variant: "danger" }),
				)
	}),
	ReplacedFont: DesignPageSpec.update("ReplacedFont", ($, { family, stack }) => {
		const { canvas, atOnce } = scopeOf($)
		const changes = fontReplaced(engineCanvas(canvas), family, stack)
		return changes.length === 0 ? $.model : atOnce(changes)
	}),
	PickedFontLayers: DesignPageSpec.update("PickedFontLayers", ($, { layers: named }) => {
		const { layers, shownPage, pickAll } = scopeOf($)
		const placed = layers.flatMap((layer) =>
			named.includes(layer.id) ? [{ id: layer.id, page: pageOf(layers, layer) }] : [],
		)
		const here = shownPage()?.id
		const page = placed.some((each) => each.page === here) ? here : placed[0]?.page
		const on = placed.filter((each) => each.page === page).map(({ id }) => id)
		const [first] = on
		return pickAll(on).evolve({ page: page ?? $.model.page, seeking: first ?? null })
	}),
	RemovedFont: DesignPageSpec.update("RemovedFont", ($, { family }) => {
		const { edit } = scopeOf($)
		return edit([{ _tag: "SetFont", family, file: null }])
	}),
	Worded: DesignPageSpec.update("Worded", ($, { text, words }) => {
		const { layers, seen, selected, edit } = scopeOf($)
		if (selected === undefined) {
			return $.model
		}
		const drawnId = text === ownerOf(text) ? `${selected.id}${DRAWN_APART}${text}` : text
		return layers.some((each) => each.id === text) || seen().some((each) => each.id === drawnId)
			? edit(wordedAt(layers, drawnId, words))
			: $.model
	}),
	Dressed: DesignPageSpec.update("Dressed", ($, { styles }) => {
		const { edit, restyledAll } = scopeOf($)
		const changes = restyledAll(() => styles)
		return changes.length === 0 ? $.model : edit(changes).evolve({ tint: null, recolor: null })
	}),
	Oriented: DesignPageSpec.update("Oriented", ($, { how }) => {
		const { edit, restyledAll } = scopeOf($)
		const changes = restyledAll((layer) => oriented(layer.styles, how))
		return changes.length === 0 ? $.model : edit(changes)
	}),
	Edited: DesignPageSpec.update("Edited", ($, { reason, added: heard = [], gone = [] }) => {
		const { layers } = scopeOf($)
		const next =
			reason !== null && waitingText($.model.mode, layers)
				? $.evolve({
						error:
							$.model.held === "" &&
							($.model.mode._tag !== "Typing" || ($.model.mode.words ?? "") === "")
								? reason
								: `${reason} What was typed for it was not kept.`,
						...NOT_DRAGGED,
						mode: Mode.Idle(),
						held: "",
					})
				: $.evolve(
						reason === null
							? // what is said about another change stays: SEEN, a change that failed was no
								// longer said once an earlier one's answer came
								{
									coming: ($.model.coming ?? []).filter((each) => !heard.includes(each.id)),
								}
							: { error: reason, ...NOT_DRAGGED },
					)
		if (gone.length === 0) {
			return next
		}
		const one = gone.length === 1
		return next.send(
			ToastProvider,
			showToast({
				id: `layers:gone:${gone.map(({ id }) => id).join()}`,
				title: `${listed(gone.map(({ name }) => `“${name}”`))} ${one ? "was" : "were"} deleted while you were working on ${one ? "it" : "them"}. Your work is kept inside.`,
				variant: "danger",
				action: {
					label: one ? "Bring it back" : "Bring them back",
					event: broughtBackEvent($.props.id),
					detail: gone.map(({ id }) => id),
				},
			}),
		)
	}),
	BroughtBack: DesignPageSpec.update("BroughtBack", ($, { layers }) =>
		scopeOf($).edit(
			layers.map((layer) => ({ _tag: "SetLayer", layer, slot: "deleted", value: "" })),
		),
	),
}
