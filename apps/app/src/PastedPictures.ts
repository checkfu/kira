import { pictureMarkdown, withPictures } from "./DescriptionBlocks.ts"

// A picture pasted into a description is named in the text at the caret as soon as it is pasted,
// as a line that says it is uploading, and the line becomes the picture once it is stored. One
// rule for every description field: the issue's and project's own, and the new issue dialog's.

/** What a name is said as inside the marks of a picture's line. */
const said = (name: string) => name.replaceAll(/[[\]\\()]/gu, "")

/** The line that stands in for a picture on its way: named by the paste (`request`) and its place in it. */
const token = (request: string) => request.replaceAll(/[^\w-]/gu, "")

export const uploadingLine = (request: string, index: number, name: string) =>
	`![Uploading ${said(name)}…](uploading:${token(request)}.${index})`

const lineOf = (request: string, index: number) =>
	new RegExp(String.raw`!\[[^\]]*\]\(uploading:${token(request)}\.${index}\)`, "u")

/** One picture of a paste: its place among the files pasted, and its name. */
export interface Pasted {
	readonly index: number
	readonly name: string
}

/** The text with the uploading lines of a paste put in at the caret, on lines of their own. */
export const withUploading = (
	text: string,
	caret: number,
	request: string,
	pictures: ReadonlyArray<Pasted>,
) =>
	withPictures(
		text,
		caret,
		pictures.map(({ index, name }) => uploadingLine(request, index, name)),
	)

/**
 * The text once one picture of a paste is stored (its markdown stands where its line was) or
 * given up (its line goes, and the blank line it left with it).
 */
export const uploaded = (
	text: string,
	request: string,
	index: number,
	file: { readonly id: string; readonly name: string } | null,
): string => {
	const line = lineOf(request, index)
	if (file !== null) {
		return text.replace(line, () => pictureMarkdown(file))
	}
	// its blank lines go with it, leaving one between what was either side
	return text.replace(
		new RegExp(String.raw`(\n\n)?${line.source}(?:(\n\n)|\n$)?`, "u"),
		(_, before: string | undefined, after: string | undefined) =>
			before !== undefined && after !== undefined ? "\n\n" : "",
	)
}

/** The text with a picture's line said as unsent: a plain line to read, or to delete. */
export const notSent = (text: string, request: string, index: number, name: string): string =>
	text.replace(lineOf(request, index), () => `Couldn't send ${said(name)}.`)

/** The text with every line of a paste's pictures gone: none of them went up. */
export const withoutUploading = (text: string, request: string): string => {
	const line = String.raw`!\[[^\]]*\]\(uploading:${token(request)}\.\d+\)`
	return text.replaceAll(
		new RegExp(String.raw`(\n\n)?${line}(?:\n\n${line})*(?:(\n\n)|\n$)?`, "gu"),
		(_, before: string | undefined, after: string | undefined) =>
			before !== undefined && after !== undefined ? "\n\n" : "",
	)
}

/**
 * The text with every picture still on its way said as unsent: what Back or a reload brings back,
 * where no upload goes on.
 */
export const uploadsAtRest = (text: string): string =>
	text.replaceAll(/!\[Uploading ([^\]]*)…\]\(uploading:[\w-]+\.\d+\)/gu, "Couldn't send $1.")

/** Whether the text still has a picture on its way. */
export const stillUploading = (text: string): boolean => /\]\(uploading:[\w-]+\.\d+\)/u.test(text)
