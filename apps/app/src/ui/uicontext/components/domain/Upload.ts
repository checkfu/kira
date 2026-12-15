import { Schema } from "effect"
import { formatCount, formatNumber, middleTruncate } from "./Format.ts"
import { Outcome } from "./Outcome.ts"
import { uploadLabels } from "../locale/en/upload.ts"

// Upload: the plain facts every upload component shares. The app owns the transfer: a component
// hands it the `File`s the person chose and asks it to pause, resume, cancel, retry or remove, and the
// app passes back each file's progress and its Outcome. A file is `queued` until the app answers its
// upload request (`Pending`), `uploading` while it's pending, `paused` when the app says so, `done`
// once `Accepted` and `failed` once `Refused`, with the reason to show.

/** What a picker, drop or paste may take. Every rule is optional. */
export const UploadAccept = /* @__PURE__ */ Schema.Struct({
	/** MIME types ("image/png", "image/*") and extensions (".csv") */
	types: Schema.optional(Schema.Array(Schema.String)),
	/** how the types read in a sentence: "PNG, JPG or SVG"; made from `types` when left out */
	typeLabel: Schema.optional(Schema.String),
	/** what a file of the wrong type isn't: "an image we can show"; "a file we can take" by default */
	typeNoun: Schema.optional(Schema.String),
	/** the largest file, in bytes */
	maxSize: Schema.optional(Schema.Number),
	/** how many files in all, counting those already added */
	maxFiles: Schema.optional(Schema.Number),
	/** take empty files; refused by default, since a 0-byte file is almost always a mistake */
	allowEmpty: Schema.optional(Schema.Boolean),
})
export type UploadAccept = typeof UploadAccept.Type

/** A file the rules turned away, and the sentence that says why. */
export const UploadRefusal = /* @__PURE__ */ Schema.Struct({
	/** the file's name; for `count`, the first file left out */
	name: Schema.String,
	reason: Schema.Literals(["type", "size", "empty", "count"]),
	message: Schema.String,
})
export type UploadRefusal = typeof UploadRefusal.Type

// A browser's File, known by what it says it is: a phone has no File class to test against.
const BrowserFile = /* @__PURE__ */ Schema.declare(
	(u): u is File => Object.prototype.toString.call(u) === "[object File]",
	{ expected: "File" },
)

/** One file in an upload: what it is, how far it got, and the app's answer. */
export const UploadItem = /* @__PURE__ */ Schema.Struct({
	/** the app's id for it; also the request id of its Outcome */
	id: Schema.String,
	name: Schema.String,
	/** in bytes */
	size: Schema.Number,
	/** its MIME type, "" when the browser doesn't know */
	type: Schema.String,
	/** bytes sent so far */
	loaded: Schema.optional(Schema.Number),
	/** bytes a second, for the time left */
	rate: Schema.optional(Schema.Number),
	/** the app stopped it, and can go on from `loaded` */
	paused: Schema.optional(Schema.Boolean),
	/** Pending while it uploads, Accepted once stored, Refused with the reason it failed; none while queued */
	outcome: Schema.optional(Outcome),
	/** a URL to show for an image already stored */
	preview: Schema.optional(Schema.String),
	/** the file itself, to show an image's thumbnail before it's stored */
	file: Schema.optional(BrowserFile),
})
export type UploadItem = typeof UploadItem.Type

/** A sentence from `locale/en/upload.ts`, and a count of files: English by default, or `uploadWords(h)` in the reader's language. */
export interface UploadWords {
	readonly say: (
		key: keyof typeof uploadLabels,
		vars?: Readonly<Record<string, string | number>>,
	) => string
	/** "3 files" */
	readonly files: (n: number) => string
}

/** The English words, with numbers in `locale`. */
export const englishUploadWords = (locale?: string): UploadWords => ({
	say: (key, vars) =>
		uploadLabels[key].replaceAll(/\{(\w+)\}/gu, (whole, name: string) =>
			vars !== undefined && name in vars ? String(vars[name]) : whole,
		),
	files: (n) => formatCount(n, "file", "files", locale),
})

export type UploadStatus = "queued" | "uploading" | "paused" | "done" | "failed"

/** Where a file stands, from its Outcome and `paused`. */
export const uploadStatus = (item: UploadItem): UploadStatus => {
	if (item.outcome?._tag === "Accepted") {
		return "done"
	}
	if (item.outcome?._tag === "Refused") {
		return "failed"
	}
	if (item.paused === true) {
		return "paused"
	}
	if (item.outcome?._tag === "Pending") {
		return "uploading"
	}
	return "queued"
}

