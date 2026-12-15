import { Mount } from "effect/ui"
import { Effect, Stream } from "effect"
import { isHtmlElement } from "./Nodes.ts"

const collection = "[data-uicontext-collection]"
const cell = ':is([role="columnheader"], [role="rowheader"], [role="gridcell"])'

/** The grid's tab stop, put back if a render removes its focused cell. VirtualList may already have moved focus. */
const restoreFocus = (node: HTMLElement) =>
	Stream.callback<never>(() =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const doc = node.ownerDocument
				const view = doc.defaultView
				if (view === null) {
					return () => {}
				}

				const ownsCell = (element: Element | null): element is HTMLElement =>
					isHtmlElement(element) &&
					element.matches(`${cell}[tabindex]`) &&
					element.closest(collection) === node

				let focused: HTMLElement | null = null
				let frame = 0
				const observer = new MutationObserver(() => {
					if (focused === null || focused.isConnected) {
						return
					}
					const removed = focused
					observer.disconnect()
					frame = view.requestAnimationFrame(() => {
						if (focused !== removed) {
							return
						}
						focused = null
						if (!node.isConnected || doc.activeElement !== doc.body) {
							return
						}
						for (const target of node.querySelectorAll<HTMLElement>(`${cell}[tabindex="0"]`)) {
							if (!ownsCell(target)) {
								continue
							}
							target.focus()
							break
						}
					})
				})
				const trackFocus = () => {
					view.cancelAnimationFrame(frame)
					const active = doc.activeElement
					// a cell, or a cell's editor: when either goes with focus in it, focus goes to the list's cell
					focused = isHtmlElement(active) && node.contains(active) ? active : null
					if (focused === null) {
						observer.disconnect()
					} else {
						observer.observe(node, { childList: true, subtree: true })
					}
				}
				const listeners = new AbortController()
				node.addEventListener("focusin", trackFocus, { signal: listeners.signal })
				node.addEventListener(
					"focusout",
					() => {
						// A removed element can dispatch focusout before the DOM commit finishes.
						queueMicrotask(() => {
							if (focused?.isConnected === true && doc.activeElement !== focused) {
								trackFocus()
							}
						})
					},
					{ signal: listeners.signal },
				)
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
export const RestoreCollectionFocus = /* @__PURE__ */ Mount.makeStream(
	"Collection.RestoreFocus",
	{},
	restoreFocus,
)
