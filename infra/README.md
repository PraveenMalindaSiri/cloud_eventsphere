# Infrastructure direction — proposed

No IaC, AWS account access or cloud validation is part of this scaffold.
The intended frontend hosting is private S3 with CloudFront and HTTPS.
Cognito would provide attendee, organiser and venue-staff identity; API Gateway
would route authenticated requests to independently packaged Lambda services.
Node.js 24 is the current build target; verify runtime availability again when
writing IaC.

Catalogue owns event/organiser/publication data. Reservation exclusively owns
authoritative capacity and reservation data. Ticketing owns issued tickets and
entry-validation records. Each service will own its DynamoDB tables, Lambda
execution role and least-privilege permissions. No cross-service table access.
Proposed asynchronous ticket issuance uses SQS with a DLQ, explicit producer/send
and consumer/receive permissions, duplicate protection and recovery procedures.
Queue/stack ownership and exact event design remain to be decided.

SAM/CloudFormation should make resources reproducible. CloudWatch logs, metrics,
alarms, retention and correlation need design and cloud evidence. A shared public
API Gateway is still a candidate: three local ports do not determine the number
of cloud APIs or stacks. Independent deployment means each service's artifact can
be built/released separately, even when some infrastructure is shared.

Future command design may include named deploy/teardown commands with stack,
region and environment parameters plus resource evidence. No such executable
commands exist yet. CI/CD remains open between GitHub Actions and
CodeBuild/CodePipeline. Revisit authorisation and scope in the future cloud task.
