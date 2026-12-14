#!/usr/bin/env bash
# IRIS on AWS, everything in one script, for Mac and Linux.
#   ./iris.sh          a menu: build, remove, check, stop or start server A
#   ./iris.sh up       asks for the settings, builds everything with Terraform, waits for the servers, prints the address
#   ./iris.sh down     removes everything, then checks that nothing is left
#   ./iris.sh check    asks AWS what is still running
#   ./iris.sh stop-a   stops server A, to see server B take all the traffic
#   ./iris.sh start-a  starts it again
set -uo pipefail
cd "$(dirname "$0")" || exit 1

if [ -t 1 ]; then
  G=$'\e[32m' C=$'\e[36m' Y=$'\e[33m' R=$'\e[31m' D=$'\e[2m' B=$'\e[1m' N=$'\e[0m'
else
  G='' C='' Y='' R='' D='' B='' N=''
fi
REGION=eu-north-1
# the settings live in Secrets Manager: every computer reads them from there, and you can edit them in the AWS console.
# No settings file on this computer. iris/settings: the alarm email and the Gmail add-on (read only by Terraform);
# iris/google_key: the Safe Browsing key (read by the servers).
SETTINGS_ID=iris/settings
GOOGLE_ID=iris/google_key

ok()   { printf '  %s[+]%s %s\n' "$G" "$N" "$1"; }
info() { printf '  %s[*]%s %s\n' "$C" "$N" "$1"; }
warn() { printf '  %s[!]%s %s\n' "$Y" "$N" "$1"; }
die()  { printf '  %s[x]%s %s\n\n' "$R" "$N" "$1"; exit 1; }
step() { printf '\n  %s%s>> %s%s\n\n' "$B" "$C" "$1" "$N"; }

