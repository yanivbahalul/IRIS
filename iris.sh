#!/usr/bin/env bash
# IRIS on AWS, everything in one script, for Mac and Linux.
#   ./iris.sh          a menu: build, remove, status, and servers (stop, start, make sick, heal)
#   ./iris.sh up       asks for the settings, builds everything with Terraform, waits for the servers, prints the address
#   ./iris.sh down     removes everything, then checks that nothing is left
#   ./iris.sh status   shows what IRIS has on AWS and the state of each part
#   ./iris.sh stop a   stops server A (or b, or both), to see the other one take all the traffic
#   ./iris.sh start a  starts it again (a, b or both)
#   ./iris.sh sick a   stops IRIS on server A but leaves the machine running, so the load balancer marks it unhealthy
#   ./iris.sh heal a   starts IRIS on it again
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

# the logo draws itself once. Every later time the menu comes back, the screen is not cleared and redrawn:
# the logo is written over itself in place and only what is below it changes, so nothing flickers
banner() {
  local l again=0
  if [ -n "${BANNER_SHOWN:-}" ] && [ -t 1 ]; then again=1; printf '\e[H'; else clear 2>/dev/null; fi
  BANNER_SHOWN=1
  echo
  for l in \
    '   ██  ██████   ██  ███████' \
    '   ██  ██   ██  ██  ██     ' \
    '   ██  ██████   ██  ███████' \
    '   ██  ██   ██  ██       ██' \
    '   ██  ██   ██  ██  ███████'; do
    printf '%s%s%s\n' "$G" "$l" "$N"
    [ $again = 1 ] || sleep 0.04
  done
  echo
  if [ $again = 1 ]; then printf '%s   spots what a person can%st see  ·  on AWS%s\n' "$C" "'" "$N"
  else type_out "   spots what a person can't see  ·  on AWS"; fi
  printf '%s   ─────────────────────────────────────────────────%s\n\n' "$D" "$N"
  if [ $again = 1 ]; then printf '\e[J'; fi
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
  info "Creating s3://$BUCKET for the Terraform state: private, encrypted, versioned"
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

  step "Settings in Secrets Manager: $SETTINGS_ID and $GOOGLE_ID"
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
  ok "The servers answer"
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

  step "1/2  Network, database and alarm email · aws/database"
  tf_init database
  terraform -chdir=aws/database apply -input=false -auto-approve || die "Building aws/database failed: the error is above"

  step "2/2  Servers, load balancer, CloudFront, cache and monitoring · aws/app"
  # the servers download the code from GitHub, at the commit that is on main right now
  TF_VAR_app_commit=$(git ls-remote https://github.com/yanivbahalul/IRIS refs/heads/main | cut -f1)
  [ ${#TF_VAR_app_commit} = 40 ] || die "Could not read the latest commit from GitHub"
  export TF_VAR_app_commit
  ok "The servers will run commit ${TF_VAR_app_commit:0:7} from GitHub"
  if [ -n "$(git status --porcelain 2>/dev/null)" ] || [ "$(git rev-parse HEAD 2>/dev/null)" != "$TF_VAR_app_commit" ]; then
    warn "This folder has changes that are not on GitHub: push them first, or the servers will not have them"
  fi
  tf_init app
  terraform -chdir=aws/app apply -input=false -auto-approve || die "Building aws/app failed: the error is above"

  local url dash
  url=$(terraform -chdir=aws/app output -raw url)
  dash=$(terraform -chdir=aws/app output -raw dashboard)
  step "Checking"
  wait_ready "$url"
  email_confirmed
  ok "A server that stops or runs again emails you within seconds, a sick one within 2 minutes"

  printf '\n  %s══════════════════════════════════════════════════════════════%s\n' "$G" "$N"
  printf '   %sIRIS is up%s\n\n' "$B$G" "$N"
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

  step "1/2  The app · aws/app"
  tf_init app
  terraform -chdir=aws/app destroy -input=false -auto-approve || die "Removing aws/app failed: the error is above"

  echo
  read -r -p "  Remove the database too? It holds the scan history and the confirmed alarm email. [y/N]: " a
  if [ "$a" = y ] || [ "$a" = Y ]; then
    step "2/2  The database · aws/database"
    tf_init database
    terraform -chdir=aws/database destroy -input=false -auto-approve || die "Removing aws/database failed: the error is above"
  fi
  check
}

# asks AWS for each kind of resource that costs money; exit code 1 if something besides the database is left
LEFT=0 DB_LEFT=0 UP=0 BAD=0
row() {
  local label=$1 n
  shift
  n=$("$@" --output text 2>/dev/null) || n='?'
  if [ "$n" = 0 ]; then
    printf '  %s%-16s%s %s0%s\n' "$D" "$label" "$N" "$G" "$N"
  elif [ $UP = 1 ]; then
    printf '  %-16s %s%s%s\n' "$label" "$G" "$n" "$N"
  elif [ "$label" = "RDS databases" ]; then
    printf '  %-16s %s%s%s\n' "$label" "$Y" "$n" "$N"
    DB_LEFT=1
  else
    printf '  %-16s %s%s%s\n' "$label" "$R" "$n" "$N"
    LEFT=1
  fi
}

# one line under a row: a name and its states, each green when it works, yellow on the way, red when not
sub() {
  local what=$1 state col line good
  shift
  line="  $D   └ $what$N"
  for state in "$@"; do
    col=$R good=0
    case $state in
      running | healthy | available | active | Deployed | answers*) col=$G good=1 ;;
      pending | stopping | stopped | initial | draining | creating | modifying | provisioning | InProgress | backing-up | rebooting | unused | starting) col=$Y ;;
    esac
    [ $good = 1 ] || BAD=1
    line="$line ${D}·${N} $col$state$N"
  done
  printf '%s\n' "$line"
}

# one line under "Elastic IPs" for each address: what it belongs to, and in which data center
ip_owners() {
  local eni type desc az what
  for eni in $(aws ec2 describe-addresses --region $REGION --query 'Addresses[].[NetworkInterfaceId || `none`]' --output text 2>/dev/null); do
    if [ "$eni" = none ]; then
      printf '  %s   └ %snot attached to anything, still paid for%s\n' "$D" "$R" "$N"
      continue
    fi
    IFS=$'\t' read -r type desc az < <(aws ec2 describe-network-interfaces --region $REGION --network-interface-ids "$eni" \
      --query 'NetworkInterfaces[0].[InterfaceType,Description,AvailabilityZone]' --output text 2>/dev/null)
    case "$type:$desc" in
      nat_gateway:*) what="NAT gateway" ;;
      *:ELB*) what="load balancer" ;;
      *) what=${desc:-$eni} ;;
    esac
    printf '  %s   └ %s · %s%s\n' "$D" "$what" "$az" "$N"
  done
}

