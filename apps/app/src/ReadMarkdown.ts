import type { Html } from "effect/ui/html"
import { descriptionBlocks } from "./DescriptionBlocks.ts"
import { Editor } from "./ui/uicontext/components/Editor.ts"

/**
 * Markdown drawn to be read: the one place the app does it. The text is drawn as the block
 * editor's blocks, read-only, and never written back by it: a to-do ticked is the caller's to write. A picture shows only when it is one of
 * `pictures`, the stored files of the record the text belongs to; any other is a link.
 */
export const ReadMarkdown = <M>(
	h: Html.H<M>,
	options: {
		/** unique on the page: the record's id */
		readonly id: string
		/** what the text is, for assistive tech: "Description" */
		readonly label: string
		readonly text: string
		readonly pictures: ReadonlySet<string>
		/** given, its to-dos tick: the `nth` (from 0) ticked, or not */
		readonly onTick?: (nth: number, checked: boolean) => M
	},
) =>
	Editor(h, {
		key: `read:${options.id}`,
		props: {
			id: `read-${options.id}`,
			label: options.label,
			blocks: descriptionBlocks(options.text, options.pictures),
			readOnly: true,
			...(options.onTick !== undefined && { ticks: true }),
		},
		...(options.onTick !== undefined && {
			onEmit: (event) =>
				event._tag === "RequestedTick" ? options.onTick?.(event.nth, event.checked) : undefined,
		}),
	})
