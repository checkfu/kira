import * as Domain from "@alchemy.run/domain"

export class TaskNotFiled extends Domain.Rejection("TaskNotFiled", {}, { httpApiStatus: 404 }) {}

export class TaskAlreadyFiled extends Domain.Rejection(
	"TaskAlreadyFiled",
	{},
	{ httpApiStatus: 409 },
) {}
