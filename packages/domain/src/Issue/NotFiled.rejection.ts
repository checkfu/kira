import * as Domain from "@alchemy.run/domain"

export class NotFiled extends Domain.Rejection("NotFiled", {}, { httpApiStatus: 404 }) {}
