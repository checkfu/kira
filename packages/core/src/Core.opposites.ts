import { cannotBeUndone } from "@kira/kit/Opposite"
import type { Opposites } from "@kira/kit/Opposite"
import type { NumberTaken } from "./Counter/Counter.aggregate.ts"
import type { PersonJoined } from "./Person/JoinWorkspace.command.ts"

export const CoreOpposites = {
	NumberTaken: cannotBeUndone("A number taken stays taken: it is never reused, even after archive"),
	PersonJoined: cannotBeUndone("Remove the person instead, once RemovePerson is built"),
} satisfies Opposites<NumberTaken | PersonJoined>
