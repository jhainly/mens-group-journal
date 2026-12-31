import { util } from "@aws-appsync/utils";

// Concurrent first starts always target the same key. Only one can succeed.
export function request(ctx) {
  const owner = ctx.identity?.sub;
  if (!owner || ctx.prev.result !== true) util.unauthorized();
  const now = util.time.nowISO8601();
  return {
    operation: "PutItem",
    key: util.dynamodb.toMapValues({ userId: owner, assessmentId: owner }),
    attributeValues: util.dynamodb.toMapValues({
      __typename: "ShapeAssessment",
      status: "draft",
      assessmentVersion: 1,
      revision: ctx.args.revision,
      encryptedPayload: ctx.args.encryptedPayload,
      createdAt: now,
      updatedAt: now
    }),
    condition: { expression: "attribute_not_exists(userId)" }
  };
}

export function response(ctx) {
  if (ctx.error) util.error("Unable to start assessment.", ctx.error.type);
  return true;
}
