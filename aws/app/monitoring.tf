# CloudWatch: the servers' logs, numbers counted from them, a dashboard, and alarms that email you.

resource "aws_cloudwatch_log_group" "app" {
  name              = "/iris/app"
  retention_in_days = 7
}

# every scan and every error is one JSON log line (node/server.js); these turn them into numbers
resource "aws_cloudwatch_log_metric_filter" "scans" {
  name           = "iris-scans"
  log_group_name = aws_cloudwatch_log_group.app.name
  pattern        = "{ $.event = \"scan\" }"
  metric_transformation {
    name      = "Scans"
    namespace = "IRIS"
    value     = "1"
    unit      = "Count"
  }
}

resource "aws_cloudwatch_log_metric_filter" "phishing" {
  name           = "iris-phishing"
  log_group_name = aws_cloudwatch_log_group.app.name
  pattern        = "{ $.event = \"scan\" && $.verdict = \"PHISHING\" }"
  metric_transformation {
    name      = "PhishingFound"
    namespace = "IRIS"
    value     = "1"
    unit      = "Count"
  }
}

resource "aws_cloudwatch_log_metric_filter" "errors" {
  name           = "iris-errors"
  log_group_name = aws_cloudwatch_log_group.app.name
  pattern        = "{ $.event = \"error\" }"
  metric_transformation {
    name      = "Errors"
    namespace = "IRIS"
    value     = "1"
    unit      = "Count"
  }
}

# live checks: answered from the shared cache, or asked on the internet
resource "aws_cloudwatch_log_metric_filter" "from_cache" {
  name           = "iris-live-from-cache"
  log_group_name = aws_cloudwatch_log_group.app.name
  pattern        = "{ $.event = \"scan\" && $.cacheHits >= 0 }"
  metric_transformation {
    name      = "LiveFromCache"
    namespace = "IRIS"
    value     = "$.cacheHits"
    unit      = "Count"
  }
}

resource "aws_cloudwatch_log_metric_filter" "asked" {
  name           = "iris-live-asked"
  log_group_name = aws_cloudwatch_log_group.app.name
  pattern        = "{ $.event = \"scan\" && $.asked >= 0 }"
  metric_transformation {
    name      = "LiveAsked"
    namespace = "IRIS"
    value     = "$.asked"
    unit      = "Count"
  }
}

# --- alarms, by email ---
# the alarm topic and its email are made with the database (../database), so they stay confirmed across rebuilds

locals {
  lb = aws_lb.main.arn_suffix
  tg = aws_lb_target_group.app.arn_suffix
}

# A server that stops, is removed, or runs again: EC2 announces it to EventBridge at once, so the email comes
# within seconds. The rules are made after the servers are already running, so a build sends no email.
# (A server that is on but whose IRIS stopped answering shows on the dashboard as an unhealthy server.)

locals {
  servers = { A = aws_instance.app[0].id, B = aws_instance.app[1].id }
}

resource "aws_cloudwatch_event_rule" "server_state" {
  for_each    = local.servers
  name        = "iris-server-${lower(each.key)}-state"
  description = "IRIS server ${each.key} stops, is removed, or runs again"
  event_pattern = jsonencode({
    source        = ["aws.ec2"]
    "detail-type" = ["EC2 Instance State-change Notification"]
    detail        = { "instance-id" = [each.value], state = ["stopping", "shutting-down", "running"] }
  })
}

# the topic lets EventBridge send to it (../database/alarms.tf)
resource "aws_cloudwatch_event_target" "server_state" {
  for_each = local.servers
  rule     = aws_cloudwatch_event_rule.server_state[each.key].name
  arn      = local.base.alarms_topic_arn
  input_transformer {
    input_paths    = { state = "$.detail.state", time = "$.time" }
    input_template = "\"IRIS server ${each.key} (${each.value}) is <state>, at <time> (UTC).\"" # EventBridge takes only a JSON string here
  }
}

resource "aws_cloudwatch_metric_alarm" "errors" {
  alarm_name          = "iris-5xx"
  alarm_description   = "The servers answered with errors (HTTP 5xx)"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HTTPCode_Target_5XX_Count"
  dimensions          = { LoadBalancer = local.lb }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 5
  treat_missing_data  = "notBreaching"
  alarm_actions       = [local.base.alarms_topic_arn]
}

