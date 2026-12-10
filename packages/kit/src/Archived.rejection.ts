import * as Domain from "@alchemy.run/domain"

/** An archived record takes no command but Restore (ArchivedIsFrozen). */
export class Archived extends Domain.Rejection("Archived", {}, { httpApiStatus: 409 }) {}