type_out() {
  local s=$1 i
  printf '%s' "$C"
  for ((i = 0; i < ${#s}; i++)); do printf '%s' "${s:i:1}"; sleep 0.015; done
  printf '%s\n' "$N"
}

banner() {
  clear 2>/dev/null
  echo
  local l
  for l in \
    '   ██  ██████   ██  ███████' \
    '   ██  ██   ██  ██  ██     ' \
    '   ██  ██████   ██  ███████' \
    '   ██  ██   ██  ██       ██' \
    '   ██  ██   ██  ██  ███████'; do
    printf '%s%s%s\n' "$G" "$l" "$N"
    sleep 0.04
  done
  echo
  type_out "   spots what a person can't see  ·  on AWS"
  printf '%s   ─────────────────────────────────────────────────%s\n\n' "$D" "$N"
}

# a secret from Secrets Manager ("" if it is not set)
secret() { aws secretsmanager get-secret-value --region $REGION --secret-id "$1" --query SecretString --output text 2>/dev/null || true; }
# saves a secret; an empty value removes it
secret_put() {
  if [ -z "$2" ]; then
    aws secretsmanager delete-secret --region $REGION --secret-id "$1" --force-delete-without-recovery >/dev/null 2>&1 || true
  elif aws secretsmanager describe-secret --region $REGION --secret-id "$1" >/dev/null 2>&1; then
    aws secretsmanager put-secret-value --region $REGION --secret-id "$1" --secret-string "$2" >/dev/null || die "Could not save $1"
  else
    aws secretsmanager create-secret --region $REGION --name "$1" --secret-string "$2" >/dev/null || die "Could not save $1"
  fi
}
# one field of a JSON text ("" if it is missing)
field() { node -e 'try { process.stdout.write(String(JSON.parse(process.argv[1])[process.argv[2]] || "")) } catch {}' "$1" "$2"; }
# where the settings were before Secrets Manager; read once, to move them over
old_param() { aws ssm get-parameter --region $REGION --name "/iris/$1" --with-decryption --query Parameter.Value --output text 2>/dev/null || true; }

ask() {
  local ans
  if [ -n "$2" ]; then read -r -p "  $1 ${D}[$2]${N}: " ans; else read -r -p "  $1: " ans; fi
  printf '%s' "${ans:-$2}"
}
ask_secret() {
  local ans hint=''
  [ -n "$2" ] && hint=" ${D}[saved, Enter keeps it]${N}"
  read -r -s -p "  $1$hint: " ans
  echo >&2
  printf '%s' "${ans:-$2}"
}
said() { [ -n "$1" ] && printf '%s' "$2" || printf '%snot set%s' "$D" "$N"; }

# Terraform's memory of what it built lives in S3, so any copy of the repo, on any computer, sees the same AWS
state_bucket() {
  local account
  account=$(aws sts get-caller-identity --query Account --output text) || die "Could not read the AWS account"
  BUCKET="iris-tfstate-$account"
  if aws s3api head-bucket --bucket "$BUCKET" >/dev/null 2>&1; then
    ok "Terraform state in s3://$BUCKET"
    return
  fi
  info "Creating s3://$BUCKET for the Terraform state (private, encrypted, versioned)"
  aws s3api create-bucket --bucket "$BUCKET" --region $REGION \
    --create-bucket-configuration LocationConstraint=$REGION >/dev/null || die "Could not create the bucket $BUCKET"
  aws s3api put-public-access-block --bucket "$BUCKET" --public-access-block-configuration \
    BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true || die "Could not lock the bucket"
  aws s3api put-bucket-versioning --bucket "$BUCKET" --versioning-configuration Status=Enabled || die "Could not turn on versioning"
  ok "Terraform state in s3://$BUCKET"
}

tf_init() {
  local dir="aws/$1" mode=-reconfigure
  # a state file from before the move to S3: copy it up once; if S3 already has one, the file is old, set it aside
  if [ -s "$dir/terraform.tfstate" ]; then
    if aws s3api head-object --bucket "$BUCKET" --key "$1/terraform.tfstate" >/dev/null 2>&1; then
      mv "$dir/terraform.tfstate" "$dir/terraform.tfstate.old"
      warn "S3 already has the state of $dir: the local file was renamed terraform.tfstate.old"
    else
      info "Moving the state of $dir from this computer to S3"
      mode='-migrate-state -force-copy'
    fi
  fi
  # shellcheck disable=SC2086
  terraform -chdir="$dir" init -input=false $mode -backend-config="bucket=$BUCKET" || die "terraform init failed in $dir"
  [ -f "$dir/terraform.tfstate" ] && mv "$dir/terraform.tfstate" "$dir/terraform.tfstate.moved-to-s3"
  return 0
}

checks() {
  command -v terraform >/dev/null || die "Terraform is not installed: https://developer.hashicorp.com/terraform/install"
  ok "Terraform $(terraform version | head -1 | cut -d' ' -f2)"
  command -v aws >/dev/null || die "The AWS CLI is not installed: https://aws.amazon.com/cli/"
  command -v node >/dev/null || die "Node.js is not installed: https://nodejs.org"
  aws sts get-caller-identity >/dev/null 2>&1 || die "Not signed in to AWS. Run: aws configure"
  ok "Signed in to AWS"
  ok "Region $REGION"
}

settings() {
  local saved moved=''
  saved=$(secret $SETTINGS_ID)
  EMAIL=$(field "$saved" alarm_email)
  HOOK=$(field "$saved" addon_webhook)
  TOKEN=$(field "$saved" addon_token)
  SB=$(secret $GOOGLE_ID)
  if [ -z "$saved" ]; then
    EMAIL=$(old_param alarm_email)
    if [ -n "$EMAIL" ]; then
      moved=yes
      SB=$(old_param safe_browsing_key) HOOK=$(old_param addon_webhook) TOKEN=$(old_param addon_token)
    fi
  fi

  step "Settings  (Secrets Manager, $SETTINGS_ID and $GOOGLE_ID)"
  if [ -n "$EMAIL" ]; then
    printf '  Alarm email       %s\n' "$EMAIL"
    printf '  Safe Browsing     %s\n' "$(said "$SB" saved)"
    printf '  Gmail add-on      %s\n\n' "$(said "$HOOK" connected)"
    local a
    read -r -p "  ${B}Enter${N} builds with these, ${B}e${N} edits them: " a
    if [ "$a" != e ] && [ "$a" != E ]; then
      [ -n "$moved" ] && save_settings
      return 0
    fi
    echo
  fi

  while :; do
    EMAIL=$(ask "Email for the alarms" "$EMAIL")
    case $EMAIL in *@*.*) break ;; *) warn "That is not an email address" ;; esac
  done
  printf '\n  %sOptional, Enter skips:%s\n' "$D" "$N"
  SB=$(ask_secret "Google Safe Browsing API key" "$SB")
  HOOK=$(ask "Gmail add-on web app URL" "$HOOK")
  if [ -n "$HOOK" ]; then TOKEN=$(ask_secret "Gmail add-on IRIS_TOKEN" "$TOKEN"); else TOKEN=''; fi

  save_settings
}

save_settings() {
  secret_put $SETTINGS_ID "$(node -e 'process.stdout.write(JSON.stringify({ alarm_email: process.argv[1], addon_webhook: process.argv[2], addon_token: process.argv[3] }))' "$EMAIL" "$HOOK" "$TOKEN")"
  secret_put $GOOGLE_ID "$SB"
  # the settings used to be in Parameter Store: once they are in Secrets Manager, the old copies go
  aws ssm delete-parameters --region $REGION --names /iris/alarm_email /iris/safe_browsing_key /iris/addon_webhook /iris/addon_token >/dev/null 2>&1 || true
  echo
  ok "Saved in Secrets Manager, for any computer. Edit them there in the AWS console."
  local a
  read -r -p "  ${B}Enter${N} builds IRIS on AWS, Ctrl+C stops: " a
}

wait_ready() {
  local t0=$SECONDS spin='|/-\' i=0
  while [ "$(curl -s -o /dev/null -m 5 -w '%{http_code}' "$1/health")" != 200 ]; do
    if [ $((SECONDS - t0)) -gt 600 ]; then
      printf '\r'
      warn "No answer after 10 minutes: check EC2 > Target Groups in the console"
      return
    fi
    printf '\r  %s[%s]%s waiting for the servers to answer... %ds ' "$C" "${spin:i++%4:1}" "$N" $((SECONDS - t0))
    sleep 2
  done
  printf '\r%60s\r' ''
  ok "The servers answer ($((SECONDS - t0))s)"
}

email_confirmed() {
  local topic status
  topic=$(terraform -chdir=aws/database output -raw alarms_topic_arn 2>/dev/null) || return
  status=$(aws sns list-subscriptions-by-topic --region $REGION --topic-arn "$topic" \
    --query "Subscriptions[?Endpoint=='$EMAIL'].SubscriptionArn | [0]" --output text 2>/dev/null)
  case $status in
    PendingConfirmation) warn "Confirm the email AWS sent to $EMAIL, so the alarms reach you" ;;
    arn:*) ok "Alarms go to $EMAIL" ;;
  esac
}

