import * as Domain from "@alchemy.run/domain"

export class ProjectNotCreated extends Domain.Rejection(
	"ProjectNotCreated",
	{},
	{ httpApiStatus: 404 },
) {}

export class ProjectAlreadyCreated extends Domain.Rejection(
	"ProjectAlreadyCreated",
	{},
	{ httpApiStatus: 409 },
) {}

/** A project can't be meant to finish before it starts. */
export class TaskTargetBeforeStart extends Domain.Rejection(
	"TaskTargetBeforeStart",
	{},
	{ httpApiStatus: 422 },
) {}

/** A task can't join an archived project. Restore the project first. */
export class ProjectIsArchived extends Domain.Rejection(
	"ProjectIsArchived",
	{},
	{ httpApiStatus: 409 },
) {}
