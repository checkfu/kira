import { Mount } from "effect/ui"
import { Effect, Queue, Schema, Stream } from "effect"

// How files reach an upload control besides its picker: dragged onto it, dragged anywhere on the
// page, or pasted. One mount on the control's element listens for all three and lets go of every
// listener when the element goes.
//
// A drag counts only when it carries files, so dragging text or a card past the zone changes
// nothing. Enter and leave fire for every child the pointer crosses, so each target keeps a depth
// count rather than trusting a single leave. With `page`, a drop anywhere on the page is taken (and
// the browser doesn't open the file in the tab), and a paste anywhere that nothing else took is too.

/** What the person is doing with files right now, or what they handed over. */
export type Received =
	| { readonly _tag: "Over"; readonly where: "none" | "page" | "zone" }
	| { readonly _tag: "Files"; readonly files: ReadonlyArray<File>; readonly via: "drop" | "paste" }

const carriesFiles = (event: DragEvent) => [...(event.dataTransfer?.types ?? [])].includes("Files")

/** Whether a paste landed where typed text belongs: a field keeps its own paste of text. */
const editable = (target: EventTarget | null) =>
	target instanceof HTMLElement &&
	(target.isContentEditable || target.matches("input:not([type=file]), textarea, select"))

/** A pasted file with a name: an image pasted has none, and gets one from its type, "Pasted image.png". */
export const pastedNamed = (file: File): File => {
	if (file.name !== "" && file.name !== "image.png") {
		return file
	}
	const ext = file.type.split("/")[1]?.replace("jpeg", "jpg").replace("svg+xml", "svg") ?? "bin"
	return new File([file], `Pasted ${file.type.startsWith("image/") ? "image" : "file"}.${ext}`, {
		type: file.type,
		lastModified: file.lastModified,
	})
}

/**
 * Pasted files, each with a name: those on the clipboard, or images copied from a page or a
 * screenshot tool, which arrive as items.
 */
export const pastedFiles = (data: DataTransfer | null): ReadonlyArray<File> => {
	if (data === null) {
		return []
	}
	const files = [...data.files]
	const fromItems =
		files.length > 0
			? []
			: [...data.items]
					.filter((i) => i.kind === "file")
					.map((i) => i.getAsFile())
					.filter((f): f is File => f !== null)
	return [...files, ...fromItems].map(pastedNamed)
}

export const ReceiveArgs = {
	/** take drops and pastes anywhere on the page, and say so while files are dragged over it */
	page: Schema.Boolean,
	/** take nothing: no drop, no paste */
	disabled: Schema.Boolean,
}

/**
 * Listens on `node` (and on the document, with `page`) for files dragged over, dropped or pasted.
 * Reports `Over` as the drag moves between the page, the zone and away, and `Files` with what
 * arrived.
 */
