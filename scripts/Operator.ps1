# Shared primitives only. Dot-sourcing does not authenticate or contact AWS.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$ProjectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$ApplicationDirectory = Join-Path $ProjectRoot '.local\aws\application'

function Invoke-Checked {
    param([string]$Program, [string[]]$Arguments)
    $previous = $ErrorActionPreference
    try { $ErrorActionPreference = 'Continue'; & $Program @Arguments | Out-Host; $code = $LASTEXITCODE } finally { $ErrorActionPreference = $previous }
    if ($code -ne 0) { throw "$Program failed (exit $LASTEXITCODE). Stop and retain local state; no automatic retry." }
}
function Invoke-Captured {
    param([string]$Program, [string[]]$Arguments)
    $previous = $ErrorActionPreference
    try { $ErrorActionPreference = 'Continue'; $result = & $Program @Arguments; $code = $LASTEXITCODE } finally { $ErrorActionPreference = $previous }
    if ($code -ne 0) { throw "$Program failed (exit $LASTEXITCODE). Stop and retain local state; no automatic retry." }
    return ($result -join [Environment]::NewLine)
}
function Write-PrivateText {
    param([string]$File, [string]$Text)
    [IO.File]::WriteAllText($File, $Text + [Environment]::NewLine, [Text.UTF8Encoding]::new($false))
}
function Initialize-Operator {
    foreach ($program in @('node', 'npm.cmd', 'terraform', 'aws')) { Get-Command $program -ErrorAction Stop | Out-Null }
    if ((Invoke-Captured 'node' @('--version')) -ne 'v26.13.1') { throw 'Use Node 26.13.1.' }
    if ((Invoke-Captured 'npm.cmd' @('--version')) -ne '12.2.3') { throw 'Use npm 12.2.3.' }
    # No inherited credential, endpoint, workspace, Terraform argument or proxy fallback.
    foreach ($item in @(Get-ChildItem Env:)) {
        if ($item.Name -match '^(AWS_|AMAZON_|BOTO|TF_|VITE_|DEPLOYMENT_|EVENTSPHERE_|COGNITO_|CATALOGUE_|RESERVATION_|TICKETING_|DYNAMODB_|SQS_|HTTP_PROXY$|HTTPS_PROXY$|ALL_PROXY$|NO_PROXY$|NODE_OPTIONS$|NODE_EXTRA_CA_CERTS$|NODE_TLS_REJECT_UNAUTHORIZED$|NODE_USE_ENV_PROXY$)') {
            Remove-Item -LiteralPath ('Env:' + $item.Name)
        }
    }
    $config = (Invoke-Captured 'node' @('scripts/local-operations.mjs', 'inspect')) | ConvertFrom-Json
    $env:AWS_PROFILE = 'eventsphere-pilot'
    $env:AWS_CONFIG_FILE = Join-Path $ProjectRoot '.local\aws\config'
    $env:AWS_SHARED_CREDENTIALS_FILE = Join-Path $ProjectRoot '.local\aws\credentials'
    $env:AWS_EC2_METADATA_DISABLED = 'true'
    $env:AWS_IGNORE_CONFIGURED_ENDPOINT_URLS = 'true'
    $env:AWS_REGION = $config.region
    $env:AWS_DEFAULT_REGION = $config.region
    $env:AWS_PAGER = ''
    $env:AWS_CLI_AUTO_PROMPT = 'off'
    $env:TF_DATA_DIR = $config.data
    $env:TF_CLI_CONFIG_FILE = Join-Path $ApplicationDirectory 'terraform.rc'
    $env:TF_WORKSPACE = 'default'
    $env:CHECKPOINT_DISABLE = '1'
    if (((Invoke-Captured 'terraform' @('version', '-json')) | ConvertFrom-Json).terraform_version -ne '1.16.3') { throw 'Use Terraform 1.16.3.' }
    Write-Host "Selected account $($config.accountId), region $($config.region), prefix $($config.prefix)"
    return $config
}
function Confirm-Account {
    param($Configuration)
    $identity = (Invoke-Captured 'aws' @('--profile', 'eventsphere-pilot', '--region', $Configuration.region, '--no-cli-pager', '--output', 'json', 'sts', 'get-caller-identity')) | ConvertFrom-Json
    if ($identity.Account -ne $Configuration.accountId) { throw 'AWS account differs from private target. No mutation is allowed.' }
}
function Initialize-Terraform {
    param($Configuration)
    Invoke-Checked 'terraform' @('-chdir=infra/aws', 'init', '-input=false', '-lockfile=readonly', ('-backend-config=path=' + $Configuration.stateFile))
    Invoke-Checked 'terraform' @('-chdir=infra/aws', 'validate', '-no-color')
}
function New-ApplicationPlan {
    param([string]$Name, [switch]$Destroy)
    $plan = Join-Path $ApplicationDirectory ($Name + '.tfplan')
    $arguments = @('-chdir=infra/aws', 'plan', '-input=false', '-no-color', '-lock-timeout=10s', ('-var-file=' + (Join-Path $ApplicationDirectory 'inputs.tfvars.json')), ('-out=' + $plan))
    if ($Destroy) { $arguments += '-destroy' }
    Invoke-Checked 'terraform' $arguments
    Write-PrivateText (Join-Path $ApplicationDirectory 'plan.json') (Invoke-Captured 'terraform' @('-chdir=infra/aws', 'show', '-json', $plan))
    $mode = 'deploy'
    if ($Destroy) { $mode = 'destroy' }
    Invoke-Checked 'node' @('scripts/local-operations.mjs', 'review-plan', $mode)
    return $plan
}
function Confirm-Plan {
    param([string]$Message)
    if ((Read-Host "$Message Type yes to continue") -cne 'yes') { throw 'Cancelled before mutation.' }
}
