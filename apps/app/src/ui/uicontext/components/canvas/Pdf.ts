// PDF files written by hand: a document is numbered objects, a cross-reference table of where each
// starts, and a trailer naming the first. `pdfDocument` writes any list of objects; `jpegPdf` is one
// page holding a JPEG (a JPEG is already a PDF image stream, DCTDecode). The page is the layer's size
// in points (a CSS pixel is 0.75pt). Pure.

const encode = (text: string) => new TextEncoder().encode(text)
const points = (px: number) => Math.round(px * 75) / 100

/** A PDF of `objects`, numbered from 1 in order; the first is the catalog. Each object is its parts, joined. */
export const pdfDocument = (objects: ReadonlyArray<ReadonlyArray<Uint8Array>>): Uint8Array => {
	const head = encode("%PDF-1.4\n%\u00E2\u00E3\u00CF\u00D3\n")
	const parts: Array<Uint8Array> = [head]
	let at = head.length
	const offsets: Array<number> = []
	objects.forEach((body, i) => {
		offsets.push(at)
		for (const part of [encode(`${i + 1} 0 obj\n`), ...body, encode("\nendobj\n")]) {
			parts.push(part)
			at += part.length
		}
	})
	const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`
	parts.push(
		encode(
			`${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`,
		),
	)
	const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
	let o = 0
	for (const p of parts) {
		out.set(p, o)
		o += p.length
	}
	return out
}

/** A PDF of one `w` × `h` page (CSS pixels) showing `jpeg`, which is `pixelsW` × `pixelsH`. */
export const jpegPdf = (
	jpeg: Uint8Array,
	pixelsW: number,
	pixelsH: number,
	w: number,
	h: number,
): Uint8Array => {
	const pw = points(w),
		ph = points(h)
	const draw = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`
	return pdfDocument([
		[encode("<< /Type /Catalog /Pages 2 0 R >>")],
		[encode("<< /Type /Pages /Kids [3 0 R] /Count 1 >>")],
		[
			encode(
				`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
			),
		],
		[
			encode(
				`<< /Type /XObject /Subtype /Image /Width ${pixelsW} /Height ${pixelsH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
			),
			jpeg,
			encode("\nendstream"),
		],
		[encode(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`)],
	])
}