up() {
  checks
  state_bucket
  settings
  local t0=$SECONDS

  step "1/2  Network, database and alarm email  (aws/database)"
  tf_init database
  terraform -chdir=aws/database apply -input=false -auto-approve || die "Building aws/database failed (above)"

  step "2/2  Servers, load balancer, CloudFront, cache and monitoring  (aws/app)"
  # the servers download the code from GitHub, at the commit that is on main right now
  TF_VAR_app_commit=$(git ls-remote https://github.com/yanivbahalul/IRIS refs/heads/main | cut -f1)
  [ ${#TF_VAR_app_commit} = 40 ] || die "Could not read the latest commit from GitHub"
  export TF_VAR_app_commit
  ok "The servers will run commit ${TF_VAR_app_commit:0:7} from GitHub"
  if [ -n "$(git status --porcelain 2>/dev/null)" ] || [ "$(git rev-parse HEAD 2>/dev/null)" != "$TF_VAR_app_commit" ]; then
    warn "This folder has changes that are not on GitHub: push them first, or the servers will not have them"
  fi
  tf_init app
  terraform -chdir=aws/app apply -input=false -auto-approve || die "Building aws/app failed (above)"

  local url dash
  url=$(terraform -chdir=aws/app output -raw url)
  dash=$(terraform -chdir=aws/app output -raw dashboard)
  step "Checking"
  wait_ready "$url"
  email_confirmed
  ok "A server that stops or runs again emails you within seconds (EventBridge)"

  local m=$(((SECONDS - t0) / 60)) s=$(((SECONDS - t0) % 60))
  printf '\n  %s══════════════════════════════════════════════════════════════%s\n' "$G" "$N"
  printf '   %sIRIS is up%s  %s(%dm %02ds)%s\n\n' "$B$G" "$N" "$D" "$m" "$s" "$N"
  printf '   Site        %s\n' "$url"
  printf '   Dashboard   %s\n' "$dash"
  printf '   Remove      ./iris.sh down\n'
  printf '  %s══════════════════════════════════════════════════════════════%s\n\n' "$G" "$N"
  browse "$url" "$dash"
}

# opens the addresses in the browser: open on Mac, xdg-open on Linux
browse() {
  local u
  for u in "$@"; do
    if [ "$(uname)" = Darwin ]; then open "$u"
    elif command -v xdg-open >/dev/null; then xdg-open "$u" >/dev/null 2>&1
    else return 0; fi
  done
  ok "Opened the site and the dashboard in the browser"
  echo
}

down() {
  checks
  state_bucket
  echo
  local a
  read -r -p "  Remove IRIS from AWS? Type ${B}yes${N}: " a
  [ "$a" = yes ] || die "Stopped. Nothing was removed."

  step "1/2  The app  (aws/app)"
  tf_init app
  terraform -chdir=aws/app destroy -input=false -auto-approve || die "Removing aws/app failed (above)"

  echo
  read -r -p "  Remove the database too? It holds the scan history and the confirmed alarm email. [y/N]: " a
  if [ "$a" = y ] || [ "$a" = Y ]; then
    step "2/2  The database  (aws/database)"
    tf_init database
    terraform -chdir=aws/database destroy -input=false -auto-approve || die "Removing aws/database failed (above)"
  fi
  check
}

# asks AWS for each kind of resource that costs money; exit code 1 if something besides the database is left
LEFT=0 DB_LEFT=0
row() {
  local label=$1 n
  shift
  n=$("$@" --output text 2>/dev/null) || n='?'
  if [ "$n" = 0 ]; then
    printf '  %s%-16s%s %s0%s\n' "$D" "$label" "$N" "$G" "$N"
  elif [ "$label" = "RDS databases" ]; then
    printf '  %-16s %s%s%s  %s(kept until you remove the database too)%s\n' "$label" "$Y" "$n" "$N" "$D" "$N"
    DB_LEFT=1
  else
    printf '  %-16s %s%s%s\n' "$label" "$R" "$n" "$N"
    LEFT=1
  fi
}
check() {
  step "What is still on AWS"
  row "EC2 servers"    aws ec2 describe-instances --region $REGION --filters Name=instance-state-name,Values=pending,running,stopping,stopped --query 'length(Reservations[].Instances[])'
  row "NAT gateways"   aws ec2 describe-nat-gateways --region $REGION --filter Name=state,Values=pending,available --query 'length(NatGateways)'
  row "Elastic IPs"    aws ec2 describe-addresses --region $REGION --query 'length(Addresses)'
  row "Load balancers" aws elbv2 describe-load-balancers --region $REGION --query 'length(LoadBalancers)'
  row "ElastiCache"    aws elasticache describe-cache-clusters --region $REGION --query 'length(CacheClusters)'
  row "CloudFront"     aws cloudfront list-distributions --query 'length(not_null(DistributionList.Items, `[]`))'
  row "RDS databases"  aws rds describe-db-instances --region $REGION --query 'length(DBInstances)'
  echo
  if [ $LEFT = 1 ]; then
    warn "Something is still running (in red above)"
    echo
    exit 1
  elif [ $DB_LEFT = 1 ]; then
    ok "The app is gone. Only the database is left."
  else
    ok "Nothing is left on AWS."
  fi
  echo
}

# stops or starts server A, then shows what the load balancer sees until it is out (stop) or back (start)
server_a() {
  local id tg st last='' i
  id=$(aws ec2 describe-instances --region $REGION --filters Name=tag:Name,Values=iris-a \
    Name=instance-state-name,Values=pending,running,stopping,stopped \
    --query 'Reservations[0].Instances[0].InstanceId' --output text 2>/dev/null)
  case $id in i-*) ;; *) die "Server A is not on AWS. Build IRIS first (1)." ;; esac
  tg=$(aws elbv2 describe-target-groups --region $REGION --names iris-app \
    --query 'TargetGroups[0].TargetGroupArn' --output text 2>/dev/null) || die "The load balancer is not on AWS. Build IRIS first (1)."
  if [ "$1" = stop ]; then
    step "Stopping server A  ($id)"
    aws ec2 stop-instances --region $REGION --instance-ids "$id" >/dev/null || die "AWS did not stop it (above)"
    ok "Server A is stopping. Server B answers every scan."
  else
    step "Starting server A  ($id)"
    aws ec2 start-instances --region $REGION --instance-ids "$id" >/dev/null || die "AWS did not start it (above)"
    ok "Server A is starting. IRIS starts by itself with it."
  fi
  info "What the load balancer sees (Ctrl+C stops watching, the server is not affected):"
  for i in $(seq 60); do
    st=$(aws elbv2 describe-target-health --region $REGION --target-group-arn "$tg" \
      --query "TargetHealthDescriptions[?Target.Id=='$id'].TargetHealth.State | [0]" --output text 2>/dev/null)
    [ "$st" != "$last" ] && printf '      %s  server A: %s%s%s\n' "$(date +%T)" "$B" "$st" "$N" && last=$st
    if [ "$1" = stop ]; then case $st in unused | None) break ;; esac; else [ "$st" = healthy ] && break; fi
    sleep 5
  done
  echo
  if [ "$1" = stop ]; then
    ok "Server A is out. Every scan goes to server B."
    info "In a few seconds: an email says server A is stopping (EventBridge)"
    info "In about 2 minutes: the dashboard shows 1 healthy server"
    info "To bring it back: ${B}./iris.sh start-a${N}  (or 5 in the menu)"
  else
    ok "Server A is back, and the load balancer sends it scans again."
    info "In a few seconds: an email says server A is running (EventBridge)"
    info "In about 2 minutes: the dashboard shows 2 healthy servers again"
  fi
  echo
}

menu() {
  printf '   %s1%s  Build IRIS on AWS\n' "$B$G" "$N"
  printf '   %s2%s  Remove it\n' "$B$G" "$N"
  printf '   %s3%s  Check what is still on AWS\n' "$B$G" "$N"
  printf '   %s4%s  Stop server A  %s(server B takes all the traffic)%s\n' "$B$G" "$N" "$D" "$N"
  printf '   %s5%s  Start server A again\n\n' "$B$G" "$N"
  local c
  read -r -p "  Choose 1-5: " c
  echo
  case $c in 1) up ;; 2) down ;; 3) checks && check ;; 4) server_a stop ;; 5) server_a start ;; *) die "Nothing chosen." ;; esac
}

case ${1:-menu} in
  menu) banner; menu ;;
  up) banner; up ;;
  down) banner; down ;;
  check) banner; checks && check ;;
  stop-a) banner; server_a stop ;;
  start-a) banner; server_a start ;;
  *) echo "Usage: ./iris.sh [up | down | check | stop-a | start-a]"; exit 1 ;;
esac
