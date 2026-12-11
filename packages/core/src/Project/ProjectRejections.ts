import * as Domain from "@alchemy.run/domain"

/** A project can't be meant to finish before it starts. */
export class TargetBeforeStart extends Domain.Rejection(
	"TargetBeforeStart",
	{},
	{ httpApiStatus: 422, description: "The target date is before the start date." },
) {}
