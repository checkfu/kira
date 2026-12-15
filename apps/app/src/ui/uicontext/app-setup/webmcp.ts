/// <reference types="vite/client" />

// In development, give browsers without WebMCP the W3C polyfill, so agents and browser tests can
// reach the page's tools. Production builds leave it out and rely on the browser's own WebMCP; the
// app works the same without it. Import this first in the entry, before the app starts.
if (import.meta.env.DEV) {
	await import("@w3c/webmcp-polyfill/auto")
}

export {}
