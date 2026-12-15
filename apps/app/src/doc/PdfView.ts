import { pdfViewOf } from "@kira/board/Files"
import { Effect, Schema } from "effect"
import { AppCommand } from "../AppCommand.ts"

// A PDF kept with a doc, read where it is. Its own address (pdfViewOf) serves it to the browser's
// viewer; pressing its card still downloads it.

/**
 * Whether this browser shows a PDF inside a page. One without a viewer would leave an empty frame,
 * and one with no pointer to scroll it with (a phone, a tablet) draws its first page and no more.
 */
export const showsPdfs = (): boolean =>
	typeof navigator !== "undefined" &&
	navigator.pdfViewerEnabled === true &&
	typeof matchMedia === "function" &&
	matchMedia("(hover: hover) and (pointer: fine)").matches

/** Opens the PDF in a tab of its own, whole: what a browser without a viewer does there is its own. */
export const OpenPdf = AppCommand.make(
	"doc/OpenPdf",
	{ args: { file: Schema.String } },
	({ file }) =>
		Effect.sync(() => {
			window.open(pdfViewOf(file), "_blank", "noopener")
		}),
)
