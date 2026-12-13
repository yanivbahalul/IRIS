#!/bin/bash
# Starts IRIS on an AWS server. The secrets are read here with the server's IAM role:
# they live only in the memory of the running process, never in a file or in Git.
set -euo pipefail
cd /opt/iris

secret() { aws secretsmanager get-secret-value --region "$AWS_REGION" --secret-id "$1" --query SecretString --output text; }

db=$(secret "$DB_SECRET_ARN")
DB_USER=$(jq -r .username <<<"$db")
DB_PASSWORD=$(jq -r .password <<<"$db")
export DB_USER DB_PASSWORD

# the Google key is in Parameter Store; no key means IRIS runs without Safe Browsing (RDAP needs no key)
SAFE_BROWSING_KEY=$(aws ssm get-parameter --region "$AWS_REGION" --name "$SB_PARAM" --with-decryption --query Parameter.Value --output text 2>/dev/null || true)
export SAFE_BROWSING_KEY

exec node server.js
