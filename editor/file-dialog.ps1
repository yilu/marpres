param(
  [Parameter(Mandatory = $true)][ValidateSet('open', 'save')][string]$Mode,
  [string]$InitialDirectory,
  [string]$DefaultName = 'untitled.md',
  [Parameter(Mandatory = $true)][string]$ResultPath
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
if ($Mode -eq 'save') {
  $dialog = New-Object System.Windows.Forms.SaveFileDialog
  $dialog.OverwritePrompt = $true
  $dialog.FileName = $DefaultName
  $dialog.Title = 'New deck'
} else {
  $dialog = New-Object System.Windows.Forms.OpenFileDialog
  $dialog.CheckFileExists = $true
  $dialog.Title = 'Open deck'
}
$dialog.Filter = 'Markdown decks (*.md)|*.md|All files (*.*)|*.*'
$dialog.DefaultExt = 'md'
$dialog.AddExtension = $true
if ($InitialDirectory -and (Test-Path -LiteralPath $InitialDirectory)) { $dialog.InitialDirectory = $InitialDirectory }
$accepted = $dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK
$chosen = $dialog.FileName
$owner.Dispose()
$dialog.Dispose()
if ($accepted -and $chosen) {
  [System.IO.File]::WriteAllText($ResultPath, $chosen, (New-Object System.Text.UTF8Encoding $false))
}
