import { isLocked } from "./DesignPageRead.ts"
import { pageBeside, pageMoved, pageCopied } from "./Pages.ts"
import { CANVAS_OPS } from "@kira/board/Designs"
import { cleared } from "./Steps.ts"
import { EditCanvas, failureText, RestoreCanvas, AddPage } from "../Kira.ts"
import { Command } from "effect/ui"
import { DesignPageMessage } from "./DesignPageMessages.ts"
import { Mode } from "./Mode.ts"
import { goneToast } from "./GoneUnder.ts"
import { ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { byPlace } from "./Layers.ts"
import { placeBetween } from "@kira/board/Body"
import { FIRST_VIEW } from "./Stage.ts"
import { presetNamed, besideAll, plainFrame, KeepPreset } from "./FramePresets.ts"
import { DesignPageSpec } from "./DesignPageSpec.ts"
import { scopeOf } from "./DesignPageScope.ts"
import { READ_BACK } from "./DesignPageParts.ts"

/** What the design page does on each message of the pages group: one handler for each. */
export const pagesUpdates = {
	PickedPage: DesignPageSpec.update("PickedPage", ($, { page }) => {
		const { showPage } = scopeOf($)
		return showPage(page)
	}),
	ComparedVersion: DesignPageSpec.update("ComparedVersion", ($, { pair }) =>
		$.evolve({ versionsOpen: false, comparing: pair }),
	),
	ToggledVersions: DesignPageSpec.update("ToggledVersions", ($, { open }) => {
		return $.evolve({ versionsOpen: open })
	}),
	ToggledLabelledOnly: DesignPageSpec.update("ToggledLabelledOnly", ($, { on }) =>
		$.evolve({ labelledOnly: on }),
	),
	LabellingVersion: DesignPageSpec.update("LabellingVersion", ($, { version }) =>
		$.evolve({ versionsOpen: false, labelling: version }),
	),
	RemovedPage: DesignPageSpec.update("RemovedPage", ($, { page }) => {
		const { canvas, edit, shownPage } = scopeOf($)
		const pages = canvas?.pages ?? []
		return pages.length < 2 || !pages.some((each) => each.id === page) || isLocked($)
			? $.model
			: edit([{ _tag: "SetPage", page, slot: "deleted", value: "1" }]).evolve(
					shownPage()?.id === page ? { page: pageBeside(pages, page), selected: null } : {},
				)
	}),
	MovedPage: DesignPageSpec.update("MovedPage", ($, { page, over, side }) => {
		const { canvas, edit } = scopeOf($)
		const move = pageMoved(canvas?.pages ?? [], page, over, side)
		return move === undefined || isLocked($) ? $.model : edit([move])
	}),
	DuplicatedPage: DesignPageSpec.update("DuplicatedPage", ($, { page: id }) => {
		const { canvas, made, minted, stored } = scopeOf($)
		const pages = canvas?.pages ?? []
		const page = pages.find((each) => each.id === id)
		if (page === undefined || isLocked($)) {
			return $.model
		}
		const copy = pageCopied(pages, stored, page, minted)
		// one edit, so one undo takes it back: no more than one may hold
		if (copy.changes.length > CANVAS_OPS) {
			return $.evolve({ error: "This page has too much on it to copy at once." })
		}
		return $.evolve({ error: null, steps: cleared, made }).run(
			EditCanvas.make({ id: $.props.id, changes: [...copy.changes] }).pipe(
				Command.match({
					onSuccess: ({ outcomes }) =>
						DesignPageMessage.AddedPage(
							outcomes[0] === "applied"
								? { page: copy.page, reason: null }
								: { page: null, reason: "The page could not be copied." },
						),
					onFailure: (failure) =>
						DesignPageMessage.AddedPage({ page: null, reason: failureText(failure) }),
				}),
				Command.afterRefetch(READ_BACK),
			),
		)
	}),
	PaintedPage: DesignPageSpec.update("PaintedPage", ($, { page: id, value }) => {
		const { canvas, edit } = scopeOf($)
		const page = canvas?.pages.find((each) => each.id === id)
		const painted = value.trim()
		return page === undefined || painted === (page.background ?? "")
			? $.model
			: edit([{ _tag: "SetPage", page: id, slot: "background", value: painted }])
	}),
	ClickedVersion: DesignPageSpec.update("ClickedVersion", ($, { mark }) => {
		if (isLocked($)) {
			return $.model
		}
		return $.evolve({
			error: null,
			selected: null,
			picking: null,
			tint: null,
			recolor: null,
			mode: (mode) => (mode._tag === "Typing" ? Mode.Idle() : mode),
			steps: cleared,
			coming: [],
		}).run(
			RestoreCanvas.make({ id: $.props.id, mark }).pipe(
				Command.match({
					onSuccess: () => DesignPageMessage.Edited({ reason: null }),
					onFailure: (failure) => DesignPageMessage.Edited({ reason: failureText(failure) }),
				}),
			),
		)
	}),
	ClickedAddPage: DesignPageSpec.update("ClickedAddPage", ($) => {
		if (isLocked($)) {
			return $.model
		}
		const { canvas } = scopeOf($)
		const pages = [...(canvas?.pages ?? [])].sort(byPlace)
		const names = new Set(pages.map((page) => page.name))
		let number = pages.length + 1
		while (names.has(`Page ${number}`)) {
			number += 1
		}
		return $.evolve({ error: null, steps: cleared }).run(
			AddPage.make({
				id: $.props.id,
				name: `Page ${number}`,
				place: placeBetween(pages.at(-1)?.place ?? "", null),
			}).pipe(
				Command.match({
					onSuccess: (done) =>
						DesignPageMessage.AddedPage(
							done.outcome === "applied"
								? { page: done.page, reason: null }
								: { page: null, reason: "The page could not be added." },
						),
					onFailure: (failure) =>
						DesignPageMessage.AddedPage({ page: null, reason: failureText(failure) }),
				}),
				// gone to once the canvas read holds it: before that the page shown is another
				Command.afterRefetch(READ_BACK),
			),
		)
	}),
	AddedPage: DesignPageSpec.update("AddedPage", ($, { page, reason }) => {
		return page === null
			? $.evolve({ error: reason })
			: $.evolve({ page, selected: null, camera: FIRST_VIEW, error: null })
	}),
	ClickedAdd: DesignPageSpec.update("ClickedAdd", ($, { kind }) => {
		const { take } = scopeOf($)
		return take(kind)
	}),
	ReadPreset: DesignPageSpec.update("ReadPreset", ($, { name }) => {
		return $.evolve({ preset: name })
	}),
	PickedPreset: DesignPageSpec.update("PickedPreset", ($, { name }) => {
		const { frameOnPage } = scopeOf($)
		const preset = presetNamed(name)
		const { view, camera } = $.model
		const free = besideAll(view?.all ?? null, camera)
		const left =
			free?.x ??
			(view === null
				? undefined
				: Math.round(camera.x + view.width / camera.zoom / 2 - preset.width / 2))
		const top = free?.y ?? (view === null ? undefined : Math.round(camera.y + 48 / camera.zoom))
		return frameOnPage(preset, plainFrame(preset), {
			...(left === undefined ? {} : { left: `${left}px` }),
			...(top === undefined ? {} : { top: `${top}px` }),
		})
			.evolve({ preset: name, mode: Mode.Idle() })
			.run(KeepPreset.make({ name }).pipe(Command.asNoop))
	}),
	ClickedAddFirst: DesignPageSpec.update("ClickedAddFirst", ($) => {
		const { addLayer } = scopeOf($)
		return addLayer("frame", undefined, { mode: Mode.Idle() })
	}),
	Added: DesignPageSpec.update("Added", ($, { layer, reason, gone = [] }) => {
		const next = $.evolve({
			error: reason,
			selected: layer ?? $.model.selected,
			// put after the page's other frames, it may be out of sight
			...(layer !== null && { seeking: layer }),
		})
		return gone.length === 0 ? next : next.send(ToastProvider, goneToast($.props.id, gone))
	}),
}
