param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern("^[a-zA-Z0-9][a-zA-Z0-9_-]{2,60}$")]
  [string]$FinetuneName,

  [string]$AdapterPath = ".\training\cloudflare_adapter"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $AdapterPath -PathType Container)) {
  throw "Adapter folder not found: $AdapterPath"
}

$resolved = (Resolve-Path $AdapterPath).Path
$configPath = Join-Path $resolved "adapter_config.json"
$weightsPath = Join-Path $resolved "adapter_model.safetensors"

if (-not (Test-Path $configPath -PathType Leaf)) {
  throw "Missing adapter_config.json"
}
if (-not (Test-Path $weightsPath -PathType Leaf)) {
  throw "Missing adapter_model.safetensors"
}

$config = Get-Content $configPath -Raw | ConvertFrom-Json
if ($config.model_type -ne "gemma") {
  throw "Cloudflare adapter model_type must be 'gemma'. Found: $($config.model_type)"
}
if ([int]$config.r -gt 32) {
  throw "Cloudflare supports LoRA rank up to 32. Found: $($config.r)"
}
$size = (Get-Item $weightsPath).Length
if ($size -ge 300MB) {
  throw "Adapter must be smaller than 300 MB. Current size: $([math]::Round($size / 1MB, 1)) MB"
}

Write-Host "Uploading Gemma 2B LoRA adapter ($([math]::Round($size / 1MB, 1)) MB)..."
npx wrangler ai finetune create "@cf/google/gemma-2b-it-lora" $FinetuneName $resolved
if ($LASTEXITCODE -ne 0) {
  throw "Wrangler upload failed. Ensure npx wrangler login has been completed and try again."
}

Write-Host ""
Write-Host "Upload command finished."
Write-Host "Read the Fine-tune ID from Wrangler output or run: npx wrangler ai finetune list"
Write-Host "Then add this Cloudflare Worker variable:"
Write-Host "  Name: STUDENT_LORA_ID"
Write-Host "  Value: <your fine-tune ID>"
Write-Host "The academy will route the student to @cf/google/gemma-2b-it-lora after deployment."
