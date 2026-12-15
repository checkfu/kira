import { bea } from "./scene.ts"
import type { Scene } from "./scene.ts"

export const DOCS = 190
export const TEXT =
	"First line\n\n# Head one\n\n## Head two\n\n### Head three\n\n- bull one\n- bull two\n  - bull deep\n- bull three\n\n1. num one\n2. num two\n\n- [ ] todo one\n- [x] todo two\n\n> quoted\n\n```js\nlet a = 1\nlet b = 2\n```\n\nLast line\n"

export const writing: Scene = {
	path: "/doc/wr_wide_0",
	seed: (board) => {
		for (const size of ["wide", "narrow"]) {
			for (let n = 0; n < DOCS; n++) {
				board.docs.create({ id: `wr_${size}_${n}`, title: `Page ${n}`, text: TEXT }, bea(1), `wr-${size}-${n}`)
			}
		}
	},
}