/** How far along, 0 to 1. A done file is 1 whatever `loaded` says; an empty one counts as done when it's done. */
export const uploadFraction = (item: UploadItem): number => {
	if (uploadStatus(item) === "done") {
		return 1
	}
	if (item.size <= 0) {
		return 0
	}
	return Math.min(1, Math.max(0, (item.loaded ?? 0) / item.size))
}

/** "96 KB", "1.2 MB", "2 GB", in the reader's locale. */
export const formatBytes = (bytes: number, locale?: string): string => {
	const units = ["KB", "MB", "GB", "TB"] as const
	// the units files are labelled with everywhere people see them, rather than Intl's "kB"
	if (!Number.isFinite(bytes) || bytes < 1000) {
		const n = Math.max(0, Math.round(Number.isFinite(bytes) ? bytes : 0))
		return new Intl.NumberFormat(locale, {
			style: "unit",
			unit: "byte",
			unitDisplay: "long",
		}).format(n)
	}
	let value = bytes / 1024
	let unit = 0
	while (value >= 1000 && unit < units.length - 1) {
		value /= 1024
		unit++
	}
	return `${new Intl.NumberFormat(locale, { maximumFractionDigits: value < 10 ? 1 : 0 }).format(value)} ${units[unit]}`
}

/** "12 s left", "3 min left", "about 2 h left". */
export const formatTimeLeft = (
	seconds: number,
	words: UploadWords = englishUploadWords(),
): string => {
	if (!Number.isFinite(seconds) || seconds < 0) {
		return ""
	}
	if (seconds < 60) {
		return words.say("upload.secondsLeft", { n: Math.max(1, Math.ceil(seconds)) })
	}
	if (seconds < 3600) {
		return words.say("upload.minutesLeft", { n: Math.ceil(seconds / 60) })
	}
	return words.say("upload.hoursLeft", { n: Math.round(seconds / 3600) })
}

const extensionOf = (name: string) => {
	const dot = name.lastIndexOf(".")
	return dot <= 0 ? "" : name.slice(dot).toLowerCase()
}

const mimeLabels: Readonly<Record<string, string>> = {
	"image/png": "PNG",
	"image/jpeg": "JPG",
	"image/gif": "GIF",
	"image/webp": "WebP",
	"image/svg+xml": "SVG",
	"image/heic": "HEIC",
	"application/pdf": "PDF",
	"text/csv": "CSV",
	"application/zip": "ZIP",
}

const kindWords = {
	"text/plain": "upload.text",
	"image/*": "upload.images",
	"video/*": "upload.videos",
	"audio/*": "upload.audio",
} as const

/** "PNG, JPG or SVG" from `[".png", "image/jpeg", "image/svg+xml"]`; each kind named once. */
export const typeLabelOf = (
	types: ReadonlyArray<string>,
	locale?: string,
	words: UploadWords = englishUploadWords(locale),
): string => {
	const names = types.map((t) => {
		const lower = t.toLowerCase()
		if (lower.startsWith(".")) {
			return lower === ".jpeg" ? "JPG" : lower.slice(1).toUpperCase()
		}
		const kind = kindWords[lower as keyof typeof kindWords]
		if (kind !== undefined) {
			return words.say(kind)
		}
		return mimeLabels[lower] ?? (lower.split("/")[1] ?? lower).toUpperCase()
	})
	const unique = [...new Set(names)]
	return new Intl.ListFormat(locale ?? "en", { type: "disjunction" }).format(unique)
}

/** Whether a file's name or MIME type matches one of `types` (a wildcard like "image/*" included). */
export const matchesType = (
	file: { readonly name: string; readonly type: string },
	types: ReadonlyArray<string>,
): boolean => {
	if (types.length === 0) {
		return true
	}
	const ext = extensionOf(file.name)
	const mime = file.type.toLowerCase()
	return types.some((t) => {
		const rule = t.toLowerCase().trim()
		if (rule.startsWith(".")) {
			return (
				rule === ext || (rule === ".jpg" && ext === ".jpeg") || (rule === ".jpeg" && ext === ".jpg")
			)
		}
		if (rule.endsWith("/*")) {
			return mime.startsWith(rule.slice(0, -1))
		}
		return rule === mime
	})
}

/** The `accept` attribute for a file input: the types as the browser's picker filters them. */
export const acceptAttribute = (accept: UploadAccept | undefined): string | undefined =>
	accept?.types === undefined || accept.types.length === 0 ? undefined : accept.types.join(",")