# what IRIS has on AWS right now, and the state of each part
check() {
  local tg name state id lb url
  UP=0 BAD=0 LEFT=0 DB_LEFT=0
  lb=$(aws elbv2 describe-load-balancers --region $REGION --names iris --query 'LoadBalancers[0].State.Code' --output text 2>/dev/null)
  case $lb in active | provisioning) UP=1 ;; esac
  tg=$(aws elbv2 describe-target-groups --region $REGION --names iris-app --query 'TargetGroups[0].TargetGroupArn' --output text 2>/dev/null)
  step "Resource status"

  row "EC2 servers" aws ec2 describe-instances --region $REGION --filters Name=instance-state-name,Values=pending,running,stopping,stopped --query 'length(Reservations[].Instances[])'
  while IFS=$'\t' read -r name state id; do
    [ -n "$id" ] || continue
    if [ "$state" = running ] && [ -n "$tg" ] && [ "$tg" != None ]; then
      sub "server $(echo "${name#iris-}" | tr ab AB)" "$state" "$(aws elbv2 describe-target-health --region $REGION --target-group-arn "$tg" \
        --query "TargetHealthDescriptions[?Target.Id=='$id'].TargetHealth.State | [0]" --output text 2>/dev/null)"
    else
      sub "server $(echo "${name#iris-}" | tr ab AB)" "$state"
    fi
  done < <(aws ec2 describe-instances --region $REGION --filters Name=instance-state-name,Values=pending,running,stopping,stopped \
    --query 'sort_by(Reservations[].Instances[], &Tags[?Key==`Name`]|[0].Value)[].[Tags[?Key==`Name`]|[0].Value,State.Name,InstanceId]' --output text 2>/dev/null)

  row "NAT gateways" aws ec2 describe-nat-gateways --region $REGION --filter Name=state,Values=pending,available --query 'length(NatGateways)'
  while read -r state; do [ -n "$state" ] && sub "NAT gateway" "$state"; done < <(aws ec2 describe-nat-gateways --region $REGION \
    --filter Name=state,Values=pending,available --query 'NatGateways[].State' --output text 2>/dev/null | tr '\t' '\n')

  row "Elastic IPs" aws ec2 describe-addresses --region $REGION --query 'length(Addresses)'
  ip_owners

  row "Load balancers" aws elbv2 describe-load-balancers --region $REGION --query 'length(LoadBalancers)'
  [ $UP = 1 ] && sub "load balancer" "$lb"

  row "ElastiCache" aws elasticache describe-cache-clusters --region $REGION --query 'length(CacheClusters)'
  while read -r state; do [ -n "$state" ] && sub "cache" "$state"; done < <(aws elasticache describe-cache-clusters --region $REGION \
    --query 'CacheClusters[].CacheClusterStatus' --output text 2>/dev/null | tr '\t' '\n')

  row "CloudFront" aws cloudfront list-distributions --query 'length(not_null(DistributionList.Items, `[]`))'
  while read -r state; do [ -n "$state" ] && sub "CloudFront" "$state"; done < <(aws cloudfront list-distributions \
    --query 'not_null(DistributionList.Items, `[]`)[].Status' --output text 2>/dev/null | tr '\t' '\n')

  row "RDS databases" aws rds describe-db-instances --region $REGION --query 'length(DBInstances)'
  while read -r state; do [ -n "$state" ] && sub "database" "$state"; done < <(aws rds describe-db-instances --region $REGION \
    --query 'DBInstances[].DBInstanceStatus' --output text 2>/dev/null | tr '\t' '\n')

  if [ $UP = 1 ]; then
    url=$(terraform -chdir=aws/app output -raw url 2>/dev/null)
    if [ -n "$url" ]; then
      printf '  %-16s\n' "The site"
      [ "$(curl -s -o /dev/null -m 10 -w '%{http_code}' "$url/health")" = 200 ] && sub "$url" "answers" || sub "$url" "no answer"
    fi
  fi
  echo

  if [ $UP = 1 ]; then
    if [ $BAD = 1 ]; then warn "IRIS is up, but not every part is: the yellow and red lines above"
    else ok "IRIS is up, and every part works."; fi
  elif [ $LEFT = 1 ]; then
    warn "Something is still running: the red lines above"
    echo
    exit 1
  elif [ $DB_LEFT = 1 ]; then
    ok "The app is gone. Only the database is left."
  else
    ok "Nothing is left on AWS."
  fi
  echo
}

