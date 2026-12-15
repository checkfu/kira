import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { zoomLabel } from "../ui/uicontext/components/canvas/Camera.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { viewportLabels } from "../ui/uicontext/components/locale/en/viewport.ts"
import { labels } from "../ui/uicontext/components/locale/labels.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"

// The top row of the right panel: who else has the design open, and the zoom's menu, which also
// holds the choices of how a press picks and snaps. The panel is put away on a phone, so the corner
// zoom and the header's faces stay there.

const { t } = labels(viewportLabels)

const styles = stylex.create({
	row: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		flexShrink: 0,
		minHeight: 40,
		paddingBlock: 4,
		paddingInline: 12,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
	},
	here: { display: "flex", alignItems: "center", gap: 4, flex: 1, minWidth: 0 },
	zoom: { marginInlineStart: "auto" },
})

/** A choice shown with a check mark: on or off, as a pick turns it over. */
export interface PanelToggle {
	readonly value: string
	readonly label: string
	readonly checked: boolean
}

export const PanelTop = <M, R>(
	h: Html.H<M>,
	options: {
		/** the faces of who else is here, drawn by the page: nothing when no one is */
		readonly here: View.Content<M, R> | false
		/** the camera's zoom now, 1 for 100% */
		readonly zoom: number
		/** something is selected, so zooming to it means something */
		readonly selection: boolean
		/** the key the canvas zooms to 100% with: Shift+0 unless it binds another */
		readonly actualSizeKey?: string | null | undefined
		readonly toggles: ReadonlyArray<PanelToggle>
		/** an item of the menu: "in", "out", "fit", "selection", "1", or a toggle's value */
		readonly picked: (value: string) => M | undefined
	},
) =>
	h.div.attrs({ role: "group", "aria-label": "View", ...sx(styles.row) }).children(
		h.div.attrs(sx(styles.here)).children(options.here),
		h.div.attrs(sx(styles.zoom)).children(
			Menu(h, {
				key: "panel-zoom",
				props: {
					label: zoomLabel(options.zoom),
					emphasis: "ghost",
					size: "sm",
					align: "end",
					entries: [
						{
							_tag: "Item" as const,
							value: "in",
							label: t(h, "viewport.zoomIn"),
							shortcut: "mod+=",
						},
						{
							_tag: "Item" as const,
							value: "out",
							label: t(h, "viewport.zoomOut"),
							shortcut: "mod+-",
						},
						{ _tag: "Separator" as const },
						{
							_tag: "Item" as const,
							value: "1",
							label: "100%",
							...(options.actualSizeKey === null
								? {}
								: { shortcut: options.actualSizeKey ?? "shift+0" }),
						},
						{
							_tag: "Item" as const,
							value: "fit",
							label: t(h, "viewport.zoomToFit"),
							shortcut: "shift+1",
						},
						{
							_tag: "Item" as const,
							value: "selection",
							label: t(h, "viewport.zoomToSelection"),
							shortcut: "shift+2",
							disabled: !options.selection,
						},
						...(options.toggles.length === 0
							? []
							: [
									{ _tag: "Separator" as const },
									...options.toggles.map((toggle) => ({ _tag: "Checkbox" as const, ...toggle })),
								]),
					],
				},
				onEmit: only({
					RequestedPick: ({ value }) => options.picked(value),
					RequestedToggle: ({ value }) => options.picked(value),
				}),
			}),
		),
	)
