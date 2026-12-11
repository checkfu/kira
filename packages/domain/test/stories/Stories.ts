import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import * as Layer from "effect/Layer"
import { it } from "@effect/vitest"
import { Kira, KiraInMemory } from "../../src/Kira.model.ts"

// The end-to-end stories, one file each, named by number. A story runs the real commands and
// reactions on the in-memory host. Story tries every order of concurrent work that can matter,
// so reactions arriving late or out of order are covered; a delivery seen twice is answered by
// its receipt, which the reaction tests check.
export const story = Story.make(Kira, {
	layer: KiraInMemory.pipe(Layer.provideMerge(Domain.VaultTest)),
})

/** How many stories there are. */
export const TOTAL = 62

/** The title every story's test carries, which the count reads. */
export const titled = (number: number, title: string): string => `story ${number}: ${title}`

/** A story whose parts have not landed: skipped, naming the step or phase that makes it pass. */
export const later = (number: number, title: string, passesIn: string): void => {
	it.skip(`${titled(number, title)} (passes in ${passesIn})`, () => {})
}