# stops or starts server A, B or both, then shows what the load balancer sees until they are out (stop) or back (start)
servers() {
  local act=$1 which=$2 n ids='' names='' keep='' id tg st i done_all
  case $which in a) names=A ;; b) names=B ;; both) names='A B' ;; *) die "Choose a, b or both." ;; esac
  for n in $names; do
    id=$(aws ec2 describe-instances --region $REGION --filters "Name=tag:Name,Values=iris-$(echo $n | tr AB ab)" \
      Name=instance-state-name,Values=pending,running,stopping,stopped \
      --query 'Reservations[0].Instances[0].InstanceId' --output text 2>/dev/null)
    case $id in i-*) ;; *) die "Server $n is not on AWS. Build IRIS first: 1 in the menu." ;; esac
    st=$(aws ec2 describe-instances --region $REGION --instance-ids "$id" --query 'Reservations[0].Instances[0].State.Name' --output text 2>/dev/null)
    case $act:$st in
      start:running | start:pending) ok "Server $n is already running." ;;
      stop:stopped | stop:stopping) ok "Server $n is already stopped." ;;
      *) ids="$ids $id" keep="$keep $n" ;;
    esac
  done
  [ -n "$ids" ] || { echo; return 0; }
  names=${keep# }
  [ "$which" = both ] && [ "$names" != "A B" ] && which=$(echo "$names" | tr AB ab)
  # stopping one server while the other is already down leaves none
  local other others_up
  if [ "$act" = stop ] && [ "$which" != both ]; then
    other=$(echo "$which" | tr ab ba)
    others_up=$(aws ec2 describe-instances --region $REGION --filters "Name=tag:Name,Values=iris-$other" \
      Name=instance-state-name,Values=pending,running --query 'length(Reservations[].Instances[])' --output text 2>/dev/null)
    [ "$others_up" = 0 ] && which=last
  fi
  tg=$(aws elbv2 describe-target-groups --region $REGION --names iris-app \
    --query 'TargetGroups[0].TargetGroupArn' --output text 2>/dev/null) || die "The load balancer is not on AWS. Build IRIS first: 1 in the menu."
  local label="server $names"; [ "$which" = both ] && label="both servers"
  if [ "$act" = stop ]; then
    step "Stopping $label  (${ids# })"
    aws ec2 stop-instances --region $REGION --instance-ids $ids >/dev/null || die "AWS did not stop it: the error is above"
    case $which in
      a) ok "Server A is stopping. Server B answers every scan." ;;
      b) ok "Server B is stopping. Server A answers every scan." ;;
      both) warn "Both servers are stopping. No server is left: the site answers 503 until one is back." ;;
      last) warn "Server $names is stopping, and the other one is already down. No server is left: the site answers 503." ;;
    esac
  else
    step "Starting $label  (${ids# })"
    aws ec2 start-instances --region $REGION --instance-ids $ids >/dev/null || die "AWS did not start it: the error is above"
    ok "Starting. IRIS starts by itself on each server."
  fi
  info "What the load balancer sees. Ctrl+C leaves, the servers keep going:"
  local k last_1='' last_2=''
  for i in $(seq 60); do
    done_all=1 k=0
    for id in $ids; do
      k=$((k + 1))
      st=$(aws elbv2 describe-target-health --region $REGION --target-group-arn "$tg" \
        --query "TargetHealthDescriptions[?Target.Id=='$id'].TargetHealth.State | [0]" --output text 2>/dev/null)
      n=$(aws ec2 describe-instances --region $REGION --instance-ids "$id" --query "Reservations[0].Instances[0].Tags[?Key=='Name'].Value | [0]" --output text 2>/dev/null)
      if [ "$st" != "$(eval echo "\$last_$k")" ]; then
        printf '      %s  server %s: %s%s%s\n' "$(date +%T)" "$(echo "${n#iris-}" | tr ab AB)" "$B" "$st" "$N"
        eval "last_$k=\$st"
      fi
      if [ "$act" = stop ]; then case $st in unused | None) ;; *) done_all=0 ;; esac; else [ "$st" = healthy ] || done_all=0; fi
    done
    [ $done_all = 1 ] && break
    sleep 5
  done
  echo
  if [ "$act" = stop ]; then
    case $which in
      a) ok "Server A is out. Every scan goes to server B." ;;
      b) ok "Server B is out. Every scan goes to server A." ;;
      both | last) warn "No server is left. The load balancer has no one to send scans to: the site answers 503." ;;
    esac
    info "In a few seconds: an email for each stopped server, from EventBridge"
    local healthy="1 healthy server" back=$which
    case $which in both | last) healthy="0 healthy servers" ;; esac
    [ "$which" = last ] && back=both
    info "In about 2 minutes: the dashboard shows $healthy"
    info "To bring it back: Servers in the menu, or ${B}./iris.sh start $back${N}"
  else
    ok "Back. The load balancer sends scans to $label again."
    info "In a few seconds: an email for each server that runs again, from EventBridge"
    info "In about 2 minutes: the dashboard shows 2 healthy servers again"
  fi
  echo
}

