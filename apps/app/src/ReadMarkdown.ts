import type { Html } from "effect/ui/html"
import { descriptionBlocks } from "./DescriptionBlocks.ts"
import { withKeys } from "./doc/Mentions.ts"
import { Editor } from "./ui/uicontext/components/Editor.ts"

/**
 * Markdown drawn to be read: the one place the app does it. The text is drawn as the block
 * editor's blocks, read-only, and never written back by it: a to-do ticked is the caller's to write. A picture shows only when it is one of
 * `pictures`, the stored files of the record the text belongs to; any other is a link. A bare key
 * of the workspace's issues links to its issue.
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
		/** the workspace's issue prefix: "KIR"; left out, a key stays words */
		readonly prefix?: string
	},
) =>
	Editor(h, {
		key: `read:${options.id}`,
		props: {
			id: `read-${options.id}`,
			label: options.label,
			blocks: withKeys(descriptionBlocks(options.text, options.pictures), options.prefix ?? ""),
			readOnly: true,
			...(options.onTick !== undefined && { ticks: true }),
		},
		...(options.onTick !== undefined && {
			onEmit: (event) =>
				event._tag === "RequestedTick" ? options.onTick?.(event.nth, event.checked) : undefined,
		}),
	})
