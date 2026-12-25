/**
 * Whether a person may use a bot: it is theirs, or its person shares it with them. The one place
 * this is decided, as a condition in a query that joins `hosted_bots` as `h` and `bots` as `b`;
 * `person` is how the query names them. That they are a member, and that the bot is live, is for
 * the query to ask beside it.
 */
export const reachedBy = (person: string): string => `(b.owner = ${person} OR h.shared = 1)`
