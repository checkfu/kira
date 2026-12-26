import { Schema } from "effect"

export const HeldFiles = Schema.Array(
	Schema.Struct({ id: Schema.String, file: Schema.instanceOf(globalThis.File) }),
)

export const missingPicture = "A picture is no longer available. Remove it and attach it again."

export const filesFor = (held: typeof HeldFiles.Type, ids: ReadonlyArray<string>) => {
	const files: Array<File> = []
	for (const id of ids) {
		const entry = held.find((each) => each.id === id)
		if (entry === undefined) {
			return null
		}
		files.push(entry.file)
	}
	return files
}

/** What the files are called, as their person picked them. */
export const namesOf = (held: typeof HeldFiles.Type): ReadonlyArray<string> =>
	held.map(({ file }) => file.name)

export const withoutSent = (held: typeof HeldFiles.Type, sent: ReadonlyArray<string>) =>
	held.filter((each) => !sent.includes(each.id))
