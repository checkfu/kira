import { Effect, Queue, Stream } from "effect"
import { Mount } from "effect/ui"
import { notSent, uploaded, withUploading } from "./PastedPictures.ts"
import { pastedFiles } from "./ui/uicontext/components/upload/Receive.ts"

// A description field that has no record yet (the new issue dialog) takes a pasted picture the way
// a record's does: a line at the caret at once that says it is uploading, then the picture. The
// picture goes up as it is pasted, under no record; the board attaches it to the issue when the
// issue is filed. The field's words are the owner's, so each change is told to it as the words now
// in the field, and it writes them back.

/** The bytes up under a new id, as the board's file route takes them; the id is what a description names. */
const send = async (file: File): Promise<string> => {
	const bytes = await file.arrayBuffer()
	const hash = await crypto.subtle.digest("SHA-256", bytes)
	const digest = [...new Uint8Array(hash)]
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join("")
	const id = `file_${crypto.randomUUID().replaceAll("-", "")}`
	const params = new URLSearchParams({
		name: file.name,
		kind: file.type === "" ? "application/octet-stream" : file.type,
		digest,
	})
	const answer = await fetch(`/api/files/${id}?${params.toString()}`, {
		method: "PUT",
		body: bytes,
	})
	if (!answer.ok) {
		throw new Error(`${file.name} couldn't be sent.`)
	}
	return id
}

/** Pastes so far, so each one's lines are told apart from the others'. */
let pastes = 0

/**
 * On a description's textarea: pictures pasted into it. Reports the field's words each time they
 * change here; words pasted as text are the browser's, as ever.
 */
export const PastePictures = Mount.makeStream(
	"NewIssue.PastePictures",
	{},
	(node: HTMLTextAreaElement) =>
		Stream.callback<string>((queue) =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const tell = (words: string) => {
						if (words !== node.value) {
							Queue.offerUnsafe(queue, words)
						}
					}
					const onPaste = (event: ClipboardEvent) => {
						const pictures = pastedFiles(event.clipboardData).filter((file) =>
							file.type.startsWith("image/"),
						)
						if (pictures.length === 0 || node.readOnly) {
							return
						}
						event.preventDefault()
						pastes += 1
						const request = `paste${pastes}`
						const named = pictures.map((file, index) => ({ index, name: file.name }))
						const at = node.selectionStart
						const next = withUploading(node.value, at, request, named)
						tell(next.text)
						pictures.forEach((file, index) => {
							send(file).then(
								(id) => tell(uploaded(node.value, request, index, { id, name: file.name })),
								() => tell(notSent(node.value, request, index, file.name)),
							)
						})
					}
					node.addEventListener("paste", onPaste)
					return onPaste
				}),
				(onPaste) => Effect.sync(() => node.removeEventListener("paste", onPaste)),
			).pipe(Effect.andThen(Effect.never)),
		),
)
