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
if ($config.model_type -ne "mistral") {
  throw "Expected a Mistral adapter (model_type=mistral). Found: $($config.model_type)"
}
if ($config.base_model_name_or_path -ne "mistralai/Mistral-7B-Instruct-v0.2") {
  throw "Wrong base model. Expected mistralai/Mistral-7B-Instruct-v0.2; found: $($config.base_model_name_or_path)"
}
if ([int]$config.r -ne 8) {
  throw "This Cloudflare training setup requires LoRA rank 8. Found: $($config.r)"
}
$modules = @($config.target_modules)
if (($modules -notcontains "q_proj") -or ($modules -notcontains "v_proj")) {
  throw "Expected target_modules to include q_proj and v_proj."
}

$size = (Get-Item $weightsPath).Length
if ($size -ge 300MB) {
  throw "Adapter must be smaller than 300 MB. Current size: $([math]::Round($size / 1MB, 1)) MB"
}

Write-Host "Uploading Mistral 7B LoRA adapter ($([math]::Round($size / 1MB, 1)) MB)..."
npx wrangler ai finetune create "@cf/mistral/mistral-7b-instruct-v0.2-lora" $FinetuneName $resolved
if ($LASTEXITCODE -ne 0) {
  throw "Wrangler upload failed. Ensure npx wrangler login has been completed and try again."
}

Write-Host ""
Write-Host "Upload command finished."
Write-Host "Read the Fine-tune ID from Wrangler output or run: npx wrangler ai finetune list"
Write-Host "Then add this Cloudflare Worker variable:"
Write-Host "  Name: STUDENT_LORA_ID"
Write-Host "  Value: <your fine-tune ID>"
Write-Host "The academy will route the student to @cf/mistral/mistral-7b-instruct-v0.2-lora after deployment."
