import { Mount } from "effect/ui"
import { Effect, Stream } from "effect"

const collection = "[data-uicontext-collection]"
const cell = ':is([role="columnheader"], [role="rowheader"], [role="gridcell"])'

/** The grid's tab stop, put back if a render removes its focused cell. VirtualList may already have moved focus. */
const restoreFocus = (node: HTMLElement) =>
	Stream.callback<never>(() =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const doc = node.ownerDocument
				const view = doc.defaultView
				if (view === null) return () => {}

				const ownsCell = (element: Element | null): element is HTMLElement =>
					element instanceof HTMLElement && element.matches(`${cell}[tabindex]`) && element.closest(collection) === node

				let focused: HTMLElement | null = null
				let frame = 0
				const observer = new MutationObserver(() => {
					if (focused === null || focused.isConnected) return
					const removed = focused
					observer.disconnect()
					frame = view.requestAnimationFrame(() => {
						if (focused !== removed) return
						focused = null
						if (!node.isConnected || doc.activeElement !== doc.body) return
						for (const target of node.querySelectorAll<HTMLElement>(`${cell}[tabindex="0"]`)) {
							if (!ownsCell(target)) continue
							target.focus()
							break
						}
					})
				})
				const trackFocus = () => {
					view.cancelAnimationFrame(frame)
					const active = doc.activeElement
					// a cell, or a cell's editor: when either goes with focus in it, focus goes to the list's cell
					focused = active instanceof HTMLElement && node.contains(active) ? active : null
					if (focused === null) observer.disconnect()
					else observer.observe(node, { childList: true, subtree: true })
				}
				const listeners = new AbortController()
				node.addEventListener("focusin", trackFocus, { signal: listeners.signal })
				node.addEventListener("focusout", () => {
					// A removed element can dispatch focusout before the DOM commit finishes.
					queueMicrotask(() => {
						if (focused?.isConnected === true && doc.activeElement !== focused) trackFocus()
					})
				}, { signal: listeners.signal })
				trackFocus()
				return () => {
					listeners.abort()
					observer.disconnect()
					view.cancelAnimationFrame(frame)
					focused = null
				}
			}),
			(cleanup) => Effect.sync(cleanup),
		),
	)

/** Restores the grid's tab stop if a render removes its focused cell. VirtualList may already have moved focus. */
export const RestoreCollectionFocus = /* @__PURE__ */ Mount.makeStream("Collection.RestoreFocus", {}, restoreFocus)

/**
 * The page's main list takes the list keys while nothing has focus: on a fresh page, j, k, ↓ or ↑
 * move focus into the grid at its current cell, as if it had been tabbed to.
 */
const pageKeys = (node: HTMLElement, find: (node: HTMLElement) => HTMLElement | undefined) =>
	Stream.callback<never>(() =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const doc = node.ownerDocument
				const keydown = (event: KeyboardEvent) => {
					if (doc.activeElement !== doc.body || event.repeat || event.isComposing) return
					if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
					if (!["j", "k", "ArrowDown", "ArrowUp"].includes(event.key)) return
					const target = find(node)
					if (target === undefined) return
					event.preventDefault()
					target.focus()
				}
				doc.addEventListener("keydown", keydown)
				return () => doc.removeEventListener("keydown", keydown)
			}),
			(cleanup) => Effect.sync(cleanup),
		),
	)

/** `RestoreCollectionFocus`, for the page's main list: it also takes the list keys while nothing has focus. */
export const RestoreCollectionFocusWithPageKeys = /* @__PURE__ */ Mount.makeStream(
	"Collection.RestoreFocusWithPageKeys",
	{},
	(node: HTMLElement) =>
		Stream.merge(
			restoreFocus(node),
			pageKeys(node, (grid) =>
				[...grid.querySelectorAll<HTMLElement>(`${cell}[tabindex="0"]`)].find(
					(each) => each.closest(collection) === grid,
				),
			),
		),
)

/**
 * The list keys for a page whose main list keeps one tab stop of its own (a roving
 * `tabindex="0"`, as the inbox's rows do): j, k, ↓ or ↑ on a fresh page move focus to it.
 */
export const ListPageKeys = /* @__PURE__ */ Mount.makeStream("Collection.ListPageKeys", {}, (node: HTMLElement) =>
	pageKeys(node, (list) => list.querySelector<HTMLElement>('[tabindex="0"]') ?? undefined),
)
