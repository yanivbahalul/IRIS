# Made during the demo, inside the VPC from ../database: in each of the 2 data centers a public subnet
# (load balancer, NAT) and a private subnet for a server.

resource "aws_internet_gateway" "main" {
  vpc_id = local.vpc_id
  tags   = { Name = "iris" }
}

resource "aws_subnet" "public" {
  count                   = 2
  vpc_id                  = local.vpc_id
  cidr_block              = "10.0.${count.index}.0/24"
  availability_zone       = local.azs[count.index]
  map_public_ip_on_launch = false
  tags                    = { Name = "iris-public-${count.index + 1}" }
}

resource "aws_subnet" "app" {
  count             = 2
  vpc_id            = local.vpc_id
  cidr_block        = "10.0.${count.index + 10}.0/24"
  availability_zone = local.azs[count.index]
  tags              = { Name = "iris-app-${count.index + 1}" }
}


# public subnets reach the internet directly
resource "aws_route_table" "public" {
  vpc_id = local.vpc_id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }
  tags = { Name = "iris-public" }
}

resource "aws_route_table_association" "public" {
  count          = 2
  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}

# the servers have no public address: they go out through the NAT gateway (RDAP, Safe Browsing, packages), nothing comes in
resource "aws_eip" "nat" {
  domain = "vpc"
  tags   = { Name = "iris-nat" }
}

resource "aws_nat_gateway" "main" {
  allocation_id = aws_eip.nat.id
  subnet_id     = aws_subnet.public[0].id
  tags          = { Name = "iris" }
  depends_on    = [aws_internet_gateway.main]
}

resource "aws_route_table" "app" {
  vpc_id = local.vpc_id
  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.main.id
  }
  tags = { Name = "iris-app" }
}

resource "aws_route_table_association" "app" {
  count          = 2
  subnet_id      = aws_subnet.app[count.index].id
  route_table_id = aws_route_table.app.id
}

