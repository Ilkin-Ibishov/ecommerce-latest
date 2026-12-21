$ErrorActionPreference = 'Stop'

function Assert-Exit([string]$Step) { if ($LASTEXITCODE -ne 0) { throw "$Step failed (exit $LASTEXITCODE)." } }

function Read-PlainSecret([string]$Name) {
  $sec = Read-Host -Prompt $Name -AsSecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr).Trim() }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $sec.Dispose() }
}

function New-RandomBase64([int]$ByteCount) {
  $buf = New-Object byte[] $ByteCount
  $rng = New-Object System.Security.Cryptography.RNGCryptoServiceProvider
  try { $rng.GetBytes($buf); return [Convert]::ToBase64String($buf) }
  finally { $rng.Dispose() }
}

function Set-RailwayVar([string]$Key, [string]$Value) {
  & railway variable set "$Key=$Value" --service api --skip-deploys | Out-Null
  Assert-Exit "railway variable set $Key"
}

$supabaseUrl = 'https://hitzpsmcgyehhngakalg.supabase.co'
$deployDir = Join-Path $HOME 'Documents\satio-prod-deploy'
$anonKey = Read-PlainSecret 'SUPABASE_ANON_KEY'
$serviceRoleKey = Read-PlainSecret 'SUPABASE_SERVICE_ROLE_KEY'
$ultramsgInstance = Read-PlainSecret 'ULTRAMSG_INSTANCE'
$ultramsgToken = Read-PlainSecret 'ULTRAMSG_TOKEN'
$sentryDsn = (Read-Host -Prompt 'SENTRY_DSN (optional, Enter to skip)').Trim()
$planBankDetails = (Read-Host -Prompt 'PLAN_BANK_DETAILS (optional, Enter to skip)').Trim()
foreach ($pair in @(@('SUPABASE_ANON_KEY', $anonKey), @('SUPABASE_SERVICE_ROLE_KEY', $serviceRoleKey),
  @('ULTRAMSG_INSTANCE', $ultramsgInstance), @('ULTRAMSG_TOKEN', $ultramsgToken))) {
  if ([string]::IsNullOrWhiteSpace($pair[1])) { throw "$($pair[0]) is required." }
}

$schedulerSecret = New-RandomBase64 32
$vars = [ordered]@{
  NODE_ENV                         = 'production'
  RAILPACK_NODE_VERSION            = '24'
  RAILPACK_BUILD_CMD               = 'pnpm --filter @workspace/api-server run build'
  RAILPACK_START_CMD               = 'pnpm --filter @workspace/api-server run start'
  SUPABASE_URL                     = $supabaseUrl
  CONTROL_PLANE_SUPABASE_URL       = $supabaseUrl
  SUPABASE_ANON_KEY                = $anonKey
  SUPABASE_SERVICE_ROLE_KEY        = $serviceRoleKey
  CONTROL_PLANE_SUPABASE_SERVICE_KEY = $serviceRoleKey
  PLATFORM_DOMAIN                  = 'satio.website'
  ALLOWED_ORIGINS                  = 'https://satio.website,https://www.satio.website'
  MULTI_TENANT_ACTIVATION          = '1'
  SENTRY_ENVIRONMENT               = 'production'
  SESSION_SECRET                   = (New-RandomBase64 48)
  PLATFORM_SCHEDULER_SECRET        = $schedulerSecret
  STORE_PLATFORM_SECRET            = (New-RandomBase64 32)
  PLATFORM_SECRET_MASTER           = (New-RandomBase64 32)
  BOOTSTRAP_SECRET                 = (New-RandomBase64 32)
  MESSAGING_CREDENTIALS_KEY        = (New-RandomBase64 32)
  ULTRAMSG_INSTANCE                = $ultramsgInstance
  ULTRAMSG_TOKEN                   = $ultramsgToken
}
if ($sentryDsn) { $vars['SENTRY_DSN'] = $sentryDsn }
if ($planBankDetails) { $vars['PLAN_BANK_DETAILS'] = $planBankDetails }

$origDir = Get-Location
& git fetch origin main; Assert-Exit 'git fetch origin main'
& git worktree add --detach $deployDir origin/main; Assert-Exit 'git worktree add'
try {
  Set-Location $deployDir
  & railway init --name satio-prod --workspace "Ilkin Ateshgah's Projects"; Assert-Exit 'railway init'
  & railway add --service api; Assert-Exit 'railway add'
  foreach ($k in $vars.Keys) { Set-RailwayVar $k $vars[$k] }

  $domainOut = (& railway domain --service api --json | Out-String)
  Assert-Exit 'railway domain'
  if ($domainOut -notmatch '([a-z0-9-]+\.up\.railway\.app)') {
    throw "Could not parse Railway domain from output."
  }
  $apiUrl = "https://$($Matches[1])"
  Set-RailwayVar 'PUBLIC_API_URL' $apiUrl

  & railway up --service api --ci; Assert-Exit 'railway up'

  $apiUrl | & gh secret set PROD_PLATFORM_API_URL --repo Ilkin-Ibishov/ecommerce-latest
  Assert-Exit 'gh secret set PROD_PLATFORM_API_URL'
  $schedulerSecret | & gh secret set PROD_PLATFORM_SCHEDULER_SECRET --repo Ilkin-Ibishov/ecommerce-latest
  Assert-Exit 'gh secret set PROD_PLATFORM_SCHEDULER_SECRET'

  Invoke-RestMethod -Uri "$apiUrl/api/healthz" | Out-Null
  Write-Output $apiUrl
} finally {
  Set-Location $origDir
}
