param([Parameter(Mandatory)][string]$WrapperRoot)

$ErrorActionPreference = 'Stop'
$manifest = (Resolve-Path -LiteralPath (Join-Path $WrapperRoot 'android/app/src/main/AndroidManifest.xml')).Path
$xml = New-Object System.Xml.XmlDocument
$xml.PreserveWhitespace = $true
$xml.Load($manifest)
if ($xml.DocumentElement.Name -ne 'manifest') { throw 'Expected an Android manifest' }

# BridgeWebChromeClient requests both permissions for RESOURCE_AUDIO_CAPTURE.
$android = 'http://schemas.android.com/apk/res/android'
$declared = @($xml.SelectNodes('/manifest/uses-permission') | ForEach-Object { $_.GetAttribute('name', $android) })
$changed = $false
foreach ($permission in 'android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS') {
  if ($permission -in $declared) { continue }
  $node = $xml.CreateElement('uses-permission')
  $attr = $xml.CreateAttribute('android', 'name', $android)
  $attr.Value = $permission
  $null = $node.Attributes.Append($attr)
  $null = $xml.DocumentElement.PrependChild($node)
  $null = $xml.DocumentElement.PrependChild($xml.CreateWhitespace("`n    "))
  $changed = $true
}
if ($changed) { $xml.Save($manifest) }
