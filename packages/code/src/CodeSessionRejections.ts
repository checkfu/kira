import * as Domain from "@alchemy.run/domain"

/** Sessions are private: only the person who started one changes it. */
export class CodeSessionNotYours extends Domain.Rejection(
	"CodeSessionNotYours",
	{},
	{ httpApiStatus: 403, description: "Only the person who started this session can change it." },
) {}
