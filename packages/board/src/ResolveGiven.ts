import { CANVAS_WORDS, PROPERTIES } from "./Canvas.ts"
import { RUN_PROPS } from "./Runs.ts"
import { TOKEN_KINDS } from "./TokenKinds.ts"
import type { ResolveGiven } from "./ResolveHtml.ts"

/** What it is told, for a page as one frame or for what is in it. */
export const resolveGiven = (
	name: string,
	whole: boolean,
	at: ResolveGiven["at"] = null,
): ResolveGiven => ({
	props: [...PROPERTIES],
	inWords: [...RUN_PROPS],
	displays: [...(CANVAS_WORDS.get("display") ?? [])],
	prefixes: TOKEN_KINDS.map((each) => each.prefix),
	whole,
	at,
	name,
})
