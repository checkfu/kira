import { Schema } from "effect"

/** How putting a layer's picture on the clipboard went: there, or why not. */
export const PictureCopied = Schema.Literals(["copied", "unsupported", "refused", "undrawn"])

/** What the clipboard's helper says went wrong, as how the copy went. */
export const copyFailed = (why: string): typeof PictureCopied.Type =>
	why === "no clipboard" ? "unsupported" : why === "blocked" ? "refused" : "undrawn"