/** The hint under a drop zone: "PNG, JPG or SVG, up to 5 MB". */
export const describeAccept = (
	accept: UploadAccept | undefined,
	locale?: string,
	words: UploadWords = englishUploadWords(locale),
): string => {
	if (accept === undefined) {
		return ""
	}
	const parts: Array<string> = []
	if (accept.types !== undefined && accept.types.length > 0) {
		parts.push(accept.typeLabel ?? typeLabelOf(accept.types, locale, words))
	}
	if (accept.maxSize !== undefined) {
		parts.push(words.say("upload.upTo", { size: formatBytes(accept.maxSize, locale) }))
	}
	if (accept.maxFiles !== undefined && accept.maxFiles > 1) {
		parts.push(words.say("upload.atMost", { files: words.files(accept.maxFiles) }))
	}
	const hint = parts.join(", ")
	return hint.charAt(0).toLocaleUpperCase() + hint.slice(1)
}

const shortName = (name: string, words: UploadWords) =>
	middleTruncate(name === "" ? words.say("upload.pastedFile") : name, 48)

export interface CheckedFiles<F> {
	/** the files the rules let through, in the order given */
	readonly accepted: ReadonlyArray<F>
	/** one per file turned away for its type, size or emptiness; one for all the files past the count */
	readonly refused: ReadonlyArray<UploadRefusal>
}

/**
 * Sorts files into those the rules take and those they turn away, each refusal with its own
 * sentence: "Logo.tiff isn't an image we can show. Use PNG, JPG or SVG." `existing` is how many
 * files are already added, for `maxFiles`.
 */
export const checkFiles = <
	F extends { readonly name: string; readonly size: number; readonly type: string },
>(
	files: ReadonlyArray<F>,
	accept: UploadAccept | undefined,
	existing = 0,
	locale?: string,
	words: UploadWords = englishUploadWords(locale),
): CheckedFiles<F> => {
	const rules = accept ?? {}
	const accepted: Array<F> = []
	const refused: Array<UploadRefusal> = []
	const types = rules.types ?? []
	const label = rules.typeLabel ?? (types.length > 0 ? typeLabelOf(types, locale, words) : "")
	for (const file of files) {
		const name = shortName(file.name, words)
		if (!matchesType(file, types)) {
			const noun = rules.typeNoun ?? words.say("upload.aFileWeCanTake")
			// "isn't a PDF. Use PDF." says it twice; the noun alone is enough when it names the type
			const message =
				label === "" || noun.includes(label)
					? words.say("upload.wrongType", { name, noun })
					: words.say("upload.wrongTypeUse", { name, noun, types: label })
			refused.push({ name: file.name, reason: "type", message })
		} else if (file.size === 0 && rules.allowEmpty !== true) {
			refused.push({
				name: file.name,
				reason: "empty",
				message: words.say("upload.empty", { name }),
			})
		} else if (rules.maxSize !== undefined && file.size > rules.maxSize) {
			refused.push({
				name: file.name,
				reason: "size",
				message: words.say("upload.tooLarge", {
					name,
					size: formatBytes(file.size, locale),
					limit: formatBytes(rules.maxSize, locale),
				}),
			})
		} else {
			accepted.push(file)
		}
	}
	const room = rules.maxFiles === undefined ? Infinity : Math.max(0, rules.maxFiles - existing)
	if (accepted.length > room) {
		const left = accepted.splice(room)
		const first = left[0]!
		const limit = rules.maxFiles ?? 0
		refused.push({
			name: first.name,
			reason: "count",
			message:
				room === 0
					? limit === 1
						? words.say("upload.oneFile")
						: words.say("upload.upToFiles", { n: formatNumber(limit, locale) })
					: left.length === 1
						? words.say("upload.onlyFitOne", {
								files: words.files(limit),
								name: shortName(first.name, words),
							})
						: words.say("upload.onlyFitMany", {
								files: words.files(limit),
								n: formatNumber(left.length, locale),
							}),
		})
	}
	return { accepted, refused }
}

/** The line over a queue: "3 of 5 uploaded · 12.4 MB of 31 MB", or "5 uploaded · 31 MB" once all are done. */
export const uploadTotals = (
	items: ReadonlyArray<UploadItem>,
	locale?: string,
	words: UploadWords = englishUploadWords(locale),
) => {
	const done = items.filter((i) => uploadStatus(i) === "done").length
	const failed = items.filter((i) => uploadStatus(i) === "failed").length
	const total = items.reduce((sum, i) => sum + Math.max(0, i.size), 0)
	const loaded = items.reduce((sum, i) => sum + uploadFraction(i) * Math.max(0, i.size), 0)
	const summary =
		done === items.length
			? words.say("upload.allUploaded", {
					done: formatNumber(done, locale),
					total: formatBytes(total, locale),
				})
			: words.say("upload.someUploaded", {
					done: formatNumber(done, locale),
					count: formatNumber(items.length, locale),
					loaded: formatBytes(loaded, locale),
					total: formatBytes(total, locale),
				})
	return {
		done,
		failed,
		total,
		loaded,
		fraction: total === 0 ? (done === items.length ? 1 : 0) : loaded / total,
		summary,
	}
}