export const ReceiveFiles = Mount.makeStream(
	"Upload.ReceiveFiles",
	{ args: ReceiveArgs },
	(node: HTMLElement, args, changes) =>
		Stream.callback<Received>((queue) =>
			Effect.gen(function* () {
				let current = args
				const doc = node.ownerDocument
				let zoneDepth = 0
				let pageDepth = 0
				let last: "none" | "page" | "zone" = "none"
				const report = (where: "none" | "page" | "zone") => {
					if (where === last) {
						return
					}
					last = where
					Queue.offerUnsafe(queue, { _tag: "Over", where })
				}
				const where = () =>
					zoneDepth > 0 ? "zone" : pageDepth > 0 && current.page ? "page" : "none"
				const reset = () => {
					zoneDepth = 0
					pageDepth = 0
					report("none")
				}
				const take = (files: ReadonlyArray<File>, via: "drop" | "paste") => {
					if (files.length > 0) {
						Queue.offerUnsafe(queue, { _tag: "Files", files, via })
					}
				}

				const zoneEnter = (event: DragEvent) => {
					if (current.disabled || !carriesFiles(event)) {
						return
					}
					event.preventDefault()
					zoneDepth++
					report(where())
				}
				const zoneOver = (event: DragEvent) => {
					if (current.disabled || !carriesFiles(event)) {
						return
					}
					event.preventDefault()
					if (event.dataTransfer !== null) {
						event.dataTransfer.dropEffect = "copy"
					}
					// a drag that started outside the window enters a child first; count it once
					if (zoneDepth === 0) {
						zoneDepth = 1
					}
					report(where())
				}
				const zoneLeave = (event: DragEvent) => {
					if (current.disabled || !carriesFiles(event)) {
						return
					}
					zoneDepth = Math.max(0, zoneDepth - 1)
					report(where())
				}
				const zoneDrop = (event: DragEvent) => {
					if (current.disabled || !carriesFiles(event)) {
						return
					}
					event.preventDefault()
					// the page's listener mustn't take it a second time
					event.stopPropagation()
					const files = [...(event.dataTransfer?.files ?? [])]
					reset()
					take(files, "drop")
				}

				const pageEnter = (event: DragEvent) => {
					if (current.disabled || !current.page || !carriesFiles(event)) {
						return
					}
					pageDepth++
					report(where())
				}
				const pageOver = (event: DragEvent) => {
					if (current.disabled || !current.page || !carriesFiles(event)) {
						return
					}
					// without this the browser opens a file dropped beside the zone in place of the app
					event.preventDefault()
					if (event.dataTransfer !== null) {
						event.dataTransfer.dropEffect = "copy"
					}
					if (pageDepth === 0) {
						pageDepth = 1
					}
					report(where())
				}
				const pageLeave = (event: DragEvent) => {
					if (current.disabled || !current.page || !carriesFiles(event)) {
						return
					}
					pageDepth = Math.max(0, pageDepth - 1)
					// leaving the window reports a leave with no element to go to
					if (event.relatedTarget === null && pageDepth > 0) {
						pageDepth = 0
					}
					report(where())
				}
				const pageDrop = (event: DragEvent) => {
					if (current.disabled || !current.page || !carriesFiles(event) || event.defaultPrevented) {
						return
					}
					event.preventDefault()
					const files = [...(event.dataTransfer?.files ?? [])]
					reset()
					take(files, "drop")
				}
				// Escape during a drag, or a drop somewhere else, ends it without a leave on our targets
				const ended = () => reset()

				const paste = (event: ClipboardEvent) => {
					if (current.disabled || event.defaultPrevented) {
						return
					}
					const inside = event.target instanceof Node && node.contains(event.target)
					if (!inside && !current.page) {
						return
					}
					const files = pastedFiles(event.clipboardData)
					if (files.length === 0) {
						return
					}
					// a text field elsewhere keeps text; files have nowhere else to go, so they come here
					if (
						!inside &&
						editable(event.target) &&
						(event.clipboardData?.types ?? []).includes("text/plain")
					) {
						return
					}
					event.preventDefault()
					take(files, "paste")
				}

				yield* Effect.forkScoped(
					Stream.runForEach(changes, (next) =>
						Effect.sync(() => {
							current = next
							if (next.disabled) {
								reset()
							}
						}),
					),
				)
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						node.addEventListener("dragenter", zoneEnter)
						node.addEventListener("dragover", zoneOver)
						node.addEventListener("dragleave", zoneLeave)
						node.addEventListener("drop", zoneDrop)
						doc.addEventListener("dragenter", pageEnter)
						doc.addEventListener("dragover", pageOver)
						doc.addEventListener("dragleave", pageLeave)
						doc.addEventListener("drop", pageDrop)
						doc.addEventListener("dragend", ended)
						doc.addEventListener("paste", paste)
					}),
					() =>
						Effect.sync(() => {
							node.removeEventListener("dragenter", zoneEnter)
							node.removeEventListener("dragover", zoneOver)
							node.removeEventListener("dragleave", zoneLeave)
							node.removeEventListener("drop", zoneDrop)
							doc.removeEventListener("dragenter", pageEnter)
							doc.removeEventListener("dragover", pageOver)
							doc.removeEventListener("dragleave", pageLeave)
							doc.removeEventListener("drop", pageDrop)
							doc.removeEventListener("dragend", ended)
							doc.removeEventListener("paste", paste)
						}),
				)
			}),
		),
)

/**
 * An image's thumbnail from its `File`: an object URL made when the <img> mounts and revoked when it
 * goes, so a queue of a hundred photos holds no memory after its rows leave. If the browser can't
 * draw it (a damaged file, HEIC in most browsers), the <img> hides and the type tile under it shows.
 */
export const ShowThumbnail = Mount.makeStream(
	"Upload.ShowThumbnail",
	{ args: { file: Schema.optional(Schema.instanceOf(File)), src: Schema.optional(Schema.String) } },
	(node: HTMLImageElement, args) =>
		Stream.callback<never>(() =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const failed = () => {
						node.hidden = true
					}
					const loaded = () => {
						node.hidden = false
					}
					node.addEventListener("error", failed)
					node.addEventListener("load", loaded)
					let url: string | null = null
					if (args.src !== undefined) {
						node.src = args.src
					} else if (args.file !== undefined && typeof URL.createObjectURL === "function") {
						url = URL.createObjectURL(args.file)
						node.src = url
					} else {
						node.hidden = true
					}
					return () => {
						node.removeEventListener("error", failed)
						node.removeEventListener("load", loaded)
						if (url !== null) {
							URL.revokeObjectURL(url)
						}
					}
				}),
				(release) => Effect.sync(release),
			),
		),
)
