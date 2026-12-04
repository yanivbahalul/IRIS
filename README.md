<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo/iris-logo-dark.png">
    <img src="docs/logo/iris-logo-light.png" width="560" alt="IRIS: an iris flower whose five petals are the five checkers, with an eye in the middle">
  </picture>
</p>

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

**With the AWS server (part 2):** the add-on sends the open email to the server at `IRIS_URL`, which adds the live
checks and keeps the history in RDS. The card shows **Connected to AWS** or **Offline mode** (the scan runs in Gmail).

`terraform apply` sets `IRIS_URL` itself. Once: deploy the project as a web app (Deploy → New deployment → Web app,
execute as me, anyone), add a script property `IRIS_TOKEN` with a long random secret, and put the web app URL and the
same secret in `infra/app/terraform.tfvars` as `addon_webhook` and `addon_token`. Without them, set `IRIS_URL` by hand
to the `url` that `terraform apply` prints.

## No brand names in the code

Who is real and who is copied comes from public lists, downloaded by `data/update_lists.js`:
**Phishing.Database** (~390K phishing domains), **Google CrUX** (the top 1M real sites) and the **Public Suffix List**.
The names attackers copy and the risky endings are learned from them. Gmail gets a smaller copy (`gmail/data.js`):
the top 20,000 sites plus the 1,000 leading Israeli ones.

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

The servers have no public address. Each part accepts only the part in front of it.

### Run it

1. In `infra/database`, create `terraform.tfvars` with your email for the alarms.

2. Create the database and the alarm email (ahead of time, the database takes the longest):

   ```bash
   cd infra/database && terraform init && terraform apply
   ```

3. Confirm the email AWS sends you, so the alarms reach you. Once is enough: rebuilding the app keeps it.

4. Create the rest. It prints the URL and the dashboard link, and tells the Gmail add-on the new URL
   (when `infra/app/terraform.tfvars` has `addon_webhook` and `addon_token`, see `infra/app/gmail.tf`):

   ```bash
   cd infra/app && terraform init && terraform apply
   ```

5. At the end, remove everything (app first, then the database):

   ```bash
   cd infra/app && terraform destroy
   ```

   ```bash
   cd infra/database && terraform destroy
   ```

6. Check that nothing that costs money is left. It asks AWS for each kind and exits 1 if something is still there:

   ```bash
   sh infra/check-removed.sh
   ```

   ```
   EC2 servers      0
   NAT gateways     0
   Elastic IPs      0
   Load balancers   0
   ElastiCache      0
   CloudFront       0
   RDS databases    0
   Nothing left.
   ```

   After only the app's destroy, `RDS databases` is 1: the database stays until its own destroy.


## Screenshots

| The web page | JUDGE adds the points |
|---|---|
| ![Scan result](docs/screenshots/web-result.jpg) | ![JUDGE](docs/screenshots/web-judge.jpg) |
| **Both servers healthy behind the load balancer** | **CloudWatch alarms** |
| ![Target health](docs/screenshots/target-health.jpg) | ![Alarms](docs/screenshots/alarms.jpg) |
| **Dashboard: servers, requests, CPU, memory, disk** | **Dashboard: the log of every scan** |
| ![Dashboard](docs/screenshots/dashboard-top.jpg) | ![Logs](docs/screenshots/dashboard-logs.jpg) |

## Tests

```bash
npm test
```

18 tests, with Node's own test runner (no extra packages, no network, no database):

- **Each checker** on the trick it is built for: a link whose text shows another site, a link to an IP address,
  a brand name on a look-alike address with replies to a private mailbox, pressure words and a request for a password,
  a program hidden behind a double ending, a sender caught before.
- **JUDGE**: the thresholds, the bonus when checkers agree, a critical finding, the 0-100 range.
- **Bad input**: an empty file or one that is not an email does not crash and is not called SAFE; a checker that
  crashes does not stop the scan.
- **The web server**, started for real: `/health`, the page, `/scan` for both sample emails, an email over 10 MB, 404.

GitHub Actions (`.github/workflows/ci.yml`) runs on every push: every JS file must parse, the tests (with the public
lists downloaded), the script on `test/phishing.txt`, and `fmt` and `validate` for both Terraform folders.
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
node/cache.js     ElastiCache or memory    infra/app/start.sh  starts IRIS on a server
infra/database    VPC + RDS (made first)   infra/app           everything else (AWS)
```

**Add a checker:** a new class in `src/checkers/` that extends `Checker` and writes `check(mail)`,
add the file to `src/files.json`, and add it to `buildScanner()` in `src/scanner.js`.

**Limits:** a locked file can't be opened, so only the signs around it count. Text inside pictures and QR codes is not
read. Word lists cover English and Hebrew; the other checks work in any language.
