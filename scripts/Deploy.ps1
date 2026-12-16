# Full application deployment. Run only with current authorization to use AWS.
. (Join-Path $PSScriptRoot 'Operator.ps1')
Push-Location $ProjectRoot
try {
    $configuration = Initialize-Operator
    Confirm-Account $configuration
    Write-Host 'Installing once, then building and packaging the five Lambda handlers.'
    Invoke-Checked 'npm.cmd' @('ci')
    Invoke-Checked 'npm.cmd' @('run', 'build:lambda')
    Invoke-Checked 'npm.cmd' @('run', 'package:lambda:built')
    Initialize-Terraform $configuration
    $plan = New-ApplicationPlan 'deploy'
    Confirm-Plan 'Review the Terraform plan above. Apply this application plan?'
    Invoke-Checked 'terraform' @('-chdir=infra/aws', 'apply', '-input=false', '-no-color', '-lock-timeout=10s', $plan)
    Write-PrivateText (Join-Path $ApplicationDirectory 'outputs.json') (Invoke-Captured 'terraform' @('-chdir=infra/aws', 'output', '-json'))
    Write-Host 'Checking real hosting/auth outputs, building the frontend and publishing owned assets.'
    Invoke-Checked 'node' @('scripts/local-operations.mjs', 'publish')
    Write-Host 'Check registration/sign-in, organiser ownership, reservation, tickets and protected staff entry. Infrastructure success is not business acceptance.'
} catch {
    Write-Error ("Deployment stopped: " + $_.Exception.Message + '. Preserve .local/aws/application state, backups and diagnostics. No automatic rollback or apply retry.') -ErrorAction Continue
    exit 1
} finally { Pop-Location }
