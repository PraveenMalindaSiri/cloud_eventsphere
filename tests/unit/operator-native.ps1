# Offline test: dot-source primitives, never execute an operator entrypoint.
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
foreach ($name in @('Operator.ps1', 'Deploy.ps1', 'Destroy.ps1')) {
    $tokens = $null; $errors = $null
    [Management.Automation.Language.Parser]::ParseFile((Join-Path $root ('scripts\' + $name)), [ref]$tokens, [ref]$errors) | Out-Null
    if ($errors.Count -ne 0) { throw ('PowerShell parse failed: ' + $name) }
}
if ($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1) { throw 'This check requires Windows PowerShell 5.1.' }
. (Join-Path $root 'scripts\Operator.ps1')
$fixture = Join-Path $root ('.local\verification\native with spaces-' + [guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($fixture) | Out-Null
try {
    $script = Join-Path $fixture 'native fixture.cjs'
    [IO.File]::WriteAllText($script, 'console.log(process.argv[2]);process.exit(Number(process.argv[3]));')
    $value = Invoke-Captured 'node' @($script, 'argument with spaces', '0')
    if ($value -ne 'argument with spaces') { throw 'Native argument boundaries lost.' }
    foreach ($helper in @('Invoke-Captured', 'Invoke-Checked')) {
        $failed = $false
        try { & $helper 'node' @($script, 'argument with spaces', '7') | Out-Null } catch { $failed = $_.Exception.Message -match 'exit 7' }
        if (!$failed) { throw ('Native failure did not terminate: ' + $helper) }
    }
    Write-Host 'PASS native failures, paths and PowerShell parsing'
} finally {
    # Only this uniquely created fixture is removed; root containment was explicit.
    Remove-Item -LiteralPath $script
    Remove-Item -LiteralPath $fixture
}
