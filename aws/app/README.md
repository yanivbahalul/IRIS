# aws/app

| File | What it does |
|---|---|
| `cloudfront.tf` | The front door, with HTTPS |
| `alb.tf` | The load balancer: sends each scan to a healthy server |
| `app.tf` | The 2 servers (EC2) |
| `cache.tf` | A memory both servers share (Redis) |
| `network.tf` | The public and private network |
| `security.tf` | Who may talk to whom |
| `monitoring.tf` | Logs, dashboard and alarm emails (CloudWatch) |
| `user_data.sh.tftpl` | Sets up a server when it starts |
| `start.sh` | Starts IRIS on a server |
| `base.tf` | Reads what `../database` built |
| `gmail.tf` | Gives the Gmail add-on the new address |
| `variables.tf` | Settings you can change |
| `outputs.tf` | What is printed at the end |
| `versions.tf` | Versions, and where the Terraform state is kept |
| `.terraform.lock.hcl` | Locks the exact versions |
