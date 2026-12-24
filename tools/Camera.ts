import { fileURLToPath } from "node:url"
import { Effect, FileSystem, Schema, Schedule } from "effect"
import { ChildProcess } from "effect/process"
import { chromium } from "playwright-core"
import type { Browser, Page } from "playwright-core"
import { LookFailed } from "./Stage.ts"

// A page as a browser draws it, in pictures, with what it said on its console.

export const SIZES = {
	wide: { width: 1280, height: 800 },
	phone: { width: 390, height: 844 },
} as const
export type Size = keyof typeof SIZES

/** One line of a page's console, or an error it threw. */
export const Said = Schema.Struct({ size: Schema.String, kind: Schema.String, text: Schema.String })
export type Said = typeof Said.Type

/** Whether a line of the console says the page did what its policy (PAGE_HEADERS) does not allow. */
export const isRefused = (text: string): boolean => text.includes("Content Security Policy")

/**
 * A fault: thrown by the page, one the app's runtime met and wrote down as it went on, or something
 * its policy does not allow.
 */
export const isFault = (said: Said): boolean =>
	said.kind === "pageerror" ||
	isRefused(said.text) ||
	/ failed in (?:command|view|update|init|mount)\b/u.test(said.text)

const tried = <A>(doing: string, work: () => Promise<A>) =>
	Effect.tryPromise({
		try: work,
		catch: (error) => new LookFailed({ message: `${doing}: ${String(error)}` }),
	})

/** The browser this version drives, fetched the first time and left alone after. */
export const browser = Effect.gen(function* () {
	const cli = fileURLToPath(new URL("../node_modules/playwright-core/cli.js", import.meta.url))
	const install = yield* ChildProcess.make("node", [cli, "install", "--only-shell", "chromium"], {
		stdout: "inherit",
		stderr: "inherit",
	})
	if ((yield* install.exitCode) !== 0) {
		return yield* new LookFailed({ message: "The browser could not be fetched." })
	}
	return yield* Effect.acquireRelease(
		tried("The browser did not start", () => chromium.launch()),
		(opened) => Effect.ignore(tried("The browser did not close", () => opened.close())),
	)
}).pipe(Effect.withSpan("look.browser"))

/** What to take a picture of: the page, or one part of it, by its selector. */
const shot = (page: Page, part: string | undefined) => {
	const options = { animations: "disabled", caret: "hide" } as const
	return tried("The picture was not taken", () =>
		part === undefined ? page.screenshot(options) : page.locator(part).screenshot(options),
	).pipe(
		// the part was drawn anew while its picture was taken: the page is not at rest yet, so take it again
		Effect.retry({
			while: (error) => error.message.includes("not attached to the DOM"),
			times: 5,
			schedule: Schedule.spaced("500 millis"),
		}),
	)
}

/** The page's picture once two in a row are the same: drawn, its fonts in, and at rest. */
const atRest = (page: Page, part: string | undefined) =>
	Effect.gen(function* () {
		let before = yield* shot(page, part)
		for (let n = 0; n < 40; n++) {
			yield* Effect.sleep("500 millis")
			const now = yield* shot(page, part)
			if (now.equals(before)) {
				return now
			}
			before = now
		}
		return yield* new LookFailed({ message: "The page kept changing for 20 seconds." })
	})

/** One page at one size: its picture, and what it said. `act` is done to it before. */
export const looked = (
	open: Browser,
	address: string,
	size: Size,
	{
		act = () => Promise.resolve(),
		ready,
		diagnostics,
		timeout = 120_000,
		part,
	}: {
		readonly ready?: string | undefined
		readonly diagnostics?: string
		readonly timeout?: number
		readonly act?: ((page: Page) => Promise<void>) | undefined
		/** the one part to take a picture of, by its selector: the whole page when left out */
		readonly part?: string | undefined
	} = {},
) =>
	Effect.gen(function* () {
		const said: Array<Said> = []
		const context = yield* Effect.acquireRelease(
			tried("The page did not open", () =>
				open.newContext({
					viewport: SIZES[size],
					hasTouch: size === "phone",
					isMobile: size === "phone",
					// LOOK_SCHEME=dark looks at the dark theme; the pictures kept as goldens are light
					colorScheme: process.env["LOOK_SCHEME"] === "dark" ? "dark" : "light",
					reducedMotion: "reduce",
					locale: "en-US",
					timezoneId: "UTC",
				}),
			),
			(opened) => Effect.ignore(tried("The page did not close", () => opened.close())),
		)
		const page = yield* tried("The page did not open", () => context.newPage())
		page.on("console", (line) => said.push({ size, kind: line.type(), text: line.text() }))
		page.on("pageerror", (error) =>
			said.push({ size, kind: "pageerror", text: error.stack ?? error.message }),
		)
		yield* tried(
			`${diagnostics ?? address} (${size}) did not load ${ready ?? address}`,
			async () => {
				await page.goto(address, { timeout: 120_000 })
				// index.html's placeholder goes as the app starts
				await page.waitForFunction(
					() =>
						document.querySelector("#app > *") !== null && !document.querySelector("#app > .boot"),
					undefined,
					{ timeout: 120_000 },
				)
				if (ready !== undefined) {
					await page
						.locator(ready)
						.filter({ visible: true })
						.first()
						.waitFor({ state: "visible", timeout })
				}
				await page.evaluate(() => document.fonts.ready.then(() => undefined))
			},
		).pipe(
			Effect.tapError((error) =>
				Effect.gen(function* () {
					if (diagnostics === undefined) {
						return
					}
					const report = { address, size, viewport: SIZES[size], ready, error: error.message, said }
					yield* written(diagnostics, `${size}-failed.json`, JSON.stringify(report, null, "\t"))
					yield* written(diagnostics, `${size}-failed.png`, yield* shot(page, undefined))
				}),
			),
		)
		// the whole page first: while it loads, the part wanted may yet be drawn anew
		yield* atRest(page, undefined)
		yield* tried("The script did not finish", () => act(page))
		const picture = yield* atRest(page, part)
		return { picture, said }
	}).pipe(Effect.scoped)

/** Writes a file, its folder made first. */
export const written = (folder: string, name: string, held: Uint8Array | string) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		yield* files.makeDirectory(folder, { recursive: true })
		const path = `${folder}/${name}`
		yield* typeof held === "string"
			? files.writeFileString(path, held)
			: files.writeFile(path, held)
		return path
	})
