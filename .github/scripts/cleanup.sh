#!/usr/bin/env bash
# Deletes what GitHub Actions keeps for this repository once it is older than 48 hours:
# finished workflow runs (with their logs), artifacts and caches. The release "apk" and the published
# site are not touched. Needs GH_TOKEN with actions: write and GH_REPO (owner/repo).
set -uo pipefail
cutoff=$(date -u -d '48 hours ago' +%s)
old() { [ "$(date -u -d "$1" +%s)" -lt "$cutoff" ]; }
n=0
while read -r id created; do
  [ -n "$id" ] && old "$created" && gh api -X DELETE "repos/$GH_REPO/actions/runs/$id" >/dev/null 2>&1 && n=$((n+1))
done < <(gh api --paginate "repos/$GH_REPO/actions/runs?status=completed&per_page=100" --jq '.workflow_runs[] | "\(.id) \(.created_at)"')
echo "Workflow runs deleted: $n"
n=0
while read -r id created; do
  [ -n "$id" ] && old "$created" && gh api -X DELETE "repos/$GH_REPO/actions/artifacts/$id" >/dev/null 2>&1 && n=$((n+1))
done < <(gh api --paginate "repos/$GH_REPO/actions/artifacts?per_page=100" --jq '.artifacts[] | "\(.id) \(.created_at)"')
echo "Artifacts deleted: $n"
n=0
while read -r id created; do
  [ -n "$id" ] && old "$created" && gh api -X DELETE "repos/$GH_REPO/actions/caches/$id" >/dev/null 2>&1 && n=$((n+1))
done < <(gh api --paginate "repos/$GH_REPO/actions/caches?per_page=100" --jq '.actions_caches[] | "\(.id) \(.created_at)"')
echo "Caches deleted: $n"
exit 0
