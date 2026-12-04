<p align="center"><img src="docs/hero.svg" width="100%" alt="IRIS scans an email and stamps it PHISHING"></p>

<p align="center"><b>Give it an email. It answers SAFE, SUSPICIOUS or PHISHING, with every reason.</b><br>
JavaScript only · Node 22+ · nothing to install to run it locally</p>

```bash
node data/update_lists.js     # download the public lists (once)
node server.js                # the web page: http://localhost:8080
node scan.js email.eml        # or scan in the terminal (.eml or a plain .txt file)
```

## How a scan works

<p align="center"><img src="docs/pipeline.svg" width="100%" alt="email, read, five checkers, judge, verdict"></p>

| Checker | Asks |
|---|---|
| **LINKY** | Where does each link *really* go? |
| **POSTY** | Is the sender who the name says? |
| **WORDY** | Is the text pushing you, or asking for a password or card? |
| **FILO** | Is an attachment a program, a macro or a locked trap? |
| **MEMO** | Was this sender caught before? |

**JUDGE:** a CRITICAL finding means PHISHING right away. Otherwise the points add up, plus 10 for each extra checker that agrees:
`0–29` SAFE · `30–49` SUSPICIOUS · `50–100` PHISHING.
Every scan is saved in the history database (SQLite here, RDS on AWS).

## What a person can't see

<p align="center"><img src="docs/tricks.svg" width="100%" alt="what the email shows versus what IRIS sees"></p>

IRIS first undoes the tricks (hidden text, invisible characters, look-alike letters), follows links wrapped inside other
links, and judges a forwarded email by its original sender.
A sender whose own domain passed DKIM/DMARC is not blamed for its own click-trackers, short links or hosted images.

## Gmail add-on

Open an email and IRIS shows a gauge whose needle swings to the score, the verdict, and why. With no email open, a short guide in English. The same `src/` code runs inside Gmail.

```bash
node gmail/build.js        # writes gmail/dist: Code.gs, Lists.gs, appsscript.json
```

1. [script.new](https://script.new) → a new Apps Script project.
2. Paste `Code.gs` into the editor's Code.gs, add a script file **Lists** and paste `Lists.gs`.
3. Project settings → **Show "appsscript.json"**, then paste `appsscript.json` over it. Save.
4. **Deploy → Test deployments → Gmail → Install**, then allow access the first time you open the add-on.

Open any email in Gmail and click the IRIS icon on the right.

**With the AWS server (part 2):** in Project settings → Script properties add `IRIS_URL` = the `url` that
`terraform apply` prints. The add-on then sends the open email to the server, which adds the live checks and keeps the
history in RDS; the card says where it was scanned. If the server is off or does not answer, the scan runs in Gmail.

## No brand names in the code

Who is real and who is copied comes from public lists, downloaded by `data/update_lists.js`:
**Phishing.Database** (~390K phishing domains), **Google CrUX** (the top 1M real sites) and the **Public Suffix List**.
The names attackers copy and the risky endings are learned from them. Gmail gets a smaller copy (`gmail/data.js`):
the top 20,000 sites plus the 1,000 leading Israeli ones.

## On AWS (part 2)

Terraform in two folders, in `eu-north-1`:

- **`infra/database`, made before the demo** (the assignment allows it, RDS takes the longest): the VPC and
  **RDS PostgreSQL**, which keeps the scan history (MEMO). AWS creates the password and keeps it in Secrets Manager.
- **`infra/app`, made during the demo**, everything else:
  - **Network:** in each of 2 data centers a public subnet (load balancer, NAT gateway) and a private subnet for a
    server. The servers have no public address; they go out through the NAT gateway, nothing comes in that way.
  - **Load balancer (ALB):** HTTPS on 443 (HTTP redirects to it). It checks `/health` on each server every 10 seconds
    and stops sending to a server after 2 missed checks.
  - **2 EC2 servers**, one per data center, run `server.js`. At boot each one downloads the code from a private S3
    bucket, installs Node and its two packages, fetches today's public lists and starts IRIS (`deploy/start.sh`).
  - **Live checks** (server only): how new a link's domain is (RDAP) and, if a key is set, whether Google Safe
    Browsing lists the link. Without a key that check is skipped. A service that does not answer within 2.5 seconds
    is skipped too.
  - **ElastiCache (Redis):** the answers of the live checks, shared by both servers, so a domain or link is asked on
    the internet once, not once per server and email.
  - **Secrets Manager** holds the database password (from `infra/database`) and the optional Safe Browsing key. The servers
    read them with their IAM role when IRIS starts; they are not in the code or in Git.
  - **Security groups:** internet → ALB (443) → servers (8080) → database (5432) and cache (6379), nothing else.
    No SSH port: a shell is opened from the console with Session Manager.
  - **CloudWatch:** every log line from both servers (`/iris/app`), numbers counted from them (scans, phishing,
    errors, live answers from the cache), a dashboard (healthy servers, requests, 2xx/4xx/5xx, response time, CPU,
    memory and disk, database, cache), and alarms by email when a server is down or the servers answer with errors.
    Memory and disk come from the CloudWatch agent on each server (EC2 itself only reports CPU).

```bash
cd infra/database && terraform init && terraform apply     # before the demo
cd ../app
# fill in infra/app/terraform.tfvars: your email (+ a Safe Browsing key, optional). Git ignores this file
terraform init && terraform apply                           # during the demo; prints the URL and the dashboard
# AWS then emails you once: confirm it, or the alarms are not sent
terraform destroy && cd ../database && terraform destroy    # at the end: app first, then the database
```

The certificate is self-signed (no domain), so the browser warns once. The Terraform state holds the certificate
key and the Safe Browsing key; it stays on your machine and Git ignores it.

## Screenshots

| The web page | JUDGE adds the points |
|---|---|
| ![Scan result](docs/screenshots/web-result.jpg) | ![JUDGE](docs/screenshots/web-judge.jpg) |
| **Both servers healthy behind the load balancer** | **CloudWatch alarms** |
| ![Target health](docs/screenshots/target-health.jpg) | ![Alarms](docs/screenshots/alarms.jpg) |
| **Dashboard: servers, requests, CPU, memory, disk** | **Dashboard: the log of every scan** |
| ![Dashboard](docs/screenshots/dashboard-top.jpg) | ![Logs](docs/screenshots/dashboard-logs.jpg) |

## Tests

GitHub Actions (`.github/workflows/ci.yml`) runs on every push: every JS file must parse, `test/phishing.txt` must
come out PHISHING and `test/safe.txt` SAFE, and both Terraform folders must pass `fmt` and `validate`.
No AWS access is needed.

## The code

```
server.js         web page + scan API      src/judge.js      points → verdict
scan.js           scan in the terminal     src/scanner.js    runs one scan
src/config.js     all points and words     src/addresses.js  domains + public lists
src/email.js      read the email (MIME)    src/text.js       undo text tricks
src/html.js       read HTML like a person  src/checkers/     the five checkers
node/iris.js      Node: lists + SQLite     gmail/            the add-on
node/live.js      live checks (AWS)        node/pg-history.js  history in RDS (AWS)
node/cache.js     ElastiCache or memory    deploy/start.sh     starts IRIS on a server
infra/database    VPC + RDS (before demo)  infra/app           everything else (demo)
```

**Add a checker:** a new class in `src/checkers/` that extends `Checker` and writes `check(mail)`,
add the file to `src/files.json`, and add it to `buildScanner()` in `src/scanner.js`.

**Limits:** a locked file can't be opened, so only the signs around it count. Text inside pictures and QR codes is not
read. Word lists cover English and Hebrew; the other checks work in any language.
