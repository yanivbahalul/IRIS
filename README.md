<p align="center"><img src="docs/hero.svg" width="100%" alt="IRIS: an iris flower whose five petals are the five checkers. They light up one by one as IRIS scans an email, then it stamps it PHISHING"></p>

<p align="center"><b>Give it an email. It answers SAFE, SUSPICIOUS or PHISHING, with every reason.</b><br>
JavaScript only · Node 22+ · nothing to install to run it locally</p>

```bash
node data/update_lists.js     # download the public lists (once)
node server.js                # the web page: http://localhost:8080, drop an email file on it
node scan.js email.eml        # or scan in the terminal (.eml or a plain .txt file)
```

An example. This is the email, as an inbox shows it:

<p align="center"><img src="docs/screenshots/sample-email.png" width="100%" alt="The sample email: from PayPal Support &lt;support@paypa1-security.xyz&gt;, reply-to a gmail.com address, subject URGENT: your account will be suspended today, asking to verify the password at http://paypal.com.account-verify.xyz/login"></p>

Its file goes to the script, which prints the verdict and every indicator it found, each with the checker that found it
and its points:

<p align="center"><img src="docs/screenshots/terminal-scan.png" width="100%" alt="node scan.js on a phishing email in the terminal: Verdict PHISHING (100/100), then one line per indicator with its checker and points"></p>

## What the assignment asked for (part 1)

