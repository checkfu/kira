import { Schema } from "effect"

// AI inputs: what a person gives the AI besides words. A picture it can look at, a PDF it can read,
// a short voice note it can listen to. They ride along with one ask (a new issue written from a
// screenshot, a question in a chat) and belong to the person who gave them. The rules for what a
// file may be are here, so every host refuses the same files with the same words.

/** What the AI does with it: looks at a picture, reads a PDF, listens to a voice note. */
export const AiInputKind = /* @__PURE__ */ Schema.Literals(["image", "document", "audio"])
export type AiInputKind = typeof AiInputKind.Type

export const AiInput = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	/** the media type, without parameters: "image/png", "audio/webm" */
	type: Schema.String,
	kind: AiInputKind,
	/** in bytes */
	size: Schema.Number,
	/** where it is: a blob, file or data address a page can show and an app can upload */
	uri: Schema.String,
	/** a voice note's length, in seconds */
	seconds: Schema.optional(Schema.Number),
})
export type AiInput = typeof AiInput.Type

const MiB = 1024 * 1024
/** The most each kind may weigh: a picture 5 MB, a PDF or a few minutes of speech 10 MB. */
export const aiInputMaxBytes: Readonly<Record<AiInputKind, number>> = {
	image: 5 * MiB,
	document: 10 * MiB,
	audio: 10 * MiB,
}
/** How many go with one ask. */
export const AI_INPUTS_MAX = 4
/** A voice note stops on its own after this long, so a forgotten one ends. */
export const VOICE_NOTE_MAX_SECONDS = 5 * 60

const IMAGE_TYPES: ReadonlyArray<string> = ["image/png", "image/jpeg", "image/gif", "image/webp"]
const AUDIO_TYPES: ReadonlyArray<string> = [
	"audio/webm",
	"audio/ogg",
	"audio/mpeg",
	"audio/mp4",
	"audio/x-m4a",
	"audio/aac",
	"audio/wav",
	"audio/x-wav",
]
const EXTENSIONS: Readonly<Record<string, string>> = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	pdf: "application/pdf",
	webm: "audio/webm",
	ogg: "audio/ogg",
	mp3: "audio/mpeg",
	m4a: "audio/x-m4a",
	aac: "audio/aac",
	wav: "audio/wav",
}

/** `audio/webm;codecs=opus` is `audio/webm`; a file the system gave no type is typed by its name. */
export const baseType = (type: string, name = ""): string => {
	const t = (type.split(";")[0] ?? "").trim().toLowerCase()
	return t !== "" ? t : (EXTENSIONS[name.split(".").at(-1)?.toLowerCase() ?? ""] ?? "")
}

/** The kind a file is, or null when the AI can't take it. */
export const kindOfType = (type: string, name = ""): AiInputKind | null => {
	const t = baseType(type, name)
	return IMAGE_TYPES.includes(t)
		? "image"
		: t === "application/pdf"
			? "document"
			: AUDIO_TYPES.includes(t)
				? "audio"
				: null
}

/** What a file picker should offer: pictures and PDFs, and voice notes when they're taken. */
export const aiInputAccept = (audio: boolean): ReadonlyArray<string> => [
	...IMAGE_TYPES,
	"application/pdf",
	...(audio ? AUDIO_TYPES : []),
]

/** Why a file can't go to the AI, before it's sent anywhere: the kind of problem, or null. */
export type AiInputProblem = "type" | "empty" | "size" | "count"
export const problemOf = (
	file: { readonly name: string; readonly type: string; readonly size: number },
	audio = true,
): AiInputProblem | null => {
	const kind = kindOfType(file.type, file.name)
	if (kind === null || (kind === "audio" && !audio)) {
		return "type"
	}
	if (file.size < 1) {
		return "empty"
	}
	return file.size > aiInputMaxBytes[kind] ? "size" : null
}

/**
 * Splits what was handed over into what's taken and what isn't: a file of the wrong type, empty or
 * too large is refused, and past `AI_INPUTS_MAX` (with `held` already there) the rest are too.
 */
export const admit = <
	F extends { readonly name: string; readonly type: string; readonly size: number },
>(
	files: ReadonlyArray<F>,
	held: number,
	audio = true,
): {
	readonly taken: ReadonlyArray<F & { readonly kind: AiInputKind }>
	readonly refused: ReadonlyArray<{ readonly name: string; readonly problem: AiInputProblem }>
} => {
	const taken: Array<F & { readonly kind: AiInputKind }> = []
	const refused: Array<{ readonly name: string; readonly problem: AiInputProblem }> = []
	for (const file of files) {
		const problem =
			problemOf(file, audio) ?? (held + taken.length >= AI_INPUTS_MAX ? "count" : null)
		if (problem === null) {
			taken.push({
				...file,
				type: baseType(file.type, file.name),
				kind: kindOfType(file.type, file.name)!,
			})
		} else {
			refused.push({ name: file.name, problem })
		}
	}
	return { taken, refused }
}

/** A voice note's length as it's read: "0:07", "2:15". */
export const clockOf = (seconds: number): string => {
	const s = Math.max(0, Math.round(seconds))
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}
