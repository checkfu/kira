import type { Html } from "effect/ui/html"
import { descriptionBlocks } from "./DescriptionBlocks.ts"
import { Editor } from "./ui/uicontext/components/Editor.ts"

/**
 * Markdown drawn to be read: the one place the app does it. The text is drawn as the block
 * editor's blocks, read-only, and never written back. A picture shows only when it is one of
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
	},
) =>
	Editor(h, {
		key: `read:${options.id}`,
		props: {
			id: `read-${options.id}`,
			label: options.label,
			blocks: descriptionBlocks(options.text, options.pictures),
			readOnly: true,
		},
	})
