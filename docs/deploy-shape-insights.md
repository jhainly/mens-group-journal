# Pending production release — My SHAPE personal insights

**Status** — Awaiting production approval. No automatic publication or scheduled push. The release branch is `feature/shape-insights` in `jhainly/mens-group-journal`. Only the Lifepoint Men app in `us-east-1` is in scope. Amplify deploys from `main`. This release does not change Priority One, weekly scores, journal flows or PDF exports.

## What will change

- One optional field, `ShapeAssessment.encryptedInsights`, stores a separate encrypted summary. No table replacement, backfill or new database is required. The Lambda reserves a 60-second retry window in a server-managed timestamp on the same record.
- One authenticated AppSync mutation and a Node 24 Lambda in the data stack. Its application permissions are UpdateItem on the assessment table and InvokeModel on the US East (N. Virginia) GPT-OSS-20B foundation model. The function uses Bedrock Converse. No model keys or dedicated GPU instances are required.
- By default generation is off. The same build variable, `NEXT_PUBLIC_SHAPE_INSIGHTS_ENABLED`, must equal lowercase `true` during both backend synthesis and the Next.js build. The Lambda receives a separate runtime value derived at synthesis. Saved summaries stay readable when generation is off.

## Before release

1. Verify the exact branch commit, review the diff against live main, and use a clean checkout. Keep local work and imports outside the release. If main moved, integrate and rerun all checks before pushing. Never force-push. From the repo root in PowerShell, use a current AWS CLI and a Lifepoint profile authorized for this account. If the profile is missing, follow the README profile setup. Confirm the account with the owner before continuing.

```powershell
git fetch origin main
git status --short
git log -1 --oneline
git diff --stat origin/main...HEAD
$env:AWS_PROFILE = 'lifepoint'
$env:AWS_REGION = 'us-east-1'
aws sts get-caller-identity
aws amplify list-apps --region us-east-1 --query "apps[?contains(repository, 'jhainly/mens-group-journal')].[appId,name,repository,productionBranch.branchName]"
aws bedrock get-foundation-model-availability --model-id openai.gpt-oss-20b-1:0 --region us-east-1
aws bedrock get-model-invocation-logging-configuration --region us-east-1 --query loggingConfig
```

2. Stop on command errors, wrong account or branch, unavailable region, missing entitlement or missing model authorization. Confirm the model is available and authorized, and loggingConfig is absent or text data delivery is disabled. Bedrock invocation logging can capture prompts and responses. Review AppSync, Lambda and monitoring settings for payload logging. Do not change shared account-wide logging settings as part of this release. Do not enable the feature until private processing has been confirmed.
3. Use an isolated Lifepoint sandbox with the existing Planning Center secret configured per [the authentication guide](planning-center-auth-setup.md). This creates or updates AWS **sandbox** resources and calls to the model incur usage charges. Check the generated outputs belong to the sandbox. Avoid writing sandbox outputs into a production checkout.

```powershell
$env:NEXT_PUBLIC_SHAPE_INSIGHTS_ENABLED = 'true'
npm.cmd ci
npm.cmd run test:shape
npm.cmd run test:auth
npm.cmd run sandbox:once
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
npm.cmd run dev
```

4. Test with synthetic data on a phone and desktop. Use two test members. Confirm all 17 scores remain visible in the full results. Check that the sharing preview and model input contain the same 17 named scores, including zeros and ties, along with fixed Heart choices, skills and both personality labels. Check the model request contains no custom text, individual answers, identifiers or notes. Cancel must send no request. Submit once and check for a short summary, three service ideas and two questions. Check latency and JSON reliability on varied profiles including all-zero gifts and several tied gifts. Verify the stored field is encrypted and the original assessment payload is unchanged. Reopen on another device. Confirm reopening makes no new invocation. Verify a second start is blocked and that edits and summary refreshes keep the same assessment and completion date.
5. Verify that unauthenticated calls fail, another member cannot use the first assessment ID, and drafts and repeated submissions do not invoke Bedrock. Try a failed save and Retry save. Test temporary Bedrock denial and ensure the original scores remain accessible. Verify disabled generation hides the control, refuses direct requests, and still displays previously saved summaries. Check counts and latency using metadata only. The per-assessment cooldown is not a global spending cap.

## Release only after explicit approval

1. In Amplify Hosting, set the **main branch only** variable `NEXT_PUBLIC_SHAPE_INSIGHTS_ENABLED=true` for the Lifepoint Men app. Confirm the build passes the value through to both phases and runs the Gen 2 backend deployment before the frontend build, using fresh outputs. Do not save secrets in this variable. If either phase cannot receive it, keep generation off.
2. From the reviewed, tested release branch, confirm the current commit and fast-forward relationship, then push the approved release. Main starts production deployment.

```powershell
if ((git branch --show-current) -ne 'feature/shape-insights') { throw 'Wrong branch' }
git fetch origin main
if ($LASTEXITCODE -ne 0) { throw 'Cannot check production head' }
git merge-base --is-ancestor origin/main HEAD
if ($LASTEXITCODE -ne 0) { throw 'Main changed. Review and retest.' }
git rev-parse HEAD
git push origin HEAD:refs/heads/main
```

3. Watch the Amplify job for that commit through backend, build and deploy. Check [the live route](https://men.lifepointapplications.com/shape) redirects to sign-in when signed out. With a designated test member and synthetic assessment, verify preview, generation, save and reopen. Confirm the Lambda has only the intended model access, no extra table was created, and no content was logged. Record the commit, job ID, smoke-test result and any issues.

## Disable or roll back

If generation fails or costs spike, set the deployed shape-insights Lambda runtime variable `SHAPE_INSIGHTS_ENABLED=false` for an immediate stop, then set the main build variable to false and redeploy both phases. Preserve unrelated Lambda variables. Confirm existing profiles and saved summaries open. If a frontend rollback is needed, revert the UI changes in a follow-up release while retaining the optional encrypted field. Do not delete records or remove the existing assessment table.

References include the [model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-openai-gpt-oss-20b.html), [availability check](https://docs.aws.amazon.com/cli/latest/reference/bedrock/get-foundation-model-availability.html) and [invocation logging guidance](https://docs.aws.amazon.com/bedrock/latest/userguide/model-invocation-logging.html).
