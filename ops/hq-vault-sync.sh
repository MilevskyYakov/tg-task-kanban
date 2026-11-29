#!/bin/sh
# Pull the read-only Vault clone for Tasca HQ (markdown only, sparse checkout).
set -eu
cd /opt/tg-task-kanban/hq-vault
export GIT_SSH_COMMAND="ssh -i /root/.ssh/gerda_hq_readonly -o IdentitiesOnly=yes -o BatchMode=yes"
git fetch -q --depth 1 origin main
git reset -q --hard FETCH_HEAD
chmod -R o+rX .