resource "aws_cloudwatch_metric_alarm" "unhealthy" {
  alarm_name          = "iris-unhealthy"
  alarm_description   = "Fewer than 2 healthy servers: one is sick or stopped, or both are down"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HealthyHostCount"
  dimensions          = { TargetGroup = local.tg, LoadBalancer = local.lb }
  statistic           = "Minimum"
  period              = 60
  evaluation_periods  = 1
  comparison_operator = "LessThanThreshold"
  threshold           = 2
  treat_missing_data  = "breaching"
  alarm_actions       = [local.base.alarms_topic_arn]
  ok_actions          = [local.base.alarms_topic_arn]
}

# --- one dashboard with everything ---
resource "aws_cloudwatch_dashboard" "main" {
  dashboard_name = "IRIS"
  dashboard_body = jsonencode({
    widgets = [
      {
        type = "metric", x = 0, y = 0, width = 8, height = 7
        properties = {
          title = "Healthy servers", region = var.region, stat = "Minimum", period = 60
          metrics = [
            ["AWS/ApplicationELB", "HealthyHostCount", "TargetGroup", local.tg, "LoadBalancer", local.lb],
            [".", "UnHealthyHostCount", ".", ".", ".", "."],
          ]
        }
      },
      {
        type = "metric", x = 8, y = 0, width = 8, height = 7
        properties = {
          title = "Requests and answers", region = var.region, stat = "Sum", period = 60
          metrics = [
            ["AWS/ApplicationELB", "RequestCount", "LoadBalancer", local.lb],
            [".", "HTTPCode_Target_2XX_Count", ".", "."],
            [".", "HTTPCode_Target_4XX_Count", ".", "."],
            [".", "HTTPCode_Target_5XX_Count", ".", "."],
            [".", "HTTPCode_ELB_5XX_Count", ".", ".", { label = "5XX from the load balancer (no server answered)" }],
          ]
        }
      },
      {
        type = "metric", x = 16, y = 0, width = 8, height = 7
        properties = {
          title   = "Response time (seconds)", region = var.region, stat = "Average", period = 60
          metrics = [["AWS/ApplicationELB", "TargetResponseTime", "LoadBalancer", local.lb]]
        }
      },
      {
        type = "metric", x = 0, y = 7, width = 6, height = 6
        properties = {
          title = "Server CPU %", region = var.region, stat = "Average", period = 60
          metrics = [
            ["AWS/EC2", "CPUUtilization", "InstanceId", aws_instance.app[0].id, { label = "server A" }],
            ["...", aws_instance.app[1].id, { label = "server B" }],
          ]
        }
      },
      {
        type = "metric", x = 6, y = 7, width = 6, height = 6
        properties = {
          title = "Server memory and disk %", region = var.region, stat = "Average", period = 60
          metrics = [
            ["IRIS/System", "mem_used_percent", "InstanceId", aws_instance.app[0].id, { label = "memory A" }],
            ["...", aws_instance.app[1].id, { label = "memory B" }],
            ["IRIS/System", "disk_used_percent", "InstanceId", aws_instance.app[0].id, { label = "disk A" }],
            ["...", aws_instance.app[1].id, { label = "disk B" }],
          ]
        }
      },
      {
        type = "metric", x = 12, y = 7, width = 6, height = 6
        properties = {
          title   = "Scans (from the logs)", region = var.region, stat = "Sum", period = 300
          metrics = [["IRIS", "Scans"], [".", "PhishingFound"], [".", "Errors"]]
        }
      },
      {
        type = "metric", x = 18, y = 7, width = 6, height = 6
        properties = {
          title = "Database", region = var.region, stat = "Average", period = 60
          metrics = [
            ["AWS/RDS", "CPUUtilization", "DBInstanceIdentifier", local.base.db_identifier],
            [".", "DatabaseConnections", ".", "."],
          ]
        }
      },
      {
        type = "metric", x = 0, y = 13, width = 12, height = 6
        properties = {
          title   = "Live checks: from the cache vs asked on the internet", region = var.region, stat = "Sum", period = 300
          metrics = [["IRIS", "LiveFromCache"], [".", "LiveAsked"]]
        }
      },
      {
        type = "metric", x = 12, y = 13, width = 12, height = 6
        properties = {
          title = "ElastiCache", region = var.region, stat = "Sum", period = 300
          metrics = [
            ["AWS/ElastiCache", "CacheHits", "CacheClusterId", aws_elasticache_cluster.main.cluster_id],
            [".", "CacheMisses", ".", "."],
          ]
        }
      },
      {
        type = "log", x = 0, y = 19, width = 24, height = 6
        properties = {
          title  = "Latest log lines"
          region = var.region
          query  = "SOURCE '${aws_cloudwatch_log_group.app.name}' | fields @timestamp, @logStream, @message | sort @timestamp desc | limit 30"
          view   = "table"
        }
      },
    ]
  })
}
