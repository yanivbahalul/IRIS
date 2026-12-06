# ElastiCache (Redis): a memory both servers share for answers from the internet (RDAP, Safe Browsing).
# What server A asked, server B does not ask again: fewer calls out, faster scans (the assignment's performance bonus).
resource "aws_elasticache_subnet_group" "main" {
  name       = "iris-cache"
  subnet_ids = aws_subnet.app[*].id
}

resource "aws_elasticache_cluster" "main" {
  cluster_id           = "iris-cache"
  engine               = "redis"
  engine_version       = "7.1"
  parameter_group_name = "default.redis7"
  node_type            = var.cache_node_type
  num_cache_nodes      = 1
  port                 = 6379
  subnet_group_name    = aws_elasticache_subnet_group.main.name
  security_group_ids   = [aws_security_group.cache.id]
}
