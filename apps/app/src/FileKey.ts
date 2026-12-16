import type { Html } from "effect/ui/html"
import { isMac, Kbd, KeyHint } from "./ui/uicontext/components/Kbd.ts"

/**
 * The key that files a new record from either field, shown on the button that does the same: Enter
 * alone goes on from the name, so the form says which key finishes. Named for the machine it runs
 * on; not read out with the button's name (the button carries `aria-keyshortcuts`), and gone on touch.
 */
export const fileKey = <M>(h: Html.H<M>) =>
	KeyHint(h)
		.attrs({ "aria-hidden": "true" })
		.children(Kbd(h, "mod+enter", { size: "sm", tone: "inherit", mac: isMac() }))

/** The same key, as the button's `aria-keyshortcuts` says it. */
export const FILE_KEYS = () => (isMac() ? "Meta+Enter" : "Control+Enter")
