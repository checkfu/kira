import { Mount } from "effect/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Effect, Stream } from "effect"
import { ContextMenu as KitContextMenu } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import type { ContextMenuState } from "./Menu.core.ts"
import { eventOf, itemsOf, menuPopupStyle, menuRows } from "./Menu.ts"
import type { MenuEntry, MenuEvents } from "./Menu.ts"
import { motionStyles } from "./Motion.ts"
import { sx } from "./Sx.ts"
import type { Style, SxAttrs } from "./Sx.ts"
import { color, stroke } from "./tokens.stylex.ts"
import { only } from "./Emit.ts"
import { isElement } from "./Nodes.ts"

// ContextMenu: the menu a right click opens over rows, files, cards and canvas objects, at the
// pointer; on a touch screen a long press opens it under the finger, and the Menu key or Shift+F10
// opens it from the keyboard. It takes the same entries as Menu: actions with shortcuts, checkbox
// and radio items, labels, separators and submenus.
//
// One menu can serve many areas: mark each with `area(builder, id)`, and the id of the one that
// opened it comes back as `state.target`, so the entries can be the ones for that row.
//
//   ContextMenu(h, {
//     state: model.menu,
//     onStateChange: (menu) => Msg.ChangedMenu({ menu }),
//     entries: entriesFor(model.menu.target),
//     onSelect: (event, target) => Msg.PickedFileAction({ event, file: target }),
//     view: (area) => h.ul.children(files.map((f) => area(h.li, f.id).children(f.name))),
//   })
//
// The caller keeps `state`, so a test or an agent can open it on a given row.
//
// An area that takes its own keys (a list's row: j, k, x, a field's letter) chains its handler after
// `area(...)`; that replaces the area's, and the Menu key and Shift+F10 still open the menu there:
//
//   area(h.div, row.id).on("keydown", ({ key }) => Msg.PressedKey({ key }), { preventDefault: true })

export { contextMenuClosed, ContextMenuState } from "./Menu.core.ts"

const styles = stylex.create({
	// the area itself: a right click shouldn't select its text first on macOS, and the long press
	// that opens the menu on a phone shouldn't open the browser's callout
	area: {
		WebkitTouchCallout: "none",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	contents: { display: "contents" },
	// the row the menu belongs to stays marked while it's open
	open: { backgroundColor: color.hover },
})

/**
 * The Menu key and Shift+F10 on an area whose own key handler took the keyboard from the menu's: a
 * right click at the area's start corner opens it there. Keys the menu took itself arrive cancelled.
 */
const ContextKeys = /* @__PURE__ */ Mount.makeStream("ContextMenu.Keys", {}, (node: HTMLElement) =>
	Stream.callback<never>(() =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const keydown = (event: KeyboardEvent) => {
					if (
						event.defaultPrevented ||
						!(event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))
					) {
						return
					}
					const area = isElement(event.target)
						? event.target.closest<HTMLElement>("[data-menu-context]")
						: null
					if (area === null || !node.contains(area)) {
						return
					}
					event.preventDefault()
					const box = area.getBoundingClientRect()
					const x = getComputedStyle(area).direction === "rtl" ? box.right - 8 : box.left + 8
					area.dispatchEvent(
						new MouseEvent("contextmenu", {
							bubbles: true,
							cancelable: true,
							composed: true,
							button: 2,
							clientX: x,
							clientY: box.top + Math.min(box.height / 2, 16),
						}),
					)
				}
				node.addEventListener("keydown", keydown)
				return () => node.removeEventListener("keydown", keydown)
			}),
			(cleanup) => Effect.sync(cleanup),
		),
	),
)

/** What an area can be put on: a builder of the box it covers. */
interface AreaTarget extends View.PartTarget<"div"> {
	readonly attr: (name: string, value: string) => AreaTarget
	readonly attrs: (attrs: SxAttrs) => AreaTarget
}

/** Makes a `div` builder an area that opens the menu, with the id `state.target` will hold. */
export type ContextMenuArea = <B extends AreaTarget>(builder: B, id?: string, style?: Style) => B

export interface ContextMenuOptions<M, C extends View.Content<M, unknown>> {
	/** Names the menu among others in the same view; needed for more than one. */
	readonly key?: string
	/** Whether it's open, for which area, and which submenu: the app keeps it. */
	readonly state: ContextMenuState
	/** The state the menu asks for next. */
	readonly onStateChange: (state: ContextMenuState) => M
	/** The entries, as Menu takes them: usually built for `state.target`. */
	readonly entries: ReadonlyArray<MenuEntry>
	/** An action picked, a checkbox toggled or a radio option chosen, with the area it was for. */
	readonly onSelect: (event: typeof MenuEvents.Type, target: string | null) => M | undefined
	/** The browser's own menu shows instead: a text field, a read-only view. */
	readonly disabled?: boolean
	/**
	 * Draws the page. `area(builder, id)` makes an element open this menu, and the id comes back as
	 * `state.target`; leave the id out for a single area.
	 */
	readonly view: (area: ContextMenuArea) => C
}

/** A right-click menu over the areas `view` marks. */
export const ContextMenu = <M, C extends View.Content<M, unknown>>(
	h: Html.H<M>,
	options: ContextMenuOptions<M, C>,
) => {
	const { state } = options
	return KitContextMenu(h, {
		...(options.key === undefined ? {} : { key: options.key }),
		props: {
			open: state.open,
			items: itemsOf(options.entries),
			disabled: options.disabled === true,
		},
		onEmit: only({
			RequestedOpen: ({ triggerId }) =>
				options.onStateChange({ open: true, target: triggerId, submenu: null }),
			RequestedClose: () => options.onStateChange({ ...state, open: false, submenu: null }),
			Picked: ({ value, checked }) => {
				const event = eventOf(options.entries, value, checked)
				return event === undefined ? undefined : options.onSelect(event, state.target)
			},
		}),
		view: (contextMenu) => {
			const area: ContextMenuArea = (builder, id, style) =>
				// the id goes on first: the kit reads it to name the area in `RequestedOpen`
				contextMenu
					.trigger(id === undefined ? builder : builder.attr("id", id))
					.attrs(
						sx(styles.area, state.open && state.target === (id ?? null) && styles.open, style),
					) as typeof builder
			return h.div
				.attrs(sx(styles.contents))
				.onMount(ContextKeys({}))
				.children(
					options.view(area),
					contextMenu
						.positioner(h.div)
						.attrs(sx(menuPopupStyle.positioner))
						.children(
							contextMenu
								.popup(h.div)
								.attrs(sx(motionStyles.popup, menuPopupStyle.popup))
								.children(
									...(contextMenu.mounted || state.open
										? menuRows(h, contextMenu, options.entries, {
												submenu: state.submenu,
												// picks in a submenu come from its own menu
												pick: (value, checked) => {
													const event = eventOf(options.entries, value, checked)
													return event === undefined
														? undefined
														: options.onSelect(event, state.target)
												},
												openSubmenu: (value) => options.onStateChange({ ...state, submenu: value }),
												// a pick in a submenu closes it after the menu around it: this must not say that one is still open
												closeSubmenu: (value, closes) =>
													options.onStateChange({
														...state,
														open: state.open && closes === "submenu",
														submenu: state.submenu === value ? null : state.submenu,
													}),
											})
										: []),
								),
						),
				)
		},
	})
}
