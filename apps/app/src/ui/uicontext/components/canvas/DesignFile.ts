import { unzipSync } from "fflate"

// A design file saved from another app, as it is on disk: a zip of one archive, the same as that app
// puts on the clipboard (DesignPaste.ts), beside a folder of the pictures it uses, each named by its
// bytes' digest. An archive on its own is taken too. Its first eight letters say what it is.

export interface DesignFile {
	readonly archive: Uint8Array
	/** each picture's bytes, by the name the archive has for it */
	readonly pictures: ReadonlyMap<string, Uint8Array>
}

/** The most a file may come to unpacked: more would not fit in a browser tab with what is made of it. */
const UNPACKED_MOST = 500_000_000

const ARCHIVE = /^canvas\.\w+$/u
const PICTURE = /^images\/([0-9a-f]{40})$/u

const NOT_ONE = "That isn't a design file kira can open."

const isArchive = (bytes: Uint8Array): boolean =>
	/^[a-z]{3}-kiwi$/u.test(String.fromCodePoint(...bytes.subarray(0, 8)))

const unzipped = (bytes: Uint8Array) => {
	let size = 0
	try {
		return unzipSync(bytes, {
			filter: ({ name, originalSize }) => {
				const wanted = ARCHIVE.test(name) || PICTURE.test(name)
				size += wanted ? originalSize : 0
				if (size > UNPACKED_MOST) {
					throw new Error("too large")
				}
				return wanted
			},
		})
	} catch (error) {
		throw new Error(
			size > UNPACKED_MOST
				? "That file is too large to open here. Save a part of it as its own file."
				: "That file is damaged or cut short. Save it again and try once more.",
			{ cause: error },
		)
	}
}

/** What a saved design file holds. Throws an Error whose message says what was wrong, for its person. */
export const readDesignFile = (bytes: Uint8Array): DesignFile => {
	if (isArchive(bytes)) {
		return { archive: bytes, pictures: new Map() }
	}
	if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
		throw new Error(NOT_ONE)
	}
	const files = Object.entries(unzipped(bytes))
	const archive = files.find(([name]) => ARCHIVE.test(name))?.[1]
	if (archive === undefined || !isArchive(archive)) {
		throw new Error(NOT_ONE)
	}
	return {
		archive,
		pictures: new Map(
			files.flatMap(([name, held]) => {
				const picture = PICTURE.exec(name)?.[1]
				return picture === undefined ? [] : [[picture, held] as const]
			}),
		),
	}
}