# makes a server sick, or heals it: IRIS stops or starts on the machine, the machine itself keeps running
illness() {
  local act=$1 which=$2 n names ids='' keep='' id st tg i k cid res left count label last_1='' last_2='' done_all cmd
  case $which in a) names=A ;; b) names=B ;; both) names='A B' ;; *) die "Choose a, b or both." ;; esac
  tg=$(aws elbv2 describe-target-groups --region $REGION --names iris-app \
    --query 'TargetGroups[0].TargetGroupArn' --output text 2>/dev/null) || die "The load balancer is not on AWS. Build IRIS first: 1 in the menu."
  for n in $names; do
    id=$(aws ec2 describe-instances --region $REGION --filters "Name=tag:Name,Values=iris-$(echo $n | tr AB ab)" \
      Name=instance-state-name,Values=running --query 'Reservations[0].Instances[0].InstanceId' --output text 2>/dev/null)
    case $id in i-*) ;; *) warn "Server $n is not running. Start it first: Servers in the menu."; continue ;; esac
    st=$(aws elbv2 describe-target-health --region $REGION --target-group-arn "$tg" \
      --query "TargetHealthDescriptions[?Target.Id=='$id'].TargetHealth.State | [0]" --output text 2>/dev/null)
    case $act:$st in
      sick:unhealthy) ok "Server $n is already sick." ;;
      heal:healthy) ok "Server $n is already healthy." ;;
      *) ids="$ids $id" keep="$keep $n" ;;
    esac
  done
  [ -n "$ids" ] || { echo; return 0; }
  names=${keep# }
  [ "$which" = both ] && [ "$names" != "A B" ] && which=$(echo "$names" | tr AB ab)
  label="server $names"; [ "$which" = both ] && label="both servers"
  if [ "$act" = sick ]; then cmd='systemctl stop iris'; step "Making $label sick  (${ids# })"
  else cmd='systemctl start iris'; step "Healing $label  (${ids# })"; fi
  cid=$(aws ssm send-command --region $REGION --instance-ids $ids --document-name AWS-RunShellScript \
    --parameters "commands=$cmd" --query Command.CommandId --output text) || die "AWS could not reach the server: the error is above"
  for i in $(seq 30); do
    res=$(aws ssm list-command-invocations --region $REGION --command-id "$cid" --query 'CommandInvocations[].Status' --output text 2>/dev/null)
    case $res in
      '' | *Pending* | *InProgress* | *Delayed*) sleep 2 ;;
      *Success*Success* | Success) break ;;
      *) die "The command did not work on the server: $res" ;;
    esac
  done
  case $res in *Success*) ;; *) die "The server did not answer in time. Is the SSM agent running on it?" ;; esac
  if [ "$act" = sick ]; then ok "IRIS is stopped on $label. The machine still runs."
  else ok "IRIS is starting again on $label."; fi
  info "What the load balancer sees. Ctrl+C leaves, the servers keep going:"
  for i in $(seq 60); do
    done_all=1 k=0
    for id in $ids; do
      k=$((k + 1))
      st=$(aws elbv2 describe-target-health --region $REGION --target-group-arn "$tg" \
        --query "TargetHealthDescriptions[?Target.Id=='$id'].TargetHealth.State | [0]" --output text 2>/dev/null)
      n=$(aws ec2 describe-instances --region $REGION --instance-ids "$id" --query "Reservations[0].Instances[0].Tags[?Key=='Name'].Value | [0]" --output text 2>/dev/null)
      if [ "$st" != "$(eval echo "\$last_$k")" ]; then
        printf '      %s  server %s: %s%s%s\n' "$(date +%T)" "$(echo "${n#iris-}" | tr ab AB)" "$B" "$st" "$N"
        eval "last_$k=\$st"
      fi
      if [ "$act" = sick ]; then [ "$st" = unhealthy ] || done_all=0; else [ "$st" = healthy ] || done_all=0; fi
    done
    [ $done_all = 1 ] && break
    sleep 5
  done
  echo
  left=$(aws elbv2 describe-target-health --region $REGION --target-group-arn "$tg" \
    --query "length(TargetHealthDescriptions[?TargetHealth.State=='healthy'])" --output text 2>/dev/null)
  count=$(set -- $ids; echo $#)
  if [ "$act" = sick ]; then
    case $left in
      0) warn "No healthy server is left. Every scan fails until a server is healed." ;;
      *) ok "The load balancer stopped sending scans to the sick server. The healthy one answers every scan." ;;
    esac
    info "The machine still runs, so EventBridge stays quiet. An email comes from the iris-unhealthy alarm in CloudWatch"
    info "In about 2 minutes: the email, and the dashboard shows the orange line at $count"
    info "To heal it: Servers in the menu, or ${B}./iris.sh heal $which${N}"
  else
    ok "Healthy again. The load balancer sends scans to $label."
    info "In about 2 minutes: an OK email, and the dashboard shows the orange line back at 0"
  fi
  echo
}

