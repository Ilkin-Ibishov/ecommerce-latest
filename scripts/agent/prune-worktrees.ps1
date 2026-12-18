<#
.SYNOPSIS
  Lists or removes merged, clean agent worktrees under .claude/worktrees/.
  Defaults to -DryRun so active or unmerged worktrees are never deleted accidentally.
#>
param(
  [switch]$Apply
)

$ErrorActionPreference = 'Stop'
$root = (git rev-parse --show-toplevel).Trim()
$wtRoot = Join-Path $root '.claude\worktrees'
if (-not (Test-Path $wtRoot)) {
  Write-Host 'No .claude/worktrees directory found.'
  exit 0
}

$dirs = Get-ChildItem $wtRoot -Directory
foreach ($d in $dirs) {
  $gitMarker = Join-Path $d.FullName '.git'
  if (-not (Test-Path $gitMarker)) {
    Write-Host "[SKIP-ORPHAN] $($d.Name) (no .git worktree marker; inspect manually)"
    continue
  }

  $branchRaw = git -C $d.FullName branch --show-current 2>$null
  $branch = if ($branchRaw) { "$branchRaw".Trim() } else { '' }
  $branchLabel = if ($branch) { $branch } else { 'detached' }
  $dirtyCount = @(git -C $d.FullName status --porcelain 2>$null).Count
  $targetRef = if ($branch) { $branch } else { (git -C $d.FullName rev-parse HEAD 2>$null | Out-String).Trim() }
  $unmerged = if ($targetRef) { @(git cherry origin/main $targetRef 2>$null | Where-Object { $_ -match '^\+' }).Count } else { 0 }

  if ($dirtyCount -gt 0 -or $unmerged -gt 0) {
    Write-Host "[KEEP] $($d.Name) (branch=$branchLabel dirty=$dirtyCount unmerged=$unmerged)"
    continue
  }

  if (-not $Apply) {
    Write-Host "[DRY-RUN REMOVE] $($d.Name) (branch=$branchLabel)"
    continue
  }

  Write-Host "[REMOVE] $($d.Name) (branch=$branchLabel)"
  git worktree remove $d.FullName 2>$null | Out-Null
  if (Test-Path $d.FullName) {
    cmd /c rmdir /s /q "`"$($d.FullName)`""
  }
  if ($branch -and $branch -ne 'main') {
    git branch -d $branch 2>$null | Out-Null
  }
}

if ($Apply) {
  git worktree prune
}
