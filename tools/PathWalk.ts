import { setTimeout } from "node:timers/promises"
import type { Locator, Page } from "playwright-core"
import type { Who } from "../apps/app/scenes/people.ts"
import type { Size } from "./Camera.ts"

// What a path of tools/paths.ts is, and the few words every one of them is written in.

export interface Walk {
	readonly page: Page
	readonly app: string
	readonly door: string
	/** opens an address of the app, and waits until `ready` is seen and the page is at rest */
	readonly open: (path: string, ready: Locator) => Promise<void>
	/**
	 * opens an address as another of the stage's people, in a page of its own that is theirs alone,
	 * and waits as `open` does
	 */
	readonly openAs: (who: Who, path: string, ready: (page: Page) => Locator) => Promise<Page>
	/** counts what the accessibility checker finds on the page as it is, under this name */
	readonly checked: (name: string) => Promise<void>
}

export interface Path {
	readonly name: string
	/** a wide window with a mouse unless it says a phone, by touch */
	readonly size?: Size
	readonly walk: (walk: Walk) => Promise<void>
}

export const seen = (what: Locator) => what.first().waitFor({ state: "visible", timeout: 15_000 })
export const gone = (what: Locator) => what.first().waitFor({ state: "hidden", timeout: 15_000 })

export const must = (holds: boolean, otherwise: string) => {
	if (!holds) {
		throw new Error(otherwise)
	}
}

/**
 * Waits until the page is at rest: nothing fades or slides, and what it holds has been the same for
 * half a second. SEEN: checked half way through a sheet's fade, its words had too little contrast.
 */
export const settled = async (page: Page) => {
	let before: string | null = null
	for (let tries = 0; tries < 30; tries += 1) {
		const now = await page.evaluate(() =>
			document.getAnimations().some(
				(each) =>
					// one that follows a scroll, not the clock, is always running
					each.timeline === document.timeline &&
					each.playState === "running" &&
					each.effect?.getComputedTiming().iterations !== Infinity,
			)
				? null
				: document.body.innerHTML,
		)
		if (now !== null && now === before) {
			return
		}
		before = now
		await setTimeout(500)
	}
	throw new Error("The page never came to rest in fifteen seconds")
}
