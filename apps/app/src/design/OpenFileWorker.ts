import { openedFile } from "./OpenedFile.ts"
import type { FileAnswer, FileAsk } from "./OpenedAs.ts"

// Reads a saved design file off the main thread: one question a worker, which is then ended. A file
// takes seconds to decode and hundreds of megabytes to hold, none of it on the page.

const answered = ({ bytes, pages }: FileAsk): FileAnswer => {
	try {
		const { summary, designs, pictures } = openedFile(new Uint8Array(bytes))
		if (pages === null) {
			return { _tag: "Summary", summary }
		}
		const made = designs(pages)
		const used = new Set(made.flatMap((design) => design.pictures))
		return {
			_tag: "Designs",
			designs: made,
			pictures: new Map([...pictures].filter(([hash]) => used.has(hash))),
		}
	} catch (error) {
		// it throws in words
		return {
			_tag: "Unread",
			reason: error instanceof Error ? error.message : "That file couldn't be read.",
		}
	}
}

addEventListener("message", ({ data }: MessageEvent<FileAsk>) => postMessage(answered(data)))
