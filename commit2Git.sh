#!/usr/bin/env bash
set -euo pipefail

readonly target_url="https://github.com/prajwal309/PaperAloud.git"
readonly target_branch="main"
dry_run=0

usage() {
  cat <<'EOF'
Usage:
  bash commit2Git.sh [--dry-run] [commit message]

Commits already-staged changes and pushes the current HEAD to the Auditoria
main branch. The script does not stage files or change Git remotes. It asks
for confirmation before creating the commit and pushing.

Options:
  --dry-run  Show the staged changes and intended push without committing.
  --help     Show this help.
EOF
}

fail() {
  printf 'Error: %s\n' "$1" >&2
  exit 1
}

if [[ "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

if [[ "${1:-}" == "--dry-run" ]]; then
  dry_run=1
  shift
fi

if [[ "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

git rev-parse --is-inside-work-tree >/dev/null 2>&1 || fail "Run this script from inside a Git working tree."
git_root="$(git rev-parse --show-toplevel)"
cd "$git_root"

git diff --cached --quiet && fail "No staged changes. Stage only the files you intend to commit, then try again."

commit_message="${*:-}"
if [[ -z "$commit_message" ]]; then
  read -r -p "Commit message: " commit_message
fi
[[ -n "$commit_message" ]] || fail "A non-empty commit message is required."

git check-ref-format --branch "$target_branch" >/dev/null || fail "Invalid target branch: $target_branch"

printf '\nStaged changes:\n'
git diff --cached --stat
printf '\nDestination: %s (branch %s)\n' "$target_url" "$target_branch"

if (( dry_run )); then
  printf 'Dry run: would commit the staged changes and push HEAD to %s.\n' "$target_branch"
  exit 0
fi

read -r -p "Commit and push these staged changes to the original Auditoria repository? [y/N] " answer
case "$answer" in
  y|Y|yes|YES|Yes) ;;
  *) printf 'Cancelled; no commit or push was performed.\n'; exit 0 ;;
esac

git commit -m "$commit_message"
git push "$target_url" "HEAD:refs/heads/$target_branch"
printf 'Pushed commit to %s (%s).\n' "$target_url" "$target_branch"
