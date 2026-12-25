import { person } from "@kira/board/Values"
import type { Board } from "@kira/board/Board"
import { Case } from "effect/ui/testing"
import { DocBody } from "../src/doc/Body.ts"
import { drawn } from "../src/doc/Items.ts"
import type { Held } from "../src/doc/Items.ts"
import { DIRTY as UNSENT } from "../src/doc/Sync.ts"
import type { Block, Inline } from "../src/ui/uicontext/components/Blocks.ts"
import { closedComponent } from "../src/ui/uicontext/components/app/closed.ts"
import { BEA } from "./world.ts"

// The doc page as a test opens it mid-typing, for every doc test that starts there: one place
// that says what DocBody takes, so a prop or a model field it gains is added here once.

/** This site's address, as the doc page is told it. */
export const SITE = "https://kira.test"

/** The doc page by itself: what shows the notices it posts is the shell's, and none is posted here. */
const DocBodyAlone = closedComponent(DocBody)

/** What a page that has read doc "d" holds of it. */
export const heldOf = (board: Board): Held => {
	const read = board.docs.editBody("d", 0, [], person(BEA, 5), "held")
	return { seq: read.seq, items: read.items }
}

/** A block with its words replaced. */
export const retyped = (block: Block, words: string | ReadonlyArray<Inline>): Block => ({
	...block,
	content: typeof words === "string" ? [{ text: words }] : words,
})

/** What else the reader did besides retyping one block. */
export interface Typed {
	/** blocks added after the doc's own */
	readonly added?: ReadonlyArray<Block>
	/** what else the reader did to the blocks: one taken out, one made another kind */
	readonly shaped?: (blocks: ReadonlyArray<Block>) => ReadonlyArray<Block>
	/** typed before the page's first read of the doc's items came back: it holds none yet */
	readonly unread?: true
	/** the doc's edit count as its page was last told; none said, the one `held` was read at */
	readonly edits?: number
}

/** Doc "d"'s page with block `index` retyped to `words` and not yet sent: what typing leaves. */
export const typing = (
	board: Board,
	held: Held,
	index: number,
	words: string | ReadonlyArray<Inline>,
	typed: Typed = {},
) => {
	const doc = board.docs.get("d")
	const page = drawn(held.items)
	const shaped = typed.shaped ?? ((blocks: ReadonlyArray<Block>) => blocks)
	return Case.make(DocBodyAlone, {
		typed: {
			props: {
				id: "d",
				title: "Plan",
				text: doc?.text ?? "",
				body: doc?.body ?? "",
				edits: typed.edits ?? held.seq,
				archived: false,
				restorable: false,
				by: "Bea",
				project: null,
				projectHref: null,
				projectId: null,
				top: true,
				under: null,
				on: null,
				row: null,
				home: null,
				site: SITE,
			},
			model: {
				blocks: shaped([
					...page.blocks.map((block, at) => (at === index ? retyped(block, words) : block)),
					...(typed.added ?? []),
				]),
				placed: 0,
				placing: false,
				find: { open: false, query: "", at: 0 },
				mentionQuery: "",
				pasted: null,
				uploads: [],
				leave: "alone" as const,
				held: typed.unread === true ? null : held,
				opened: null,
				chart: null,
				owners: page.owners,
				agreed: Object.fromEntries(held.items.map((item) => [item.id, item.content])),
				folded: null,
				asked: 0,
				met: false,
				sync: UNSENT,
				said: { _tag: "Quiet" as const },
				tick: 1,
				wait: 1500,
				stopped: false,
				leaving: null,
				error: null,
				title: null,
				titleSent: null,
				spot: null,
				comment: null,
				clash: {},
				letGo: null,
				commentAsks: 0,
				details: false,
				history: false,
				opening: null,
				unnamed: null,
				stored: [],
				card: null,
				here: [],
				carets: [],
				archiving: { _tag: "AsRead" as const },
				typing: [],
			},
		},
	}).typed
}
