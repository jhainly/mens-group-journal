import { util } from "@aws-appsync/utils";

// Earlier assessments used random sort keys. Check the whole member partition
// before creating anything, including when an older draft already exists.
export function request(ctx) {
  const owner = ctx.identity?.sub;
  if (!owner) util.unauthorized();
  return {
    operation: "Query",
    query: {
      expression: "userId = :owner",
      expressionValues: util.dynamodb.toMapValues({ ":owner": owner })
    },
    consistentRead: true,
    limit: 1,
    projection: { expression: "assessmentId" }
  };
}

export function response(ctx) {
  if (ctx.error) util.error("Unable to check assessment.", ctx.error.type);
  if (ctx.result.items.length > 0) util.error("Assessment already started.", "AssessmentExists");
  return true;
}