# asks which server: a, b or both, until one of them is typed
pick() {
  local w
  while true; do
    read -r -p "  Which server? a, b or both, -1 for back: " w || exit 1
    case $w in a | A) echo a ;; b | B) echo b ;; both | BOTH | Both) echo both ;; -1) echo >&2; return 1 ;; *) continue ;; esac
    echo >&2
    return 0
  done
}

# the servers submenu: stop, start, make sick, heal. Returns 1 on Back, so the main menu skips its pause
servers_menu() {
  local c w
  while true; do
    banner
    printf '   %sServers%s\n\n' "$B" "$N"
    printf '   %s1%s  Stop a server\n' "$B$G" "$N"
    printf '   %s2%s  Start a server again\n' "$B$G" "$N"
    printf '   %s3%s  Make a server sick\n' "$B$G" "$N"
    printf '   %s4%s  Heal a server\n' "$B$G" "$N"
    printf '   %s0%s  Back\n\n' "$B$G" "$N"
    read -r -p "  Choose 0-4: " c || exit 0
    echo
    case $c in
      1) w=$(pick) || continue; (servers stop "$w"); return 0 ;;
      2) w=$(pick) || continue; (servers start "$w"); return 0 ;;
      3) w=$(pick) || continue; (illness sick "$w"); return 0 ;;
      4) w=$(pick) || continue; (illness heal "$w"); return 0 ;;
      0 | -1 | q | Q) return 1 ;;
    esac
  done
}

