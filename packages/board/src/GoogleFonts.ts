import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

/**
 * The fonts Google gives away, as a design's font menu offers them. Kira's server reads the list
 * and the files, so Google is told that Kira asked, and never who is designing or on what. The
 * files are then the design's own, as any font brought to it.
 *
 *   GET /api/fonts/google               the families, the most used first
 *   GET /api/fonts/google/:family       a family's files: its variable ones, or each weight
 *   GET /api/fonts/google-file/:path    one file's bytes
 */

export const GOOGLE_FONTS_PATH = "/api/fonts/google"
export const GOOGLE_FILE_PATH = "/api/fonts/google-file"

/** Where Google lists them, where it lists one's files, and the one site the files are on. */
export const GOOGLE_LIST = "https://fonts.google.com/metadata/fonts"
export const googleFamilyAt = (family: string): string =>
	`https://fonts.google.com/download/list?family=${encodeURIComponent(family)}`
const FILES_SITE = "https://fonts.gstatic.com/"

/** A file's place on that site: a font under /s/, and nothing that leads out of it. */
const FILE = /^s\/[a-z0-9]+\/v\d+\/[A-Za-z0-9_-]+\.(?:ttf|otf)$/u
export const googleFileAt = (path: string): string | undefined =>
	FILE.test(path) ? `${FILES_SITE}${path}` : undefined

/** The most files of one family brought in: eighteen is nine weights, upright and italic. */
const FILES_MOST = 20

export const GoogleFamilies = Schema.Array(Schema.String)
export const GoogleFiles = Schema.Array(
	Schema.Struct({
		name: Schema.String,
		/** where a page reads it from: Kira's own address */
		uri: Schema.String,
	}),
)
export type GoogleFiles = typeof GoogleFiles.Type

const Listed = Schema.fromJsonString(
	Schema.Struct({
		familyMetadataList: Schema.Array(
			Schema.Struct({
				family: Schema.String,
				popularity: Schema.Finite,
				// a company's own, or one that isn't free to pass on, is not offered
				isOpenSource: Schema.Boolean,
				isBrandFont: Schema.Boolean,
			}),
		),
	}),
)
const Manifest = Schema.fromJsonString(
	Schema.Struct({
		manifest: Schema.Struct({
			fileRefs: Schema.Array(Schema.Struct({ filename: Schema.String, url: Schema.String })),
		}),
	}),
)

/** What Google writes ahead of its JSON, so that no page runs it. */
const jsonOf = (text: string): string => text.slice(Math.max(0, text.indexOf("{")))

/** The families in Google's list that anyone may use and pass on, the most used first. */
export const familiesIn = (text: string): ReadonlyArray<string> | undefined =>
	Option.getOrUndefined(Schema.decodeUnknownOption(Listed)(jsonOf(text)))
		?.familyMetadataList.filter((each) => each.isOpenSource && !each.isBrandFont)
		.toSorted((one, other) => one.popularity - other.popularity)
		.map((each) => each.family)

/**
 * A family's files: the variable ones where it has them, since one holds every weight; its
 * weights, each in a file, where it has none.
 */
export const filesIn = (text: string): GoogleFiles | undefined => {
	const refs = Option.getOrUndefined(Schema.decodeUnknownOption(Manifest)(jsonOf(text)))?.manifest
		.fileRefs
	const files = refs?.flatMap(({ filename, url }) => {
		const path = url.startsWith(FILES_SITE) ? url.slice(FILES_SITE.length) : ""
		return googleFileAt(path) === undefined
			? []
			: [
					{
						apart: filename.startsWith("static/"),
						name: filename.split("/").at(-1) ?? filename,
						uri: `${GOOGLE_FILE_PATH}/${path}`,
					},
				]
	})
	const whole = files?.filter((file) => !file.apart) ?? []
	return (whole.length > 0 ? whole : files)
		?.slice(0, FILES_MOST)
		.map(({ name, uri }) => ({ name, uri }))
}
