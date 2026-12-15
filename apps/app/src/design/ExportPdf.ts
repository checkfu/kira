import { pdfDocument } from "../ui/uicontext/components/canvas/Pdf.ts"
import type { Pixels } from "./ExportSettings.ts"

// A PDF of pictures, one a page, each page the size of what it shows. The pages are JPGs, which a
// PDF holds as they are: nothing in them can be selected or searched as text. Pure.

const encode = (text: string) => new TextEncoder().encode(text)

/** A CSS pixel is three quarters of a point. */
const points = (px: number) => Math.round(px * 75) / 100

export interface PdfPage {
	readonly jpeg: Uint8Array
	readonly pixels: Pixels
	/** the page's size, in CSS pixels */
	readonly width: number
	readonly height: number
}

/** Objects a page takes: itself, its picture and what draws it. */
const EACH = 3

export const picturesPdf = (pages: ReadonlyArray<PdfPage>): Uint8Array<ArrayBuffer> => {
	// the catalog is 1 and the list of pages 2; each page's three follow
	const first = (index: number) => 3 + index * EACH
	const document = pdfDocument([
		[encode("<< /Type /Catalog /Pages 2 0 R >>")],
		[
			encode(
				`<< /Type /Pages /Kids [${pages.map((_, index) => `${first(index)} 0 R`).join(" ")}] /Count ${pages.length} >>`,
			),
		],
		...pages.flatMap(({ jpeg, pixels, width, height }, index) => {
			const [wide, high] = [points(width), points(height)]
			const draw = `q ${wide} 0 0 ${high} 0 0 cm /Im0 Do Q`
			const at = first(index)
			return [
				[
					encode(
						`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wide} ${high}] /Resources << /XObject << /Im0 ${at + 1} 0 R >> >> /Contents ${at + 2} 0 R >>`,
					),
				],
				[
					encode(
						`<< /Type /XObject /Subtype /Image /Width ${pixels.width} /Height ${pixels.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
					),
					jpeg,
					encode("\nendstream"),
				],
				[encode(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`)],
			]
		}),
	])
	return new Uint8Array(document)
}
