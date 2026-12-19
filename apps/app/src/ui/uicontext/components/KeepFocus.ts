import { Mount } from "effect/ui"
import { isHtmlElement, isNode } from "./Nodes.ts"
import { Effect, Stream } from "effect"

const focusable =
	"button:not([aria-disabled=true]), select, input, a[href], [tabindex]:not([tabindex='-1'])"

/**
 * Keeps focus in a list when the row that had it goes away (an invitation revoked, a member
 * removed): focus moves to the row that took its place, or the one before it when it was last.
 *
 *   h.ul.onMount(KeepFocus({})).children(...rows)
 */
export const KeepFocus = /* @__PURE__ */ Mount.makeStream("KeepFocus", {}, (node: HTMLElement) =>
	Stream.callback<never>(() =>
		Effect.acquireRelease(
			Effect.sync(() => {
				let last = -1
				const rows = () => [...node.children].filter(isHtmlElement)
				const onFocusIn = (event: FocusEvent) => {
					const target = event.target
					const row = isNode(target) ? rows().find((r) => r.contains(target)) : undefined
					last = row === undefined ? -1 : rows().indexOf(row)
				}
				const observer = new MutationObserver(() => {
					const active = document.activeElement
					if (last === -1 || (active !== null && active !== document.body && active.isConnected)) {
						return
					}
					const now = rows()
					const row = now[Math.min(last, now.length - 1)]
					const target = row?.querySelector<HTMLElement>(focusable) ?? row
					if (target === undefined) {
						return
					}
					if (target === row && !row.hasAttribute("tabindex")) {
						row.setAttribute("tabindex", "-1")
					}
					target.focus({ preventScroll: true })
				})
				node.addEventListener("focusin", onFocusIn)
				observer.observe(node, { childList: true })
				return { onFocusIn, observer }
			}),
			({ onFocusIn, observer }) =>
				Effect.sync(() => {
					node.removeEventListener("focusin", onFocusIn)
					observer.disconnect()
				}),
		),
	),
)
