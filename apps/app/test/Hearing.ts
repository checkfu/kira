import { heardAlso, NOTHING_HEARD } from "../src/CodeRun.ts"
import type { CodeFeedNews } from "../src/CodeRun.ts"

/** A feed as a scene's page hears it: each call says one thing more, and gives all said so far. */
export const hearing = () => {
	let heard = NOTHING_HEARD
	return (...news: ReadonlyArray<CodeFeedNews>) => (heard = heardAlso(heard, news))
}
