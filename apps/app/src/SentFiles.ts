import { withPaths } from "@kira/board/SentWith"
import type { SentFile } from "@kira/board/SentWith"
import * as stylex from "@stylexjs/stylex"
import type { Html } from "effect/ui/html"
import { FileCard } from "./ui/uicontext/components/FileList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, space, stroke } from "./ui/uicontext/components/tokens.stylex.ts"

// The files a person sent with a message. They go beside its words, never in them: the agent is told
// where each is, and the person sees the file.

/** What a file was given as: `size` is the server's, and one from before it sent files beside words has none. */
export interface GivenFile {
	readonly name: string
	readonly path: string
	readonly size?: number | undefined
}

/** A message's words and files as they are sent: under the words to a server that would drop them beside. */
export const sentAs = (
	text: string,
	given: ReadonlyArray<GivenFile>,
): { readonly text: string; readonly attached: ReadonlyArray<SentFile> } => {
	const attached = given.flatMap(({ name, path, size }) =>
		size === undefined ? [] : [{ name, path, size }],
	)
	return attached.length === given.length
		? { text, attached }
		: {
				text: withPaths(
					text,
					given.map((file) => file.path),
				),
				attached: [],
			}
}

/** What files with no words of their own are sent with: a message says something. */
export const wordsFor = (text: string, files: number): string =>
	text.trim() !== "" || files === 0
		? text
		: files === 1
			? "Take a look at this."
			: "Take a look at these."

/** Where a conversation's sent file is opened. */
export const sentFileHref = (of: "bot" | "code", id: string, path: string): string =>
	`${of === "bot" ? "/api/bots/chats" : "/api/code/sessions"}/${id}/attached?path=${encodeURIComponent(path)}`

const styles = stylex.create({
	files: {
		alignSelf: "flex-end",
		display: "flex",
		flexDirection: "column",
		alignItems: "flex-end",
		gap: space.xs,
		maxInlineSize: "min(85%, 560px)",
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	file: {
		display: "block",
		minWidth: 0,
		borderRadius: corner.card,
		color: "inherit",
		textDecoration: "none",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: 2,
	},
	card: { width: "18rem", maxWidth: "100%" },
})

/** The files of one message, on its person's side under its words; each opens on a press once `hrefOf` has where. */
export const SentFilesView = <M>(
	h: Html.H<M>,
	files: ReadonlyArray<SentFile>,
	hrefOf: ((path: string) => string) | null,
) =>
	h.ul.attrs({ "aria-label": "Files sent", ...sx(styles.files) }).children(
		files.map((file) => {
			const card = FileCard(h, {
				file: {
					id: file.path,
					name: file.name,
					...(file.size === undefined ? {} : { size: file.size }),
				},
				style: styles.card,
			})
			return h.li.key(file.path).children(
				hrefOf === null
					? card
					: h.a
							.attrs({
								href: hrefOf(file.path),
								target: "_blank",
								rel: "noopener",
								"aria-label": `Open ${file.name}`,
								...sx(styles.file),
							})
							.children(card),
			)
		}),
	)
