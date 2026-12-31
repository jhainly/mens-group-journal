# My SHAPE

The signed-in route `/shape` belongs to the member, independent of group membership and program enrollment. It is available through the member and admin navigation. There is no leaderboard, leader reporting, external synchronization, or PDF export for this assessment.

## Assessment version 1

The source is the Mountain Springs Church S.H.A.P.E. assessment, adapted from Rick Warren’s material. Confirm permission to publish the questionnaire before releasing it. The introductory church contact and submission instructions are omitted. The short explanations of the gifts are original guidance for this app.

- Spiritual gifts use 119 statements worth 0–3 points. Starting with gift A, each consecutive group of 17 statements uses the A–Q order on page 13. Seven answers contribute to each gift. Show the top six positive scores, including ties at the cutoff, with all 17 available. Zero is a valid answer.
- Heart collects one to six people groups and one to six causes, including custom options. Abilities allows one or more selections from 120 skills across 14 categories.
- Energy uses the seven items on page 9. Totals of 7–17 are task-oriented and 18–28 are people-oriented.
- Organization uses the six items on page 10. The approved correction is 6–14 unstructured, 15 balanced, 16–24 structured.
- The four experience reflections are optional. They are collapsed when viewing results.
- Keep the v1 order and meaning stable. Introduce a version-specific reader and scorer before changing the instrument. Existing results should remain readable.

## Storage and access

One Amplify Data model, `ShapeAssessment`, is keyed by Cognito sub and assessment ID. The owner is the partition key. No leader or admin grants apply to this model. Each account has one assessment. The home page offers Start, Continue, or View results. Opening it retrieves the encrypted payload and validates its version. The only creation path, `startShapeAssessment`, checks the signed-in member’s partition with a consistent read, including older records with random IDs. New drafts use the member’s sub for both keys and a conditional put so concurrent starts cannot create two records. Direct creates and deletes are disabled. If legacy duplicates exist, show the latest completed profile or, if none is completed, the most recently updated draft. Preserve all original data.

The existing journal key flow unlocks the browser encryption helpers. The payload contains the page, answers, and, once submitted, the scored profile. Identifiers, revision, version, status and timestamps are visible metadata. Do not send decrypted responses or results to logs or analytics. This uses the same trust model as the journal, including its key recovery design.

The UI batches edits for 450 ms and serializes writes. Updates use an AppSync condition requiring a matching revision and draft status. An uncertain save is checked by revision. Two devices editing a draft must resolve a stale copy by reloading. Only confirmed saves can be resumed on another device.

## Editing a completed profile

Edit answers opens all sections with the existing selections. Save changes updates the same encrypted assessment, preserving its ID and original completion date. Cancel discards local changes. The previous summary is marked as based on earlier answers. Saving edits never calls AI.

Request new AI summary opens the sharing preview for an existing summary. Confirmation requests a replacement on the same assessment. The prior summary stays saved until a validated replacement is encrypted and saved. Edits and summary saves both check the current revision and advance it to guard against stale tabs. Requests are limited to one per assessment per minute.

## Optional personal insights

A member can review the data before requesting a summary of a completed assessment. The selected results go to a signed-in AppSync mutation in plaintext over TLS. The function uses the member’s Cognito identity and assessment ID to conditionally reserve a completed record. The preview and Bedrock prompt include all 17 spiritual gift scores, including ties and zeros, plus fixed Heart choices, abilities and personality labels. When all gifts score zero, the reflection focuses on interests, abilities and working style. The full scored profile remains unchanged. Individual responses, identifiers, custom text, experiences and journals are excluded. Selected causes may still be sensitive. No background generation runs when a profile opens.

If the model returns a JSON object with a syntax error and at least five seconds remain, the function can make one more paid request within the same 20-second window. Permission failures, schema rejections and truncated responses stop immediately.

The browser encrypts the validated response with the existing journal helper. A conditional save updates the summary and revision while leaving the assessment payload intact. A failed save can be retried while the screen is open without regenerating. A failure to read the summary does not prevent viewing the original results.

Follow [the pending release instructions](deploy-shape-insights.md) before enabling generation. The hosted result is a reflection aid, never a change to scoring.

## Verification and release

1. Run `npm run test:shape`, `npm run test:auth`, `npm run typecheck`, `npm run lint` and `npm run build`.
2. Use the project's Lifepoint sandbox profile in us-east-1 and follow the Planning Center sandbox secret setup. Run `npm run sandbox:once` in the test environment and confirm the generated outputs point to the sandbox and include ShapeAssessment. The new backend model must be present before opening the feature.
3. Test with synthetic responses. Confirm anonymous requests to /shape redirect to login. Sign in with both supported sign-in flows, including a member without an active group. Start, save, close, and resume on another device. Verify a simultaneous stale edit cannot overwrite newer changes.
4. Verify AppSync denies a second member, leader and admin access to the first member’s records by direct ID and list. Inspect the sandbox record to verify the payload contains only encrypted content and encryption metadata.
5. Test a dropped connection, retry, and submission. Start from two devices at once and verify that both open the same draft. After submission check that only View results is offered, that a second start is blocked, and that edits update the same record across group changes. Check that journal scores and exports do not change.
6. Review the additive backend diff and the release requirements before merging. The project deploys from main.
