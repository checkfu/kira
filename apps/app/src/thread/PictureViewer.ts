import type { File as StoredFile } from "@kira/board/Files"
import { SHOWN_PICTURES } from "@kira/board/Files"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import type { Html } from "effect/ui/html"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { Dialog } from "../ui/uicontext/components/Dialog.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { text } from "../text.stylex.ts"

/**
 * Which posted picture is being looked at: none, or one of a message's pictures by its place
 * among them (as `picturesOf` lists them).
 */
export const Viewing = Schema.Union([
	Schema.TaggedStruct("Closed", {}),
	Schema.TaggedStruct("Open", { message: Schema.String, index: Schema.Int }),
])
export type Viewing = typeof Viewing.Type

export const CLOSED: Viewing = { _tag: "Closed" }

/** The model field: a page saved by an older build has none, and opens with the viewer closed. */
export const viewingField = Viewing.pipe(Schema.withDecodingDefaultKey(Effect.succeed(CLOSED)))

/** A message's pictures, in the order its thumbnails show them: what the viewer goes through. */
export const picturesOf = (files: ReadonlyArray<StoredFile>): ReadonlyArray<StoredFile> =>
	files.filter((file) => !file.archived && SHOWN_PICTURES.has(file.kind))

/** Where a file's bytes are served. */
export const fileHref = (file: { readonly id: string }) => `/api/files/${file.id}`

const styles = stylex.create({
	body: {
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		paddingInline: space.xxl,
		paddingBottom: space.xxl,
	},
	// fitted to the window, never past it, whatever its shape
	picture: {
		display: "block",
		maxWidth: "100%",
		maxHeight: "calc(100dvh - 220px)",
		marginInline: "auto",
		objectFit: "contain",
		borderRadius: 6,
	},
	bar: { display: "flex", alignItems: "center", gap: space.sm },
	count: { color: color.muted, fontSize: text.base, fontVariantNumeric: "tabular-nums" },
	end: { marginInlineStart: "auto" },
})

/**
 * The viewer over the page: the picture fitted to the window, its name as the title, the original
 * a link away (a new tab), and Left and Right through the message's other pictures. Close, Escape
 * and a press outside close it, and focus goes back to the thumbnail that opened it.
 */
export const pictureViewer = <M>(
	h: Html.H<M>,
	options: {
		readonly viewing: Viewing
		/** the open message's pictures, by `picturesOf`; none while closed */
		readonly pictures: ReadonlyArray<StoredFile>
		readonly closed: M
		readonly moved: (index: number) => M
	},
) => {
	const { viewing, pictures } = options
	const count = pictures.length
	const index = viewing._tag === "Open" ? Math.min(viewing.index, count - 1) : 0
	const picture = viewing._tag === "Open" ? pictures[index] : undefined
	const step = (by: number) => options.moved((index + by + count) % count)
	return Dialog(h, {
		key: "picture-viewer",
		open: picture !== undefined,
		onOpenChange: (open) => (open ? undefined : options.closed),
		title: picture?.name ?? "Picture",
		size: "lg",
		children:
			picture === undefined
				? []
				: h.div
						.attrs(sx(styles.body))
						.on(
							"keydown",
							({ key }) =>
								count < 2
									? undefined
									: key === "ArrowRight"
										? step(1)
										: key === "ArrowLeft"
											? step(-1)
											: undefined,
							{ preventDefault: true },
						)
						.children(
							h.img.attrs({ src: fileHref(picture), alt: picture.name, ...sx(styles.picture) }),
							h.div.attrs(sx(styles.bar)).children(
								count > 1 &&
									Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
										.attrs({ "aria-label": "Previous picture", title: "Previous picture" })
										.on("click", step(-1))
										.children(FrameIcon(h, "back", 15)),
								count > 1 && h.span.attrs(sx(styles.count)).children(`${index + 1} of ${count}`),
								count > 1 &&
									Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
										.attrs({ "aria-label": "Next picture", title: "Next picture" })
										.on("click", step(1))
										.children(FrameIcon(h, "forward", 15)),
								h.span
									.attrs(sx(styles.end))
									.children(
										ButtonLink(h, fileHref(picture), { size: "sm" })
											.attrs({ target: "_blank", rel: "noopener" })
											.children("Open original"),
									),
								// a way out that is seen, beside Escape and a press outside
								Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", options.closed)
									.children("Close"),
							),
						),
	})
}
