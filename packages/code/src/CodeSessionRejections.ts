import * as Domain from "@alchemy.run/domain"

export class CodeSessionNotStarted extends Domain.Rejection(
	"CodeSessionNotStarted",
	{},
	{ httpApiStatus: 404 },
) {}

export class CodeSessionAlreadyStarted extends Domain.Rejection(
	"CodeSessionAlreadyStarted",
	{},
	{ httpApiStatus: 409 },
) {}

/** Sessions are private: only the person who started one changes it. */
export class CodeSessionNotYours extends Domain.Rejection(
	"CodeSessionNotYours",
	{},
	{ httpApiStatus: 403 },
) {}
