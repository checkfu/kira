import { mentionMatches, mentionQuery } from "./ui/uicontext/components/Mention.ts"
import type { Person } from "./Issue.ts"

/**
 * The active members an "@name" typed before the caret matches, as the kit's mention helpers read
 * them: what the description of an issue, in its page and in the New issue dialog, offers. None
 * when no "@name" is being typed there.
 */
export const peopleFor = (found: ReadonlyArray<Person>, draft: string, caret: number | null) => {
	const query = mentionQuery(draft, caret)
	return query === null
		? []
		: mentionMatches(
				found.flatMap((person) =>
					person.state === "active"
						? [{ id: person.email, name: person.name, kind: "person" as const }]
						: [],
				),
				query,
			)
}
