import * as Domain from "@alchemy.run/domain"

export class IssueProjectNotCreated extends Domain.Rejection(
	"IssueProjectNotCreated",
	{},
	{ httpApiStatus: 404 },
) {}

export class IssueProjectAlreadyCreated extends Domain.Rejection(
	"IssueProjectAlreadyCreated",
	{},
	{ httpApiStatus: 409 },
) {}

/** A project can't be meant to finish before it starts. */
export class IssueTargetBeforeStart extends Domain.Rejection(
	"IssueTargetBeforeStart",
	{},
	{ httpApiStatus: 422 },
) {}

/** An issue can't join an archived project. Restore the project first. */
export class IssueProjectIsArchived extends Domain.Rejection(
	"IssueProjectIsArchived",
	{},
	{ httpApiStatus: 409 },
) {}
