#!/bin/sh
# After terraform destroy: is anything that costs money still there? Prints each kind, exits 1 if any is left.
R=${AWS_REGION:-eu-north-1}
left=0
count() {
  n=$("$@" 2>/dev/null || echo "?")
  printf '%-16s %s\n' "$label" "$n"
  [ "$n" = "0" ] || left=1
}
label="EC2 servers";    count aws ec2 describe-instances --region $R --filters Name=instance-state-name,Values=pending,running,stopping,stopped --query 'length(Reservations[].Instances[])'
label="NAT gateways";   count aws ec2 describe-nat-gateways --region $R --filter Name=state,Values=pending,available --query 'length(NatGateways)'
label="Elastic IPs";    count aws ec2 describe-addresses --region $R --query 'length(Addresses)'
label="Load balancers"; count aws elbv2 describe-load-balancers --region $R --query 'length(LoadBalancers)'
label="ElastiCache";    count aws elasticache describe-cache-clusters --region $R --query 'length(CacheClusters)'
label="CloudFront";     count aws cloudfront list-distributions --query 'length(DistributionList.Items || `[]`)'
label="RDS databases";  count aws rds describe-db-instances --region $R --query 'length(DBInstances)'
[ $left = 0 ] && echo "Nothing left." || echo "Something is still there (after the app destroy, only RDS is expected)."
exit $left
