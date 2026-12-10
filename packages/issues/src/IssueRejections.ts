import * as Domain from "@alchemy.run/domain"

export class IssueNotFiled extends Domain.Rejection("IssueNotFiled", {}, { httpApiStatus: 404 }) {}

export class IssueAlreadyFiled extends Domain.Rejection(
	"IssueAlreadyFiled",
	{},
	{ httpApiStatus: 409 },
) {}
