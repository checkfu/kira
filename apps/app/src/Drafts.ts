import { Option } from "effect"
import type { AsyncResult } from "effect/reactivity"
import { stillOpen } from "./StillOpen.ts"

/**
 * A composer's `draftKey` prop: where it keeps a half-written message: the signed-in person and the
 * place it is written to, so a draft comes back only there and only to them. Until the person is
 * known there is no key, and the composer keeps nothing; it reads the draft once the key comes.
 *
 * Places: `channel:<id>`, `issue:<id>` and the other thread homes, a thread's reply under its root
 * message, `update:<project>`, `bot-chat:<id>`, `new-chat:<bot>`, `code:<session>`,
 * `new-code:<project>`.
 */
export const keptAs = (
	me: AsyncResult.AsyncResult<{ readonly email: string }, unknown>,
	place: string,
): { readonly draftKey?: string } =>
	Option.match(stillOpen(me), {
		onNone: () => ({}),
		onSome: ({ email }) => ({ draftKey: `${email}:${place}` }),
	})