| Asked | Where |
|---|---|
| A script: an email file in, a verdict and its indicators out | `node scan.js`, shown above |
| The indicators | [The five checkers](#how-a-scan-works-part-1) |
| Risk scoring | [JUDGE](#how-a-scan-works-part-1) |
| A simple UI to upload an email | [The web page](#the-web-page-part-1) |
| A Gmail add-on | [Gmail add-on](#gmail-add-on) |

Part 2, AWS, has its own table in [On AWS](#on-aws-part-2).

## How a scan works (part 1)

<p align="center"><img src="docs/pipeline.svg" width="100%" alt="email, read, five checkers, judge, verdict"></p>

| | Checker | The assignment's indicator | Asks |
|:---:|---|---|---|
| <img src="docs/checkers/linky.png" width="44" alt="LINKY"> | **LINKY** | Suspicious links: uncommon domains, IP addresses | Where does each link *really* go? |
| <img src="docs/checkers/posty.png" width="44" alt="POSTY"> | **POSTY** | Spoofed sender addresses that look like real ones | Is the sender who the name says? |
| <img src="docs/checkers/wordy.png" width="44" alt="WORDY"> | **WORDY** | Suspicious wording | Is the text pushing you, or asking for a password or card? |
| <img src="docs/checkers/filo.png" width="44" alt="FILO"> | **FILO** | Attachment analysis | Is an attachment a program, a macro or a locked trap? |
| <img src="docs/checkers/memo.png" width="44" alt="MEMO"> | **MEMO** | History of actions | Was this sender caught before? |
| <img src="docs/checkers/judge.png" width="44" alt="JUDGE"> | **JUDGE** | Risk scoring | Adds it all up and decides. |

The five checkers are the five petals of the logo, in the same colors as in the app and the add-on.

**JUDGE:** a CRITICAL finding means PHISHING right away. Otherwise the points add up, plus 10 for each extra checker that agrees:
`0–29` SAFE · `30–49` SUSPICIOUS · `50–100` PHISHING.
Every scan is saved in the history database (SQLite here, RDS on AWS).

## What a person can't see

<p align="center"><img src="docs/tricks.svg" width="100%" alt="what the email shows versus what IRIS sees"></p>

IRIS first undoes the tricks (hidden text, invisible characters, look-alike letters), follows links wrapped inside other
links, and judges a forwarded email by its original sender.
A sender whose own domain passed DKIM/DMARC is not blamed for its own click-trackers, short links or hosted images.

## The web page (part 1)

Drop an email file on the page (`node server.js`, or the CloudFront address on AWS) and see the verdict and every reason.

| Waiting for an email | After the scan |
|---|---|
| ![Waiting for an email file](docs/screenshots/web-waiting.jpg) | ![The verdict and every reason](docs/screenshots/web-result.jpg) |

## Gmail add-on

<table><tr>
<td width="290"><img src="docs/screenshots/gmail-addon.jpg" width="270" alt="The IRIS add-on in Gmail: Connected to AWS, the gauge at 100, PHISHING"></td>
<td>

Open an email and IRIS shows a gauge whose needle swings to the score, the verdict, and why, each reason with the
checker that found it. With no email open, a short guide.

The light on top says where the scan ran: **Connected to AWS** (pulsing green: the IRIS servers, with the live checks
and the history in RDS) or **Offline mode** (grey: the same `src/` code, inside Gmail).

</td></tr></table>

**Install:** `node gmail/build.js`, then paste the three files from `gmail/dist` into a new project at
[script.new](https://script.new) and choose **Deploy → Test deployments → Gmail → Install**.

**Connected to AWS by itself:** at the end of `terraform apply`, Terraform sends the new address to the add-on
(`aws/app/gmail.tf`), with a secret token only the add-on knows. No copying, no pasting.

## No brand names in the code

Who is real and who is a copy is learned from public lists (`data/update_lists.js`): **Phishing.Database**
(~390K phishing domains), **Google CrUX** (the top real sites) and the **Public Suffix List**.

## On AWS (part 2)

Everything is built with Terraform, in `eu-north-1`.

| Part | What it does |
|---|---|
| **CloudFront** | The only door from the internet: HTTPS with a real certificate, no domain needed. |
| **Load balancer** | Accepts only CloudFront. Sends each scan to a healthy server. |
| **2 servers (EC2)** | Run IRIS, one in each data center. If one fails, the other keeps working. |
| **Database (RDS)** | Keeps the history of every scan, so MEMO remembers. |
| **Shared memory (ElastiCache)** | Remembers answers from the internet, so both servers ask only once. |
| **Secrets Manager** | Keeps the passwords. Nothing secret is in the code. |
| **CloudWatch** | Dashboard, logs and email alarms: health, requests, errors, CPU, memory, disk. |
| **S3** | Keeps Terraform's state: its record of what it built. See [Where Terraform keeps its state](#where-terraform-keeps-its-state). |

The servers have no public address. Each part accepts only the part in front of it.

<p align="center"><img src="docs/aws.svg" width="100%" alt="A scan goes from you to CloudFront, the load balancer, server A and the database; the next one goes to server B and the cache. A request straight to the load balancer gets 403."></p>

### What the assignment asked for, and how it is met

| Asked | How IRIS does it |
|---|---|
| **Two EC2 instances behind an Application Load Balancer** | `iris-a` and `iris-b`, one in each availability zone, in private subnets. The load balancer checks `/health` every 10 seconds and stops sending to a server after 2 misses (about 25 seconds). |
| **Amazon RDS to store and retrieve data** | PostgreSQL keeps every scan. MEMO reads a sender's history from it, so what one server learned, the other knows. |
| **Terraform** | `aws/app` is built with one `terraform apply` (about 6 minutes), run by `./iris.sh`. `aws/database` is made ahead of time, as the assignment allows. The state is in S3, so it runs the same from any computer. |
| **AWS features, not self-made** | A managed service for each job: CloudFront, the load balancer, RDS, ElastiCache, Secrets Manager, Session Manager, CloudWatch, SNS. |

**The four aspects**

| | How IRIS does it |
|---|---|
| **Availability** | 2 servers in 2 availability zones, and a load balancer that spans both. If a server stops answering, the other one gets all the traffic. Tested by stopping a server (`./iris.sh stop-a`) while scanning every second: 511 of 516 scans succeeded, and the 5 that failed were in the first 20 seconds. The Gmail add-on keeps working even with AWS down: it scans inside Gmail. |
| **Permissions** | The servers hold no AWS keys. Their IAM role allows only: read the one code file in S3, read their two secrets, send logs and metrics, and Session Manager. No SSH port and no key pair. IMDSv2 is required. |
| **Security** | Only CloudFront is public (HTTPS). The load balancer accepts only CloudFront's addresses and its secret header (anything else gets 403). The servers accept only the load balancer, and the database and cache accept only the servers. Disks, database and secrets are encrypted, and the database connection is TLS, checked against the RDS certificate. AWS creates the database password itself, so it is never in code, Git or Terraform. |
| **Reliability** | systemd restarts IRIS if it crashes. A slow cache (300 ms), a slow live check (2.5 s) or a database that does not answer never stops a scan: it goes on with fewer findings. New code means new servers, started clean. The alarms send email. The whole app was destroyed and rebuilt from zero many times. |

<p align="center"><img src="docs/failover.svg" width="100%" alt="Server A stops: the load balancer sends every scan to server B, CloudWatch shows 1 healthy server and the alarm emails ALARM. A comes back by itself, and the alarm emails OK."></p>

**Monitoring:** one CloudWatch dashboard, `IRIS` (`terraform output -raw dashboard`)

| The assignment asks | Where to see it |
|---|---|
| Are the EC2 instances healthy? | **Healthy servers**, and the alarm `iris-server-down` (fewer than 2 healthy for a minute) |
| How much CPU and system resources? | **Server CPU %**, and **Server memory and disk %** from the CloudWatch agent on each server (EC2 alone reports only CPU) |
| How many requests reach the load balancer? | **Requests and answers**: the request count |
| Are requests succeeding or failing? | The same graph: 2XX, 4XX and 5XX from the servers, plus 5XX the load balancer returned when no server answered. The alarm `iris-5xx` |
| Where are the application logs? | CloudWatch Logs, group `/iris/app`, one stream per server. The last lines are also on the dashboard |

**Performance and ElastiCache**

- **Performance:** the live checks run in parallel and never take more than 2.5 seconds. The **Response time** graph shows how long scans take.
- **ElastiCache:** Redis, shared by both servers, keeps the answers from RDAP and Safe Browsing. The graph **Live checks: from the cache vs asked on the internet** shows how many lookups it saved.

**General**

- **Budget:** the smallest sizes (t3.micro, db.t4g.micro, cache.t3.micro), one NAT gateway, the cheapest CloudFront price class, and everything is destroyed after use.
- **No secrets in Git:** `terraform.tfvars` and the Terraform state are not in Git. The secrets live in Secrets Manager, and the state in a private S3 bucket.
- **Destroy and verify:** `./iris.sh down` removes everything with `terraform destroy`, then asks AWS that nothing is left. See [Run it](#run-it).

### On the AWS console

| Both servers healthy behind the load balancer | The alarms |
|---|---|
| ![Target health](docs/screenshots/aws-target-health.jpg) | ![Alarms](docs/screenshots/aws-alarms.jpg) |
| **Dashboard: servers, requests, CPU, memory, disk** | **Dashboard: the cache and the log of every scan** |
| ![Dashboard](docs/screenshots/aws-dashboard-top.jpg) | ![Logs](docs/screenshots/aws-dashboard-logs.jpg) |

### Run it

One script does everything: `iris.sh` on Mac and Linux, `iris.bat` on Windows (a double click works too).
It needs [Terraform](https://developer.hashicorp.com/terraform/install) and the
[AWS CLI](https://aws.amazon.com/cli/), signed in with `aws configure`.

```bash
./iris.sh
```

It opens a menu: **1** build, **2** remove, **3** check what is still on AWS, **4** stop server A, **5** start it again.
To skip the menu: `./iris.sh up`, `./iris.sh down`, `./iris.sh check`, `./iris.sh stop-a`, `./iris.sh start-a`.

<p align="center"><img src="docs/lifecycle.svg" width="100%" alt="iris.sh up builds every part one by one, iris.sh down removes them, and iris.sh check shows only the database is left, on purpose."></p>

| 1. Build | 3. Check |
|---|---|
| ![iris.sh building](docs/screenshots/iris-build.png) | ![iris.sh checking](docs/screenshots/iris-check.png) |

**1. Build**
- The first time, it asks for your email, for the alarms. The other questions are optional: Enter skips them.
- Then it builds everything by itself (about 10 minutes) prints the site and the dashboard, and opens both in the browser.
- The alarm `iris-server-down` is built with its email off, because the servers are still starting while Terraform builds (it would send ALARM, then OK, for nothing). The script turns the email on in the background as soon as CloudWatch sees both servers healthy, a few minutes later. Running `terraform apply` by hand leaves it off: turn it on with `aws cloudwatch enable-alarm-actions --region eu-north-1 --alarm-names iris-server-down`.
- AWS emails you once: click the link in it, so the alarms reach you.
- The first time, it also creates the S3 bucket for Terraform's state.

**2. Remove**
- Type `yes`, and it removes the app.
- It asks whether to remove the database too.
- Then it shows what is left.
- The S3 bucket with the state stays. It costs almost nothing, and the next build needs it.

**3. Check**
- Shows what is still running on AWS. All zeros: nothing is left.
- After removing only the app, `RDS databases` shows 1. That is the database, kept on purpose.

**4. Stop server A, 5. Start it again**
- To see availability for real: stop server A while scanning, and server B answers every scan.
- It shows what the load balancer sees, until server A is out (or back): `healthy`, then `unused` (about 20 seconds). After a start: `initial` or `unhealthy` while it boots, then `healthy` (under a minute).
- About 2 minutes after the stop, the dashboard shows 1 healthy server and the alarm emails ALARM. After the start, it goes back to OK.
- Right after a build the alarm email may not be on yet (it turns on once CloudWatch sees both servers). If so, `stop-a` checks that both servers are healthy and turns it on first, so the stop always sends the email.

### Where Terraform keeps its state

Terraform keeps a record of everything it built, the *state*. Without it, it does not know what already exists.

| | Where the state was | What happened |
|---|---|---|
| **Before** | A file, `terraform.tfstate`, on the computer that built IRIS | A fresh copy from GitHub did not know the database exists, tried to build it again and stopped with `already exists` |
| **Now** | An S3 bucket, `iris-tfstate-<account id>` | Any copy of the repo, on any computer, sees the same AWS. Download, run `./iris.sh`, done |

- `./iris.sh` creates the bucket itself the first time: private, encrypted, with versions (an older state can be restored) and a lock (two runs never build at once).
- An older `terraform.tfstate` on the computer is moved up to S3 by itself, once.
- The state is not in Git: it holds secrets.