# the menu comes back after every choice; each choice runs on its own, so an error returns here
menu() {
  local c
  trap 'echo; echo; exit 0' INT   # Ctrl+C, anywhere: leave the script
  while true; do
    banner
    printf '   %s1%s  Build IRIS on AWS\n' "$B$G" "$N"
    printf '   %s2%s  Remove it\n' "$B$G" "$N"
    printf '   %s3%s  Resource status\n' "$B$G" "$N"
    printf '   %s4%s  Servers\n' "$B$G" "$N"
    printf '   %s0%s  Exit\n\n' "$B$G" "$N"
    read -r -p "  Choose 0-4: " c || exit 0
    echo
    case $c in
      1) (up) ;;
      2) (down) ;;
      3) (checks && check) ;;
      4) servers_menu || continue ;;
      0 | q | Q) exit 0 ;;
      *) continue ;;
    esac
    echo
    read -r -p "  Enter returns to the menu: " _ || exit 0
  done
}

case ${1:-menu} in
  menu) menu ;;
  up) banner; up ;;
  down) banner; down ;;
  status | check) banner; checks && check ;;
  stop | start) banner; servers "$1" "${2:-}" ;;
  stop-a | stop-b) banner; servers stop "${1#stop-}" ;;
  start-a | start-b) banner; servers start "${1#start-}" ;;
  sick | heal) banner; illness "$1" "${2:-}" ;;
  *) echo "Usage: ./iris.sh [up | down | status | stop a|b|both | start a|b|both | sick a|b|both | heal a|b|both]"; exit 1 ;;
esac
