import type { Effect } from "effect"
import { HtmlFiles } from "effect/ui/html"

/**
 * Hands the reader a file made here: a backup, a doc's text, a design's export. It goes through
 * the host's own files service, so the browser saves it and a test sees what was asked for.
 */
export const saveFile = (name: string, type: string, contents: string): Effect.Effect<void> =>
	HtmlFiles.download(new File([contents], name, { type }))
