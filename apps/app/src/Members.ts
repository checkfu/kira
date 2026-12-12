import type { Person } from "./Issue.ts"

/** Whether a picker may offer them: only a member can be assigned, made lead or mentioned. */
export const isMember = (person: Person) => person.state === undefined || person.state === "active"
