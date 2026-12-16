# Complete owned teardown; planning and inventory are read-only until confirmation.
. (Join-Path $PSScriptRoot 'Operator.ps1')
Push-Location $ProjectRoot
try {
    $configuration = Initialize-Operator
    if ($configuration.empty) {
        Write-Host 'Authoritative application state is already empty. No cloud cleanup attempted. This does not prove account-wide absence.'
        exit 0
    }
    Confirm-Account $configuration
    Initialize-Terraform $configuration
    $plan = New-ApplicationPlan 'destroy' -Destroy
    Invoke-Checked 'node' @('scripts/local-operations.mjs', 'runtime')
    Confirm-Plan 'Destroy the reviewed application, including all events, reservations, tickets and Cognito users, and the listed runtime objects?'
    Invoke-Checked 'node' @('scripts/local-operations.mjs', 'cleanup-runtime')
    Write-Host 'Applying the reviewed destroy plan. CloudFront disable/deletion may take several minutes; wait for Terraform.'
    Invoke-Checked 'terraform' @('-chdir=infra/aws', 'apply', '-input=false', '-no-color', '-lock-timeout=10s', $plan)
    Invoke-Checked 'node' @('scripts/local-operations.mjs', 'verify-destroy')
} catch {
    Write-Error ("Teardown stopped: " + $_.Exception.Message + '. Preserve state, backups, plan and runtime inventory. Inspect the failure before deliberately running Destroy.ps1 again.') -ErrorAction Continue
    exit 1
} finally { Pop-Location }
