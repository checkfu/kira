import type { LayAsked } from "./WebPageScript.ts"

/** The page the browser is given: it runs one script, named by `nonce`, and fetches nothing. */
export const layPage = (asked: LayAsked, run: string, nonce: string): string =>
	`<!DOCTYPE html><html><head><meta charset="utf-8">` +
	`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">` +
	`</head><body style="margin:0"><script type="application/json" id="asked" nonce="${nonce}">${
		// "<" is written so that nothing of the site's can end the element
		JSON.stringify(asked).replaceAll("<", String.raw`\u003c`)
	}</script><script type="module" nonce="${nonce}">${run}</script></body></html>`
