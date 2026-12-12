import { Effect } from "effect"

/** Hands the reader a file made here, through the browser's own download: a backup, a doc's text. */
export const saveFile = (name: string, type: string, contents: string): Effect.Effect<void> =>
	Effect.sync(() => {
		const url = URL.createObjectURL(new Blob([contents], { type }))
		const link = document.createElement("a")
		link.href = url
		link.download = name
		link.click()
		URL.revokeObjectURL(url)
	})
