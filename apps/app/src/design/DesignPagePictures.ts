import { Command } from "effect/ui"
import { HtmlCommand } from "effect/ui/html"
import { DesignPageMessage } from "./DesignPageMessages.ts"
import { PictureSpot, missedWords, pictureLayers } from "./Pictures.ts"
import { withComing, AROUND, anchors, isLocked } from "./DesignPageRead.ts"
import { arranged } from "./Stage.ts"
import { goneToast } from "./GoneUnder.ts"
import { ToastProvider, showToast } from "../ui/uicontext/components/Toast.ts"
import { leftOut, PageRead, ResolveFiles } from "./StyledPage.ts"
import type { PageSpot } from "./StyledPage.ts"
import { DesignPageSpec } from "./DesignPageSpec.ts"
import { scopeOf } from "./DesignPageScope.ts"
import { PageInput, PictureInput, AROUND_ROOM } from "./DesignPageParts.ts"

const opened = (
	$: Parameters<typeof scopeOf>[0],
	files: ReadonlyArray<globalThis.File>,
	at: PageSpot,
) =>
	isLocked($)
		? $.model
		: $.evolve({ error: null }).run(
				ResolveFiles.make({ files, at }).pipe(
					Command.map((read) => DesignPageMessage.ReadHtml({ read, near: null })),
				),
			)

/** What the design page does on each message of the pictures group: one handler for each. */
export const picturesUpdates = {
	PickedPictures: DesignPageSpec.update("PickedPictures", ($, { pictures }) => {
		const { bring, pictureSpot } = scopeOf($)
		return bring(pictures, pictureSpot())
	}),
	PressedPlacePicture: DesignPageSpec.update("PressedPlacePicture", ($) => {
		return $.set($.model).run(
			HtmlCommand.showPicker(PictureInput, () => DesignPageMessage.Pointed()),
		)
	}),
	PastedPictures: DesignPageSpec.update("PastedPictures", ($, { pictures }) => {
		const { bring, pictureSpot } = scopeOf($)
		return bring(pictures, pictureSpot())
	}),
	DroppedPictures: DesignPageSpec.update("DroppedPictures", ($, { pictures, x, y, frame }) => {
		const { bring } = scopeOf($)
		const { camera } = $.model
		return bring(
			pictures,
			frame === null
				? PictureSpot.Free({
						at: { x: camera.x + x / camera.zoom, y: camera.y + y / camera.zoom },
					})
				: PictureSpot.Within({
						frame: frame.id,
						x: (x - frame.x) / camera.zoom,
						y: (y - frame.y) / camera.zoom,
						room: frame.width / camera.zoom,
					}),
		)
	}),
	PressedImportHtml: DesignPageSpec.update("PressedImportHtml", ($) =>
		$.set($.model).run(HtmlCommand.showPicker(PageInput, () => DesignPageMessage.Pointed())),
	),
	ShownImportWeb: DesignPageSpec.update("ShownImportWeb", ($, { open }) =>
		$.evolve({ importingWeb: open }),
	),
	PickedHtml: DesignPageSpec.update("PickedHtml", ($, { files }) => opened($, files, null)),
	DroppedHtml: DesignPageSpec.update("DroppedHtml", ($, { files, x, y }) => {
		const { camera } = $.model
		return opened($, files, { x: camera.x + x / camera.zoom, y: camera.y + y / camera.zoom })
	}),
	ReadHtml: DesignPageSpec.update("ReadHtml", ($, { read, near }) =>
		PageRead.match(read, {
			Unread: ({ reason }) => scopeOf($).said(reason),
			Resolved: ({ html, left, whole }) => {
				const { pastedHtml, onThePage } = scopeOf($)
				const drawn = whole ? onThePage(html) : pastedHtml(html, near)
				const title = leftOut(left)
				return title === undefined
					? drawn
					: drawn.send(ToastProvider, showToast({ id: "page:left", title }))
			},
		}),
	),
	DrewInParts: DesignPageSpec.update("DrewInParts", ($, { layer, refused, gone = [] }) => {
		const shown = $.evolve({
			error: null,
			selected: layer ?? $.model.selected,
			seeking: layer,
		})
		const drawn = gone.length === 0 ? shown : shown.send(ToastProvider, goneToast($.props.id, gone))
		return refused === 0
			? drawn
			: drawn.send(
					ToastProvider,
					showToast({
						id: "page:refused",
						title: `${refused} ${refused === 1 ? "part" : "parts"} of it couldn't be drawn.`,
						variant: "danger",
					}),
				)
	}),
	BroughtPictures: DesignPageSpec.update("BroughtPictures", ($, { brought, spot }) => {
		const { made, minted, layers, adding, shownPage, lockedDestination } = scopeOf($)
		if (spot._tag !== "Free") {
			const refused = lockedDestination(spot.frame)
			if (refused !== undefined) {
				return refused
			}
		}
		const missed = missedWords(brought)
		const page = shownPage()
		const planned = withComing(layers, $.model.coming ?? [])
		const { tops, inside } = arranged(planned, page?.id)
		const { changes, picked } = pictureLayers(brought, spot, {
			page: page?.id ?? "",
			minted,
			last: (spot._tag === "Free" ? tops : inside(spot.frame)).at(-1)?.place ?? "",
			around: AROUND,
			room: AROUND_ROOM,
		})
		const [first, ...rest] = picked
		if (first === undefined) {
			return $.evolve({ error: missed ?? "The picture could not be added." })
		}
		// what is placed by offsets needs its frame to be their origin
		const origin =
			spot._tag === "Within"
				? anchors([...planned, { id: first, parent: spot.frame, styles: {} }], [first])
				: []
		const put = adding([...changes, ...origin]).evolve({
			selected: first,
			also: { with: first, layers: rest },
			made,
		})
		// in a toast: the page's own line of what went wrong goes as the ones kept are drawn
		return missed === undefined
			? put
			: put.send(
					ToastProvider,
					showToast({ id: "pictures:missed", title: missed, variant: "danger" }),
				)
	}),
}
