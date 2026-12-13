@echo off
rem IRIS on AWS, everything in one script, for Windows (Mac and Linux: iris.sh).
rem   iris.bat          a menu: build, remove, check, stop or start server A
rem   iris.bat up       asks for the settings, builds everything with Terraform, waits for the servers, prints the address
rem   iris.bat down     removes everything, then checks that nothing is left
rem   iris.bat check    asks AWS what is still running
rem   iris.bat stop-a   stops server A, to see server B take all the traffic
rem   iris.bat start-a  starts it again
rem opened with a double click: run the menu, then keep the window open to read the result
if "%~1"=="" (call "%~f0" menu & echo( & pause & exit /b)
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"

for /f %%a in ('echo prompt $E ^| cmd') do set "E=%%a"
set "G=%E%[32m" & set "C=%E%[36m" & set "Y=%E%[33m" & set "R=%E%[31m" & set "D=%E%[2m" & set "B=%E%[1m" & set "N=%E%[0m"
set "REGION=eu-north-1"
rem the settings live in Parameter Store (AWS Systems Manager), under /iris: every computer reads them from there,
rem and you can edit them in the AWS console. No settings file on this computer.
set "PARAMS=/iris"

call :banner
set "MODE=%~1"
if /i "%MODE%"=="menu" (
  echo    %B%%G%1%N%  Build IRIS on AWS
  echo    %B%%G%2%N%  Remove it
  echo    %B%%G%3%N%  Check what is still on AWS
  echo    %B%%G%4%N%  Stop server A  %D%^(server B takes all the traffic^)%N%
  echo    %B%%G%5%N%  Start server A again
  echo(
  set "A="
  set /p "A=  Choose 1-5: "
  if "!A!"=="1" set "MODE=up"
  if "!A!"=="2" set "MODE=down"
  if "!A!"=="3" set "MODE=check"
  if "!A!"=="4" set "MODE=stop-a"
  if "!A!"=="5" set "MODE=start-a"
  echo(
)
if /i "%MODE%"=="up" goto up
if /i "%MODE%"=="down" goto down
if /i "%MODE%"=="check" goto check_only
if /i "%MODE%"=="stop-a" (set "ACT=stop" & goto server_a)
if /i "%MODE%"=="start-a" (set "ACT=start" & goto server_a)
echo Usage: iris.bat [up ^| down ^| check ^| stop-a ^| start-a]
exit /b 1

rem ================================================================ build
:up
call :checks || exit /b 1
call :state_bucket || exit /b 1

call :param alarm_email & set "EMAIL=!V!"
call :param safe_browsing_key & set "SB=!V!"
call :param addon_webhook & set "HOOK=!V!"
call :param addon_token & set "TOKEN=!V!"

echo(
echo   %B%%C%^>^> Settings  (Parameter Store, %PARAMS%)%N%
echo(
if not defined EMAIL goto edit
echo   Alarm email       !EMAIL!
if defined SB (echo   Safe Browsing     saved) else (echo   Safe Browsing     %D%not set%N%)
if defined HOOK (echo   Gmail add-on      connected) else (echo   Gmail add-on      %D%not set%N%)
echo(
set "A="
set /p "A=  %B%Enter%N% builds with these, %B%e%N% edits them: "
if /i not "!A!"=="e" goto build
echo(

:edit
set "A="
if defined EMAIL (set /p "A=  Email for the alarms %D%[!EMAIL!]%N%: ") else (set /p "A=  Email for the alarms: ")
if defined A set "EMAIL=!A!"
echo %EMAIL%| findstr /r "^[^@ ][^@ ]*@[^@ ][^@ ]*\.[^@ ][^@ ]*$" >nul || (echo   %Y%[^^!]%N% That is not an email address& goto edit)
echo(
echo   %D%Optional, Enter skips:%N%
call :secret "Google Safe Browsing API key" SB
set "A="
if defined HOOK (set /p "A=  Gmail add-on web app URL %D%[!HOOK!]%N%: ") else (set /p "A=  Gmail add-on web app URL: ")
if defined A set "HOOK=!A!"
if defined HOOK (call :secret "Gmail add-on IRIS_TOKEN" TOKEN) else (set "TOKEN=")

call :param_put alarm_email EMAIL String || exit /b 1
call :param_put safe_browsing_key SB SecureString || exit /b 1
call :param_put addon_webhook HOOK String || exit /b 1
call :param_put addon_token TOKEN SecureString || exit /b 1
echo(
echo   %G%[+]%N% Saved in Parameter Store (%PARAMS%), for any computer. Edit them there in the AWS console.
set /p "A=  %B%Enter%N% builds IRIS on AWS (about 10 minutes), Ctrl+C stops: "

:build
echo(
echo   %B%%C%^>^> 1/2  Network, database and alarm email  (aws/database)%N%
echo(
call :init database || exit /b 1
terraform -chdir=aws/database apply -input=false -auto-approve || (call :fail "Building aws/database failed (above)" & exit /b 1)

echo(
echo   %B%%C%^>^> 2/2  Servers, load balancer, CloudFront, cache and monitoring  (aws/app)%N%
echo(
call :init app || exit /b 1
rem the add-on gets the new address below, with curl (the Terraform step for it is written for Mac and Linux)
terraform -chdir=aws/app apply -input=false -auto-approve -var "addon_notify=false" || (call :fail "Building aws/app failed (above)" & exit /b 1)

for /f "usebackq delims=" %%u in (`terraform -chdir^=aws/app output -raw url`) do set "URL=%%u"
for /f "usebackq delims=" %%u in (`terraform -chdir^=aws/app output -raw dashboard`) do set "DASH=%%u"

echo(
echo   %B%%C%^>^> Checking%N%
echo(
if not defined HOOK goto wait_start
curl -sL -m 60 --data-urlencode "url=%URL%" --data-urlencode "token=%TOKEN%" "%HOOK%" | findstr /c:"IRIS_URL updated" >nul && (
  echo   %G%[+]%N% Gmail add-on: IRIS_URL is now %URL%
) || (
  echo   %Y%[^^!]%N% The Gmail add-on did not take the new address. Set IRIS_URL by hand: %URL%
)

:wait_start
set /a TRIES=0
<nul set /p "=  %C%[*]%N% waiting for the servers to answer "
:wait
set "CODE="
for /f %%c in ('curl -s -o nul -m 5 -w "%%{http_code}" "%URL%/health"') do set "CODE=%%c"
if "!CODE!"=="200" goto ready
set /a TRIES+=1
if !TRIES! geq 120 goto noanswer
<nul set /p "=."
timeout /t 3 /nobreak >nul
goto wait
:noanswer
echo(
echo   %Y%[^^!]%N% No answer after 10 minutes: check EC2 ^> Target Groups in the console
goto email
:ready
echo(
echo   %G%[+]%N% The servers answer

:email
set "TOPIC="
for /f "usebackq delims=" %%t in (`terraform -chdir^=aws/database output -raw alarms_topic_arn`) do set "TOPIC=%%t"
if not defined TOPIC goto done
aws sns list-subscriptions-by-topic --region %REGION% --topic-arn "%TOPIC%" --output text 2>nul | findstr /c:"%EMAIL%" | findstr /c:"PendingConfirmation" >nul && (
  echo   %Y%[^^!]%N% Confirm the email AWS sent to %EMAIL%, so the alarms reach you
) || (
  echo   %G%[+]%N% Alarms go to %EMAIL%
)

echo   %G%[+]%N% A server that stops or runs again emails you within seconds ^(EventBridge^)

:done
echo(
echo   %G%══════════════════════════════════════════════════════════════%N%
echo    %B%%G%IRIS is up%N%
echo(
echo    Site        !URL!
echo    Dashboard   !DASH!
echo    Remove      iris.bat down
echo   %G%══════════════════════════════════════════════════════════════%N%
echo(
start "" "!URL!"
start "" "!DASH!"
echo   %G%[+]%N% Opened the site and the dashboard in the browser
echo(
exit /b 0

rem ================================================================ remove
:down
call :checks || exit /b 1
call :state_bucket || exit /b 1
echo(
set "A="
set /p "A=  Remove IRIS from AWS? Type %B%yes%N%: "
if not "!A!"=="yes" (call :fail "Stopped. Nothing was removed." & exit /b 1)

echo(
echo   %B%%C%^>^> 1/2  The app  (aws/app)%N%
echo(
call :init app || exit /b 1
terraform -chdir=aws/app destroy -input=false -auto-approve -var "addon_notify=false" || (call :fail "Removing aws/app failed (above)" & exit /b 1)

echo(
set "A="
set /p "A=  Remove the database too? It holds the scan history and the confirmed alarm email. [y/N]: "
if /i not "!A!"=="y" goto check
echo(
echo   %B%%C%^>^> 2/2  The database  (aws/database)%N%
echo(
call :init database || exit /b 1
terraform -chdir=aws/database destroy -input=false -auto-approve || (call :fail "Removing aws/database failed (above)" & exit /b 1)
goto check

:check_only
call :checks || exit /b 1

rem ================================================================ check
rem asks AWS for each kind of resource that costs money; exit code 1 if something besides the database is left
:check
echo(
echo   %B%%C%^>^> What is still on AWS%N%
echo(
set "LEFT=0" & set "DB_LEFT=0"
set "L=EC2 servers"    & call :row ec2 describe-instances --region %REGION% --filters "Name=instance-state-name,Values=pending,running,stopping,stopped" --query "length(Reservations[].Instances[])"
set "L=NAT gateways"   & call :row ec2 describe-nat-gateways --region %REGION% --filter "Name=state,Values=pending,available" --query "length(NatGateways)"
set "L=Elastic IPs"    & call :row ec2 describe-addresses --region %REGION% --query "length(Addresses)"
set "L=Load balancers" & call :row elbv2 describe-load-balancers --region %REGION% --query "length(LoadBalancers)"
set "L=ElastiCache"    & call :row elasticache describe-cache-clusters --region %REGION% --query "length(CacheClusters)"
set "L=CloudFront"     & call :row cloudfront list-distributions --query "length(not_null(DistributionList.Items, `[]`))"
set "L=RDS databases"  & call :row rds describe-db-instances --region %REGION% --query "length(DBInstances)"
echo(
if "!LEFT!"=="1" (
  echo   %Y%[^^!]%N% Something is still running ^(in red above^)
  echo(
  exit /b 1
)
if "!DB_LEFT!"=="1" (echo   %G%[+]%N% The app is gone. Only the database is left.) else (echo   %G%[+]%N% Nothing is left on AWS.)
echo(
exit /b 0

rem ================================================================ stop or start server A
rem then shows what the load balancer sees, until it is out (stop) or back (start)
:server_a
set "ID="
for /f %%i in ('aws ec2 describe-instances --region %REGION% --filters "Name=tag:Name,Values=iris-a" "Name=instance-state-name,Values=pending,running,stopping,stopped" --query "Reservations[0].Instances[0].InstanceId" --output text 2^>nul') do set "ID=%%i"
if not "!ID:~0,2!"=="i-" (call :fail "Server A is not on AWS. Build IRIS first (1)." & exit /b 1)
set "TG="
for /f %%t in ('aws elbv2 describe-target-groups --region %REGION% --names iris-app --query "TargetGroups[0].TargetGroupArn" --output text 2^>nul') do set "TG=%%t"
if not "!TG:~0,4!"=="arn:" (call :fail "The load balancer is not on AWS. Build IRIS first (1)." & exit /b 1)
echo(
if "!ACT!"=="stop" (echo   %B%%C%^>^> Stopping server A  ^(!ID!^)%N%) else (echo   %B%%C%^>^> Starting server A  ^(!ID!^)%N%)
echo(
aws ec2 !ACT!-instances --region %REGION% --instance-ids !ID! >nul || (call :fail "AWS did not !ACT! it (above)" & exit /b 1)
if "!ACT!"=="stop" (echo   %G%[+]%N% Server A is stopping. Server B answers every scan.) else (echo   %G%[+]%N% Server A is starting. IRIS starts by itself with it.)
echo   %C%[*]%N% What the load balancer sees ^(Ctrl+C stops watching, the server is not affected^):
set "LAST="
for /l %%n in (1,1,60) do (
  set "ST=None"
  for /f %%s in ('aws elbv2 describe-target-health --region %REGION% --target-group-arn !TG! --query "TargetHealthDescriptions[?Target.Id=='!ID!'].TargetHealth.State" --output text 2^>nul') do set "ST=%%s"
  if not "!ST!"=="!LAST!" (
    echo       !TIME:~0,8!  server A: %B%!ST!%N%
    set "LAST=!ST!"
  )
  if "!ACT!"=="stop" if "!ST!"=="unused" goto server_a_done
  if "!ACT!"=="stop" if "!ST!"=="None" goto server_a_done
  if "!ACT!"=="start" if "!ST!"=="healthy" goto server_a_done
  timeout /t 5 /nobreak >nul
)
:server_a_done
echo(
if "!ACT!"=="stop" (
  echo   %G%[+]%N% Server A is out. Every scan goes to server B.
  echo   %C%[*]%N% In a few seconds: an email says server A is stopping ^(EventBridge^)
  echo   %C%[*]%N% In about 2 minutes: the dashboard shows 1 healthy server
  echo   %C%[*]%N% To bring it back: %B%iris.bat start-a%N%  ^(or 5 in the menu^)
) else (
  echo   %G%[+]%N% Server A is back, and the load balancer sends it scans again.
  echo   %C%[*]%N% In a few seconds: an email says server A is running ^(EventBridge^)
  echo   %C%[*]%N% In about 2 minutes: the dashboard shows 2 healthy servers again
)
echo(
exit /b 0

rem ================================================================ helpers
:banner
cls
echo(
echo %G%   ██  ██████   ██  ███████%N%
echo %G%   ██  ██   ██  ██  ██     %N%
echo %G%   ██  ██████   ██  ███████%N%
echo %G%   ██  ██   ██  ██       ██%N%
echo %G%   ██  ██   ██  ██  ███████%N%
echo(
echo %C%   spots what a person can't see  ·  on AWS%N%
echo %D%   ─────────────────────────────────────────────────%N%
echo(
exit /b 0

:checks
where terraform >nul 2>&1 || (call :fail "Terraform is not installed: https://developer.hashicorp.com/terraform/install" & exit /b 1)
for /f "tokens=2" %%v in ('terraform version') do (set "TFV=%%v" & goto tfv)
:tfv
echo   %G%[+]%N% Terraform !TFV!
where aws >nul 2>&1 || (call :fail "The AWS CLI is not installed: https://aws.amazon.com/cli/" & exit /b 1)
aws sts get-caller-identity >nul 2>&1 || (call :fail "Not signed in to AWS. Run: aws configure" & exit /b 1)
echo   %G%[+]%N% Signed in to AWS
echo   %G%[+]%N% Region %REGION%
exit /b 0

rem Terraform's memory of what it built lives in S3, so any copy of the repo, on any computer, sees the same AWS
:state_bucket
set "ACCOUNT="
for /f "usebackq delims=" %%a in (`aws sts get-caller-identity --query Account --output text`) do set "ACCOUNT=%%a"
if not defined ACCOUNT (call :fail "Could not read the AWS account" & exit /b 1)
set "BUCKET=iris-tfstate-!ACCOUNT!"
aws s3api head-bucket --bucket "!BUCKET!" >nul 2>&1 && (echo   %G%[+]%N% Terraform state in s3://!BUCKET!& exit /b 0)
echo   %C%[*]%N% Creating s3://!BUCKET! for the Terraform state (private, encrypted, versioned)
aws s3api create-bucket --bucket "!BUCKET!" --region %REGION% --create-bucket-configuration LocationConstraint=%REGION% >nul || (call :fail "Could not create the bucket !BUCKET!" & exit /b 1)
aws s3api put-public-access-block --bucket "!BUCKET!" --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true || (call :fail "Could not lock the bucket" & exit /b 1)
aws s3api put-bucket-versioning --bucket "!BUCKET!" --versioning-configuration Status=Enabled || (call :fail "Could not turn on versioning" & exit /b 1)
echo   %G%[+]%N% Terraform state in s3://!BUCKET!
exit /b 0

rem a state file from before the move to S3: copied up once; if S3 already has one, the file is old and set aside
:init
set "TFMODE=-reconfigure"
set "SIZE=0"
if exist "aws\%1\terraform.tfstate" for %%f in ("aws\%1\terraform.tfstate") do set "SIZE=%%~zf"
if not "!SIZE!"=="0" (
  aws s3api head-object --bucket "!BUCKET!" --key "%1/terraform.tfstate" >nul 2>&1 && (
    move /y "aws\%1\terraform.tfstate" "aws\%1\terraform.tfstate.old" >nul
    echo   %Y%[^^!]%N% S3 already has the state of aws/%1: the local file was renamed terraform.tfstate.old
  ) || (
    echo   %C%[*]%N% Moving the state of aws/%1 from this computer to S3
    set "TFMODE=-migrate-state -force-copy"
  )
)
terraform -chdir=aws/%1 init -input=false !TFMODE! -backend-config="bucket=!BUCKET!" || (call :fail "terraform init failed in aws/%1" & exit /b 1)
if exist "aws\%1\terraform.tfstate" move /y "aws\%1\terraform.tfstate" "aws\%1\terraform.tfstate.moved-to-s3" >nul
exit /b 0

rem a setting from Parameter Store, into V ("" if it is not set)
:param
set "V="
for /f "usebackq delims=" %%v in (`aws ssm get-parameter --region %REGION% --name "%PARAMS%/%~1" --with-decryption --query Parameter.Value --output text 2^>nul`) do set "V=%%v"
exit /b 0

rem saves a setting: its name, the variable that holds it, its type; an empty value removes it
:param_put
if defined %2 (
  aws ssm put-parameter --region %REGION% --name "%PARAMS%/%~1" --value "!%2!" --type %3 --overwrite >nul || (call :fail "Could not save %PARAMS%/%~1" & exit /b 1)
) else (
  aws ssm delete-parameter --region %REGION% --name "%PARAMS%/%~1" >nul 2>&1
)
exit /b 0

rem asks without showing what is typed; Enter keeps the saved value
:secret
set "S="
if defined %2 (<nul set /p "=  %~1 %D%[saved, Enter keeps it]%N%: ") else (<nul set /p "=  %~1: ")
for /f "usebackq delims=" %%s in (`powershell -NoProfile -Command "$s = Read-Host -AsSecureString; [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))"`) do set "S=%%s"
if defined S set "%2=!S!"
exit /b 0

rem one line of the check: the label is in L, the arguments are the aws command
:row
set "CNT=?"
for /f "delims=" %%n in ('aws %* --output text 2^>nul') do set "CNT=%%n"
set "PAD=!L!                "
set "PAD=!PAD:~0,16!"
if "!CNT!"=="0" (echo   %D%!PAD!%N% %G%0%N%& exit /b 0)
if "!L!"=="RDS databases" (echo   !PAD! %Y%!CNT!%N%  %D%^(kept until you remove the database too^)%N%& set "DB_LEFT=1"& exit /b 0)
echo   !PAD! %R%!CNT!%N%
set "LEFT=1"
exit /b 0

:fail
echo   %R%[x]%N% %~1
echo(
exit /b 0
