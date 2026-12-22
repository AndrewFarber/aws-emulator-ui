# VPC console (`ec2`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Compute · Custom console: VPCs (`/vpc/vpcs`), a VPC's page
(`/vpc/vpcs/$vpc`: details, then tabs Map, Subnets, Route tables, Internet gateways, Security
groups), Security groups (`/vpc/security-groups`) and a security group's page
(`/vpc/security-groups/$group`: inbound and outbound rules)

The console covers EC2's VPC networking only. Instances, AMIs, volumes, key pairs, launch
templates and the rest of EC2 stay in the generic console and the catalog (ontology rule 12).
The catalog puts `ec2` under Compute, as AWS's console lists EC2; AWS lists the VPC console
itself under Networking & Content Delivery. The app labels it VPC under Compute.

## Research

### Model

869 operations, 748 implemented (ec2Query protocol, API 2016-11-15). The model binds no model
resources, so the generic console groups by noun only. Nearly all of EC2 is outside this
console; the networking nouns, from `digest.ts ec2` filtered by hand, are:

- **In the console today:** Vpc (`CreateVpc`, `DescribeVpcs`, `DeleteVpc`), VpcAttribute
  (`DescribeVpcAttribute`, `ModifyVpcAttribute`), Subnet (`CreateSubnet`, `DescribeSubnets`,
  `DeleteSubnet`), RouteTable (`CreateRouteTable`, `DescribeRouteTables`, `DeleteRouteTable`,
  `AssociateRouteTable`, `DisassociateRouteTable`), Route (`CreateRoute`, `DeleteRoute`),
  InternetGateway (`CreateInternetGateway`, `DescribeInternetGateways`,
  `AttachInternetGateway`, `DetachInternetGateway`, `DeleteInternetGateway`), SecurityGroup
  (`CreateSecurityGroup`, `DescribeSecurityGroups`, `DeleteSecurityGroup`),
  SecurityGroupIngress and SecurityGroupEgress (`Authorize…`, `Revoke…`), SecurityGroupRule
  (`DescribeSecurityGroupRules`), Tag (`CreateTags`, `DeleteTags`).
- **Close to it, all implemented, not in the console:** `ReplaceRoute`,
  `ReplaceRouteTableAssociation` (which also replaces the main table), `ModifySubnetAttribute`
  (auto-assign public IPv4), `AssociateVpcCidrBlock` and `DisassociateVpcCidrBlock`,
  `ModifySecurityGroupRules` (edit a rule by its ID),
  `UpdateSecurityGroupRuleDescriptionsIngress`/`Egress`, `DescribeTags`,
  `DescribeAvailabilityZones`, `CreateDefaultVpc`, `CreateDefaultSubnet`.
- **Other networking nouns, all implemented:** NatGateway (`Create`, `Describe`, `Delete`;
  `Associate/DisassociateNatGatewayAddress`), Address, the Elastic IP (`AllocateAddress`,
  `DescribeAddresses`, `AssociateAddress`, `DisassociateAddress`, `ReleaseAddress`),
  VpcEndpoint (`CreateVpcEndpoint`, `DescribeVpcEndpoints`, `ModifyVpcEndpoint`,
  `DeleteVpcEndpoints`; `DescribeVpcEndpointServices`), NetworkAcl and NetworkAclEntry
  (`Create`, `Describe`, `Delete`, `ReplaceNetworkAclEntry`, `ReplaceNetworkAclAssociation`),
  NetworkInterface (`Describe`, `Create`, `Attach`, `Detach`, `Delete`, attributes),
  EgressOnlyInternetGateway, DhcpOptions, VpcPeeringConnection, ManagedPrefixList and
  PrefixList, FlowLog, CarrierGateway, VPN (CustomerGateway, VpnGateway, VpnConnection),
  Client VPN, TransitGateway (about 70 operations), IPAM (about 60), Route Server, Traffic
  Mirroring, Network Insights (Reachability Analyzer), VPC Block Public Access, VPC Encryption
  Controls, Local Gateway, `DescribeSecurityGroupReferences`, `DescribeStaleSecurityGroups`.
- **Not implemented, among the networking ones:** `UnassignIpv6Addresses`,
  `MoveAddressToVpc`, `RestoreAddressToClassic`, `EnableVpcClassicLink` and ClassicLink DNS
  (EC2-Classic, retired), `Create/Delete/ModifyVpcEndpointConnectionNotification`,
  `Describe/ModifyVpcEndpointServicePermissions`, `ModifyVpnConnection`,
  `GetVpnConnectionDeviceSampleConfiguration`, several IPAM, Transit Gateway and Local Gateway
  operations. None is one a console would want; every operation the current console calls,
  and every one listed above as close to it, is implemented.

`DescribeAddresses` is not paginated; `DescribeVpcs`, `DescribeSubnets`, `DescribeRouteTables`,
`DescribeInternetGateways`, `DescribeNatGateways`, `DescribeVpcEndpoints`,
`DescribeNetworkAcls`, `DescribeNetworkInterfaces`, `DescribeSecurityGroups` and
`DescribeSecurityGroupRules` are.

Resource types (the networking ones). Created: `AWS::EC2::VPC`, `Subnet`, `RouteTable`,
`Route`, `SubnetRouteTableAssociation`, `InternetGateway`, `VPCGatewayAttachment`,
`NatGateway`, `EIP`, `EIPAssociation`, `SecurityGroup`, `SecurityGroupIngress`,
`SecurityGroupEgress`, `NetworkAcl`, `NetworkAclEntry`, `SubnetNetworkAclAssociation`,
`VPCEndpoint`, `NetworkInterface`, `FlowLog`, `PrefixList`, `DHCPOptions`,
`VPCDHCPOptionsAssociation`, `CustomerGateway`, `VPNGateway`, `VPNConnection`,
`TransitGateway` and most of its attachments. Not created: `VPCCidrBlock` (a secondary or IPv6
block), `EgressOnlyInternetGateway`, `VPCPeeringConnection`, `VPCEndpointService`,
`NetworkInterfaceAttachment`, `TransitGatewayPeeringAttachment`, `TransitGatewayConnect` and
the multicast types. "Created" is the extractor's heuristic (a type the provisioner names), so
the probe should check that a CDK VPC's NAT gateways and endpoints really appear.

### Console before iteration 2

What it does today (`src/frontend/src/features/vpc/`, `src/frontend/src/api/vpc/`, about 3,450
lines):

- **VPCs** lists every VPC: ID (with a Default badge), Name, IPv4 CIDRs, State, DNS hostnames,
  DNS resolution, and a delete button. Create asks for a name, a CIDR block and DNS
  hostnames. Each row costs two `DescribeVpcAttribute` calls, since `DescribeVpcs` leaves the
  DNS attributes out.
- **A VPC's page** shows its details (rename through a Name tag; DNS hostnames as a switch;
  DNS resolution read-only) and four tabs. Subnets: ID, Name, CIDR, AZ, available IPs,
  auto-assign public IP; create (CIDR checked in `cidr.ts`), rename, delete. Route tables:
  each table as a card with its subnet associations (the main one says "every subnet without a
  table of its own"), its routes (destination, next hop, state, origin), Add route (next hop
  picked only from the VPC's internet gateways), Associate subnet, disassociate, delete.
  Internet gateways: those attached to this VPC; "Create and attach", "Detach and delete".
  Security groups: the VPC's groups.
- **Delete VPC** confirms, and offers to delete its subnets, non-main route tables, internet
  gateways and non-default security groups first, showing each step.
- **Security groups** lists every group with a VPC filter (ID, Name, VPC, Description, inbound
  and outbound rule counts); create picks the VPC (the default VPC first).
- **A security group's page:** details, then inbound and outbound rules (protocol TCP, UDP,
  ICMP or all; ports; a CIDR or a group as peer; description), add and delete.

Missing or awkward, against the use cases below:

1. **A stack's VPC can't be understood at a glance.** The CDK's default `ec2.Vpc` makes public
   and private subnets in two or three AZs, a NAT gateway and Elastic IP per AZ, and a route
   table per subnet. The console shows none of the NAT gateways or Elastic IPs, doesn't say
   which subnets are public (a route to an internet gateway) or private (a route to a NAT
   gateway), and doesn't show which route table a subnet uses; one has to read every route
   table card and match IDs by eye.
2. **Only internet gateways are offered as a next hop**, so a person can't add the private
   subnet's route to a NAT gateway, and routes to NAT gateways, endpoints or peering show as
   bare IDs.
3. **Nothing links to the stack.** Subnets, VPCs and groups a stack made carry the
   `aws:cloudformation:stack-name` and `aws-cdk:subnet-type` tags (the latter unverified on a
   page); the console shows only the Name tag, so "which of these came from my stack" can't
   be answered.
4. **Delete VPC fails on a CDK VPC.** Its cleanup doesn't know NAT gateways, Elastic IPs, VPC
   endpoints, non-default network ACLs or network interfaces, which AWS requires gone first.
5. **Lists exist only inside a VPC** (subnets, route tables, internet gateways). A detached
   internet gateway, or a subnet searched for by ID, can't be found anywhere.
6. **Rules can't be edited** (`ModifySecurityGroupRules` is implemented), and a prefix list
   or IPv6 CIDR can't be a peer. "What uses this group" (network interfaces, other groups'
   rules) isn't shown, so a delete that fails with DependencyViolation gives no lead.
7. **Settings that can't be changed:** DNS resolution, a subnet's auto-assign public IPv4, a
   secondary CIDR block, the main route table, a replaced route.
8. **No way back to a default VPC** after deleting it (`CreateDefaultVpc`).
9. **The VPCs list makes 2N+1 calls** for N VPCs (the DNS attributes per row). Fine locally,
   but slow once a test suite has left dozens behind.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, and what the CDK's `ec2.Vpc` creates.

| Operation | TypeScript (`<Op>Command`) | Python (`<op>(`) |
| --- | --- | --- |
| DescribeSecurityGroups | 607 | 7,104 |
| DescribeVpcs | 471 | 6,128 |
| CreateTags | 465 (shared name, inflated) | |
| DescribeSubnets | 463 | 5,952 |
| CreateRoute | 315 (API Gateway v2 shares the name) | |
| DescribeAddresses | 263 | |
| AuthorizeSecurityGroupIngress | 261 | 5,224 |
| DescribeNetworkInterfaces | 243 | |
| CreateSecurityGroup | 231 | |
| DescribeRouteTables | 201 | |
| CreateVpc | 163 | |
| DescribeNatGateways | 161 | |
| DescribeVpcEndpoints | 156 | |
| CreateSubnet | 141 | |
| DescribeAvailabilityZones | 135 | |
| DeleteVpc | 124 | |
| DescribeNetworkAcls | 112 | |
| AllocateAddress | 106 | |
| DescribeSecurityGroupRules | 88 | |
| CreateInternetGateway | 84 | |

Counts are GitHub's estimates, with forks, vendored code and tests. They are low next to S3's
(PutObject: 78,080), because people mostly create networks through CloudFormation, the CDK or
Terraform, not the SDK; the Describe operations lead because code looks a network up.

- **AWS's SDK code examples** list actions for VPCs, subnets, security groups (authorize and
  revoke both ways), route tables (with `ReplaceRoute` and `ReplaceRouteTableAssociation`),
  internet gateways, VPC endpoints and Elastic IPs; no NAT gateway actions.
  [ec2 code examples](https://docs.aws.amazon.com/code-library/latest/ug/ec2_code_examples.html)
- **AWS's "basic virtual private network" scenario** (CLI): CreateVpc, ModifyVpcAttribute
  (DNS), DescribeAvailabilityZones, four CreateSubnet (public and private in two AZs),
  CreateInternetGateway and Attach, a public route table with `0.0.0.0/0` to the gateway and
  two associations, a private route table, AllocateAddress and CreateNatGateway (then wait for
  `available`) and a default route to it, ModifySubnetAttribute (public IPv4 on the public
  subnets), two security groups (web 80 and 443 from anywhere; database 3306 from the web
  group). Cleanup runs in reverse: groups, NAT gateway (wait for deleted), the Elastic IP,
  disassociate and delete route tables, detach and delete the gateway, subnets, the VPC.
  [GettingStartedCLI](https://docs.aws.amazon.com/code-library/latest/ug/ec2_example_vpc_GettingStartedCLI_section.html)
- **The "private servers" scenario** adds a NAT gateway per AZ, a private route table each,
  an S3 gateway endpoint on the private route tables, and a group that allows port 80 only
  from the load balancer's group.
  [GettingStartedPrivate](https://docs.aws.amazon.com/code-library/latest/ug/ec2_example_vpc_GettingStartedPrivate_section.html)
- **The CDK:** `ec2.Vpc` defaults to up to 3 AZs (2 for an environment-agnostic stack),
  "1 Public and 1 Private subnet per AZ", "One NAT gateway/instance per Availability Zone",
  an internet gateway, `10.0.0.0/16`; `natGateways: 0` makes isolated subnets instead.
  `restrictDefaultSecurityGroup` (on through a feature flag in new projects) removes the
  default group's rules; it runs as a custom resource (`Custom::VpcRestrictDefaultSG`,
  unverified on a page), which AWS Emulator UI's Deploy page may strip. `gatewayEndpoints` adds S3 or
  DynamoDB gateway endpoints; `flowLogs` adds flow logs. Security groups default to no inbound
  and all outbound; `connections.allowFrom` and `allowTo` write an ingress rule on one group
  and an egress rule on the other. Lambda, RDS, ECS and load balancer constructs each add
  security groups and use the VPC's private subnets.
  [Vpc](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_ec2.Vpc.html),
  [aws-ec2 README](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_ec2-readme.html)

Tiers:

- **Core:** DescribeVpcs, DescribeSubnets, DescribeRouteTables, DescribeInternetGateways,
  DescribeSecurityGroups, DescribeSecurityGroupRules, CreateVpc, DeleteVpc, CreateSubnet,
  DeleteSubnet, CreateSecurityGroup, DeleteSecurityGroup, Authorize and Revoke ingress and
  egress, CreateTags. The top of every count, every scenario, and what the CDK makes. All in
  the console today.
- **Common:** DescribeNatGateways and DescribeAddresses (every default CDK VPC has them),
  route table writes (CreateRouteTable, CreateRoute, ReplaceRoute, DeleteRoute,
  Associate/Disassociate/ReplaceRouteTableAssociation), internet gateway create, attach,
  detach, delete, ModifyVpcAttribute and ModifySubnetAttribute, DescribeVpcEndpoints,
  DescribeNetworkInterfaces (what's in a subnet; what uses a group), DescribeNetworkAcls,
  DescribeAvailabilityZones, DescribeTags, ModifySecurityGroupRules; creating and deleting NAT
  gateways, Elastic IPs and gateway endpoints (the scenarios do; the CDK does through
  CloudFormation).
- **Rare or production-only:** Transit Gateway, VPN and Client VPN, IPAM, Route Server,
  Traffic Mirroring, Network Insights, VPC peering (its resource type is not created), Block
  Public Access, Encryption Controls, Local Gateway, carrier gateways, BYOIP, address
  transfers, flow logs (nothing flows on a local instance), DHCP option sets, endpoint
  services and their connections. They join networks across accounts or sites, or describe
  traffic, which has little meaning on a local instance.

### Use cases

For a person running the emulator locally, most frequent first:

1. See what a stack made: which VPC is the stack's, its subnets by AZ and by kind (public,
   private, isolated), the route each subnet's table gives it (internet gateway, NAT gateway,
   none), its NAT gateways and Elastic IPs, endpoints, and the security groups and their rules.
2. Look up IDs to paste elsewhere: a subnet or security group ID for a Lambda function, an RDS
   subnet group, an ECS service, a test's config; copy them in one click.
3. Check a security group: who may reach a port (CIDRs, other groups), which groups reference
   it, what uses it.
4. Reset state: delete a VPC with everything in it (NAT gateways, Elastic IPs, endpoints,
   gateways, subnets, route tables, groups), or every VPC a test left behind; bring back the
   default VPC.
5. Build a network by hand for code that expects one (a VPC with public and private subnets in
   two AZs, a gateway, routes), or a group with a rule, without a stack.
6. Change one thing to test a flow: add or replace a route, toggle auto-assign public IPv4 or
   DNS hostnames, add or edit a rule, then see what code does with it.
7. Find a resource by ID or tag anywhere: a subnet, a gateway not attached to anything.

### How AWS presents it

Researched 2026-12-18 from the Amazon VPC user guide; items marked (unverified) come from
general knowledge of the console, not from a page read.

- **Navigation** (unverified as a list): Your VPCs, Subnets, Route tables, Internet gateways,
  Egress-only internet gateways, DHCP option sets, Elastic IPs, Managed prefix lists, NAT
  gateways, Peering connections, Endpoints; under Security, Network ACLs and Security groups.
  Every noun has its own list across VPCs, with a VPC filter.
- **Create VPC** offers "VPC only" or "VPC and more". VPC and more asks for the CIDR block,
  the number of AZs, of public and of private subnets, NAT gateways ("in 1 AZ" or per AZ), an
  egress-only gateway, an S3 gateway endpoint, DNS options, and auto-generates Name tags. A
  **Preview** pane draws what it will create before anything is created.
  [create-vpc](https://docs.aws.amazon.com/vpc/latest/userguide/create-vpc.html)
- **A VPC's Resource map tab** draws the VPC, its subnets (AZ as a letter; public green,
  private blue), route tables with their associations and routes, and network connections
  (internet, egress-only and NAT gateways, gateway endpoints). Hovering shows relationships;
  "Show details" adds CIDRs, route counts, a NAT gateway's interfaces and Elastic IPs. AWS says
  it helps spot "private subnets disconnected from NAT gateways or private subnets with a route
  directly to the internet gateway".
  [view-vpc-resource-map](https://docs.aws.amazon.com/vpc/latest/userguide/view-vpc-resource-map.html)
- **Delete VPC** deletes its DHCP options, egress-only and internet gateways, gateway
  endpoints, network ACLs, route tables, security groups and subnets with it, after listing
  them; it first lists what blocks it (instances, load balancers, NAT gateways, transit gateway
  attachments, interface endpoints); the person types `delete`.
  [delete-vpc](https://docs.aws.amazon.com/vpc/latest/userguide/delete-vpc.html)
- **Subnets:** a subnet's type comes from its routes: public has "a direct route to an internet
  gateway", private needs a NAT device, isolated has "no routes to destinations outside its
  VPC". A subnet has a **Route table** tab and an "Edit route table association" action; new
  subnets use the main route table and the default network ACL. Create asks for VPC, name, AZ
  (or "No Preference") and a CIDR by manual input.
  [configure-subnets](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html),
  [create-subnets](https://docs.aws.amazon.com/vpc/latest/userguide/create-subnets.html),
  [WorkWithRouteTables](https://docs.aws.amazon.com/vpc/latest/userguide/WorkWithRouteTables.html)
- **Route tables:** list columns include Explicit subnet association and Main; a table's
  Subnet associations tab splits explicit associations from "Subnets without explicit
  associations"; Edge associations; **Edit routes** edits every route on one page: a
  destination (CIDR or prefix list) and a target picked by type, then ID; only routes the
  person added can change.
  [WorkWithRouteTables](https://docs.aws.amazon.com/vpc/latest/userguide/WorkWithRouteTables.html)
- **Security groups:** Inbound rules and Outbound rules tabs; **Edit inbound rules** edits
  every rule on one page, then "Save rules". A rule's Type preset (SSH, HTTPS, …) fills
  protocol and ports; the source is Custom (a CIDR, a group or a prefix list), Anywhere-IPv4,
  Anywhere-IPv6 or My IP; a rule's source type can't change. Sharing, VPC associations and
  Tags tabs, and "Copy to new" (unverified).
  [working-with-security-group-rules](https://docs.aws.amazon.com/vpc/latest/userguide/working-with-security-group-rules.html),
  [security-group-rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html)
- **Default VPC:** a public subnet in each AZ, an internet gateway and DNS settings; the CIDR
  `172.31.0.0/16` with /20 subnets (unverified); recreated with `create-default-vpc`.
  [default-vpc](https://docs.aws.amazon.com/vpc/latest/userguide/default-vpc.html)

### How others present it

- **Google Cloud VPC networks:** create defines subnets inline in the same form ("Add
  subnet"), with automatic or custom subnet mode, and offers predefined firewall rules to tick
  while creating. A "Subnets in current project" list spans every network. A VM's network
  details list the firewall rules that apply to its interface and those it uses. Worth taking:
  create a network with its subnets in one form; a cross-network subnets list; "what applies
  here".
  [create-modify-vpc-networks](https://docs.cloud.google.com/vpc/docs/create-modify-vpc-networks),
  [using-firewalls](https://docs.cloud.google.com/firewall/docs/using-firewalls)
- **Azure virtual networks:** create puts the address space and at least one subnet on one
  IP addresses tab; a network has Overview, Address space, **Connected devices** (everything
  attached), Subnets, **Diagram** and Peerings; delete works only once Connected devices is
  empty. Worth taking: connected devices as a list, so a failed delete has a lead.
  [manage-virtual-network](https://learn.microsoft.com/azure/virtual-network/manage-virtual-network)
- **Azure Network Watcher topology:** an interactive map drilling from region to virtual
  network to subnet to a VM's interface, with a details panel and filters by resource type;
  downloadable as SVG. Worth taking: the drill-down from network to subnet to what's in it.
  [network-insights-topology](https://learn.microsoft.com/azure/network-watcher/network-insights-topology)
- **LocalStack's resource browser** lists EC2 as one service page; its docs say nothing
  specific about VPCs, subnets or security groups.
  [resource-browser](https://docs.localstack.cloud/aws/connecting/console/resource-browser/)

Not read from a page: third-party diagram tools for AWS networks (unverified), and how
Google Cloud's network topology page looks.

Ideas ranked for a person running the emulator locally:

1. **A map of one VPC, AWS's Resource map in columns:** subnets grouped by AZ and marked
   public, private or isolated from their routes; each subnet's route table; each table's
   gateways (internet, NAT with its Elastic IP, gateway endpoints). It answers "what did my
   stack make, and is it wired right" without matching IDs by eye (AWS; Azure's diagram).
2. **The stack behind each item:** show `aws:cloudformation:stack-name` and the CDK's subnet
   name and type tags, with a link to the stack in the CloudFormation console; filter VPCs by
   stack. New; neither AWS nor others link a network to its stack this way.
3. **Delete everything in a VPC**, as AWS's console does, extended to NAT gateways (waiting
   for `deleted`), Elastic IPs, endpoints and network ACLs, listing what it will delete first;
   "what blocks this delete" from network interfaces (AWS; Azure's Connected devices).
4. **Copy buttons on every ID**, and a search box that finds any network ID or Name across
   VPCs (AWS's per-noun lists; Google Cloud's cross-network subnets list).
5. **Rules edited in place**, with presets (HTTPS, SSH, PostgreSQL, all traffic), Anywhere
   and a group picker, and "referenced by" and "used by" lists on a group (AWS, Google Cloud).
6. **Next hop by kind** (internet gateway, NAT gateway, endpoint, network interface), and
   replace a route instead of delete and add (AWS's Edit routes).
7. **Create a VPC with its subnets in one form** (AZ count, public and private subnets, NAT
   gateway, S3 endpoint), with a preview of what it makes (AWS's VPC and more; Google Cloud
   and Azure inline subnets). Useful for code that expects a network, but a stack does it too.
8. **Recreate the default VPC** in one action.

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). Results:

- A fresh instance has a default VPC `172.31.0.0/16` with its subnets. A new VPC comes with a
  main route table (local route), a `default` security group and a default network ACL; DNS
  support on, hostnames off; secondary CIDR blocks associate.
- Subnets as AWS: 251 free addresses in a /24, `InvalidSubnet.Conflict` and
  `InvalidSubnet.Range`. Internet gateways attach; routes are `active` with their origins;
  `RouteAlreadyExists` and an unknown gateway (`InvalidGatewayID.NotFound`, AWS:
  `InvalidInternetGatewayID.NotFound`) are refused; ReplaceRoute and association changes work.
- **A NAT gateway is `available` at once**; its Elastic IP and requester-managed interface are
  there. A gateway endpoint for S3 adds a `pl-…` route to the `vpce-…` endpoint.
- Security groups: one outbound allow-all rule; rules have IDs; `InvalidPermission.Duplicate`;
  `DependencyViolation` deleting a referenced group; filtering by `ip-permission.group-id`.
- Tags: `aws:` keys are reserved for callers, so only CloudFormation sets
  `aws:cloudformation:stack-name`, which makes it a reliable "made by a stack" mark. Paging
  with MaxResults works.

What the probe should look for, from the model and AWS's docs:

- Whether a fresh instance has a default VPC (`172.31.0.0/16`, a /20 default subnet per AZ, an
  internet gateway), which AZs `DescribeAvailabilityZones` returns, and whether
  `CreateDefaultVpc` works after deleting it.
- What comes with `CreateVpc`: a main route table with a `local` route, a `default` security
  group, a default network ACL with allow-all entries; the VPC's `State` and
  `CidrBlockAssociationSet`; DNS attributes (support on, hostnames off) and whether
  `ModifyVpcAttribute` sticks.
- `CreateSubnet`: `AvailableIpAddressCount` (251 for a /24), `InvalidSubnet.Conflict` and
  `InvalidSubnet.Range`; `ModifySubnetAttribute` for public IPv4.
- Internet gateways: the attachment's state (`available`), the `attachment.vpc-id` filter.
- Routes: `State` (`active`, or `blackhole` for a missing target), `Origin`, errors for a
  duplicate destination and an unknown target; `ReplaceRoute`; `ReplaceRouteTableAssociation`.
- NAT gateways: whether `State` moves from `pending` to `available` (and to `deleted` after a
  delete), or is instant, or never moves (a console must not poll forever); its addresses.
- A gateway endpoint for S3: whether it adds a prefix-list route to its route tables;
  `DescribePrefixLists`.
- Security groups: a new group's default egress rule; rules with IDs from
  `DescribeSecurityGroupRules`; `InvalidPermission.Duplicate`; `ModifySecurityGroupRules`;
  description updates; the `ip-permission.group-id` filter; `DependencyViolation` when
  deleting a referenced group.
- Network interfaces that NAT gateways and endpoints own (`RequesterManaged`,
  `InterfaceType`), since a delete must wait for them.
- Tags: reserved `aws:` keys refused; `DescribeTags`; `tag:` filters.
- Pagination: `MaxResults` and `NextToken` on `DescribeVpcs`.
- `DeleteVpc` with dependencies (`DependencyViolation`), and success once only the main route
  table, default group and default network ACL remain.
- Separately, deploy a CDK `ec2.Vpc` with defaults (through the Deploy page or the e2e sample)
  and check that its NAT gateways, Elastic IPs, routes and associations appear.

The probe script, to run with
`.claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-ec2.sh`:

```sh
#!/usr/bin/env bash
# Probes EC2's VPC networking on a throwaway emulator: the core and common
# operations in a realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-ec2.sh
set -uo pipefail

ec2() { aws ec2 "$@" --output json 2>&1; }
id() { aws ec2 "$@" --output text 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
tags() { echo "ResourceType=$1,Tags=[{Key=Name,Value=$2},{Key=env,Value=probe}]"; }

step "What a fresh instance holds: a default VPC, its subnets, AZs, regions"
ec2 describe-vpcs --query 'Vpcs[].[VpcId,CidrBlock,IsDefault,State]'
ec2 describe-subnets --query 'Subnets[].[SubnetId,VpcId,CidrBlock,AvailabilityZone,DefaultForAz]'
ec2 describe-availability-zones --query 'AvailabilityZones[].[ZoneName,ZoneId,State]'
check "AWS: every region has a default VPC 172.31.0.0/16 with a /20 subnet per AZ"

step "CreateVpc with a Name tag; what comes with it (main route table, default SG, NACL)"
vpc="$(id create-vpc --cidr-block 10.30.0.0/16 --tag-specifications "$(tags vpc probe-vpc)" --query Vpc.VpcId)"
echo "vpc=$vpc"
ec2 describe-vpcs --vpc-ids "$vpc" --query 'Vpcs[0].{State:State,Cidr:CidrBlock,Assoc:CidrBlockAssociationSet,Tags:Tags,Dhcp:DhcpOptionsId}'
ec2 describe-route-tables --filters "Name=vpc-id,Values=$vpc" --query 'RouteTables[].{Id:RouteTableId,Main:Associations[0].Main,Routes:Routes}'
ec2 describe-security-groups --filters "Name=vpc-id,Values=$vpc" --query 'SecurityGroups[].[GroupId,GroupName]'
ec2 describe-network-acls --filters "Name=vpc-id,Values=$vpc" --query 'NetworkAcls[].{Id:NetworkAclId,Default:IsDefault,Entries:Entries}'
check "AWS: a new VPC is 'available', has one main route table with a local route, a 'default' SG and a default NACL allowing all"

step "DescribeVpcAttribute and ModifyVpcAttribute (DNS)"
ec2 describe-vpc-attribute --vpc-id "$vpc" --attribute enableDnsSupport
ec2 describe-vpc-attribute --vpc-id "$vpc" --attribute enableDnsHostnames
ec2 modify-vpc-attribute --vpc-id "$vpc" --enable-dns-hostnames '{"Value":true}'
ec2 describe-vpc-attribute --vpc-id "$vpc" --attribute enableDnsHostnames
check "AWS: DNS support on and hostnames off by default for a non-default VPC"

step "AssociateVpcCidrBlock (a secondary IPv4 block)"
ec2 associate-vpc-cidr-block --vpc-id "$vpc" --cidr-block 10.31.0.0/16
ec2 describe-vpcs --vpc-ids "$vpc" --query 'Vpcs[0].CidrBlockAssociationSet[].[CidrBlock,CidrBlockState.State]'

step "CreateSubnet in two AZs; AvailableIpAddressCount; conflicts and out-of-range blocks"
az1="$(id describe-availability-zones --query 'AvailabilityZones[0].ZoneName')"
az2="$(id describe-availability-zones --query 'AvailabilityZones[1].ZoneName')"
pub="$(id create-subnet --vpc-id "$vpc" --cidr-block 10.30.0.0/24 --availability-zone "$az1" --tag-specifications "$(tags subnet probe-public)" --query Subnet.SubnetId)"
priv="$(id create-subnet --vpc-id "$vpc" --cidr-block 10.30.1.0/24 --availability-zone "$az2" --tag-specifications "$(tags subnet probe-private)" --query Subnet.SubnetId)"
echo "pub=$pub priv=$priv"
ec2 describe-subnets --subnet-ids "$pub" "$priv" --query 'Subnets[].[SubnetId,CidrBlock,AvailabilityZone,AvailableIpAddressCount,MapPublicIpOnLaunch,State]'
check "AWS: a /24 has 251 available addresses (5 reserved)"
ec2 create-subnet --vpc-id "$vpc" --cidr-block 10.30.0.128/25
check "AWS: an overlapping block fails with InvalidSubnet.Conflict"
ec2 create-subnet --vpc-id "$vpc" --cidr-block 192.168.0.0/24
check "AWS: a block outside the VPC fails with InvalidSubnet.Range"

step "ModifySubnetAttribute: auto-assign public IPv4"
ec2 modify-subnet-attribute --subnet-id "$pub" --map-public-ip-on-launch
ec2 describe-subnets --subnet-ids "$pub" --query 'Subnets[0].MapPublicIpOnLaunch'

step "Internet gateway: create, attach, describe the attachment"
igw="$(id create-internet-gateway --tag-specifications "$(tags internet-gateway probe-igw)" --query InternetGateway.InternetGatewayId)"
ec2 attach-internet-gateway --internet-gateway-id "$igw" --vpc-id "$vpc"
ec2 describe-internet-gateways --internet-gateway-ids "$igw" --query 'InternetGateways[0].Attachments'
check "AWS: the attachment's State is 'available' for a VPC attachment"
ec2 describe-internet-gateways --filters "Name=attachment.vpc-id,Values=$vpc" --query 'InternetGateways[].InternetGatewayId'

step "Route table: create, a default route to the gateway, associate the public subnet"
rtb="$(id create-route-table --vpc-id "$vpc" --tag-specifications "$(tags route-table probe-public-rt)" --query RouteTable.RouteTableId)"
ec2 create-route --route-table-id "$rtb" --destination-cidr-block 0.0.0.0/0 --gateway-id "$igw"
assoc="$(id associate-route-table --route-table-id "$rtb" --subnet-id "$pub" --query AssociationId)"
ec2 describe-route-tables --route-table-ids "$rtb" --query 'RouteTables[0].{Routes:Routes,Assoc:Associations}'
check "AWS: the route is 'active' with Origin CreateRoute; the local route has Origin CreateRouteTable"
ec2 describe-route-tables --filters "Name=association.subnet-id,Values=$pub" --query 'RouteTables[].RouteTableId'
ec2 create-route --route-table-id "$rtb" --destination-cidr-block 0.0.0.0/0 --gateway-id "$igw"
check "AWS: a duplicate destination fails with RouteAlreadyExists"
ec2 create-route --route-table-id "$rtb" --destination-cidr-block 10.99.0.0/16 --gateway-id igw-00000000000000000
check "AWS: an unknown target fails with InvalidInternetGatewayID.NotFound"

step "ReplaceRoute, DeleteRoute, ReplaceRouteTableAssociation"
ec2 create-route --route-table-id "$rtb" --destination-cidr-block 203.0.113.0/24 --gateway-id "$igw"
ec2 replace-route --route-table-id "$rtb" --destination-cidr-block 203.0.113.0/24 --gateway-id "$igw"
ec2 delete-route --route-table-id "$rtb" --destination-cidr-block 203.0.113.0/24
rtb2="$(id create-route-table --vpc-id "$vpc" --query RouteTable.RouteTableId)"
ec2 replace-route-table-association --association-id "$assoc" --route-table-id "$rtb2"
ec2 describe-route-tables --route-table-ids "$rtb" "$rtb2" --query 'RouteTables[].[RouteTableId,length(Associations)]'
assoc="$(id describe-route-tables --route-table-ids "$rtb2" --query 'RouteTables[0].Associations[0].RouteTableAssociationId')"
ec2 replace-route-table-association --association-id "$assoc" --route-table-id "$rtb"

step "Elastic IP and NAT gateway: allocate, create, poll its state, private route"
eip="$(id allocate-address --domain vpc --query AllocationId)"
ec2 describe-addresses --allocation-ids "$eip" --query 'Addresses[0].[PublicIp,Domain,AssociationId]'
nat="$(id create-nat-gateway --subnet-id "$pub" --allocation-id "$eip" --tag-specifications "$(tags natgateway probe-nat)" --query NatGateway.NatGatewayId)"
for i in 1 2 3 4 5 6; do
  state="$(id describe-nat-gateways --nat-gateway-ids "$nat" --query 'NatGateways[0].State')"
  echo "nat state after ${i}s-ish: $state"; [ "$state" = available ] && break; sleep 2
done
check "AWS: pending, then available within minutes; the emulator may be instant or stay pending"
ec2 describe-nat-gateways --nat-gateway-ids "$nat" --query 'NatGateways[0].NatGatewayAddresses'
prt="$(id create-route-table --vpc-id "$vpc" --tag-specifications "$(tags route-table probe-private-rt)" --query RouteTable.RouteTableId)"
ec2 create-route --route-table-id "$prt" --destination-cidr-block 0.0.0.0/0 --nat-gateway-id "$nat"
ec2 associate-route-table --route-table-id "$prt" --subnet-id "$priv"

step "Gateway VPC endpoint for S3 on the private route table; prefix lists"
ec2 describe-prefix-lists --query 'PrefixLists[].[PrefixListId,PrefixListName]'
vpce="$(id create-vpc-endpoint --vpc-id "$vpc" --vpc-endpoint-type Gateway --service-name com.amazonaws.us-east-1.s3 --route-table-ids "$prt" --query VpcEndpoint.VpcEndpointId)"
ec2 describe-vpc-endpoints --vpc-endpoint-ids "$vpce" --query 'VpcEndpoints[0].[State,VpcEndpointType,ServiceName,RouteTableIds]'
ec2 describe-route-tables --route-table-ids "$prt" --query 'RouteTables[0].Routes'
check "AWS: a gateway endpoint adds a route with a pl- destination and the vpce- target to each route table"

step "Security groups: create, default egress, ingress by CIDR and by group, rules with IDs"
web="$(id create-security-group --group-name probe-web --description 'probe web' --vpc-id "$vpc" --query GroupId)"
db="$(id create-security-group --group-name probe-db --description 'probe db' --vpc-id "$vpc" --query GroupId)"
ec2 describe-security-groups --group-ids "$web" --query 'SecurityGroups[0].{In:IpPermissions,Out:IpPermissionsEgress}'
check "AWS: a new group has no inbound rules and one outbound rule allowing all to 0.0.0.0/0"
ec2 authorize-security-group-ingress --group-id "$web" --ip-permissions 'IpProtocol=tcp,FromPort=443,ToPort=443,IpRanges=[{CidrIp=0.0.0.0/0,Description=https}]'
ec2 authorize-security-group-ingress --group-id "$db" --ip-permissions "IpProtocol=tcp,FromPort=5432,ToPort=5432,UserIdGroupPairs=[{GroupId=$web}]"
ec2 authorize-security-group-ingress --group-id "$web" --ip-permissions 'IpProtocol=tcp,FromPort=443,ToPort=443,IpRanges=[{CidrIp=0.0.0.0/0}]'
check "AWS: a duplicate rule fails with InvalidPermission.Duplicate"
ec2 describe-security-group-rules --filters "Name=group-id,Values=$db" --query 'SecurityGroupRules[].[SecurityGroupRuleId,IsEgress,IpProtocol,FromPort,ToPort,CidrIpv4,ReferencedGroupInfo.GroupId]'
rule="$(id describe-security-group-rules --filters "Name=group-id,Values=$web" --query 'SecurityGroupRules[?!IsEgress]|[0].SecurityGroupRuleId')"
ec2 modify-security-group-rules --group-id "$web" --security-group-rules "SecurityGroupRuleId=$rule,SecurityGroupRule={IpProtocol=tcp,FromPort=8443,ToPort=8443,CidrIpv4=10.0.0.0/8,Description=changed}"
ec2 update-security-group-rule-descriptions-ingress --group-id "$web" --ip-permissions 'IpProtocol=tcp,FromPort=8443,ToPort=8443,IpRanges=[{CidrIp=10.0.0.0/8,Description=renamed}]'
ec2 describe-security-group-rules --security-group-rule-ids "$rule" --query 'SecurityGroupRules[0].[FromPort,CidrIpv4,Description]'
ec2 describe-security-groups --filters "Name=ip-permission.group-id,Values=$web" --query 'SecurityGroups[].GroupId'
check "AWS: filtering by ip-permission.group-id finds the groups that reference another"
ec2 delete-security-group --group-id "$web"
check "AWS: deleting a referenced group fails with DependencyViolation"

step "Network interfaces in the VPC (the NAT gateway and endpoint may own some)"
ec2 describe-network-interfaces --filters "Name=vpc-id,Values=$vpc" --query 'NetworkInterfaces[].[NetworkInterfaceId,InterfaceType,SubnetId,PrivateIpAddress,RequesterManaged]'
check "AWS: a NAT gateway has a requester-managed interface (InterfaceType nat_gateway)"

step "Tags: CreateTags, DeleteTags, DescribeTags, filter by tag and by stack"
ec2 create-tags --resources "$vpc" "$pub" --tags Key=team,Value=x Key=aws:cloudformation:stack-name,Value=fake
check "AWS: tags starting with aws: are reserved; this should fail"
ec2 create-tags --resources "$vpc" "$pub" --tags Key=team,Value=x
ec2 describe-tags --filters "Name=resource-id,Values=$vpc" --query 'Tags[].[Key,Value]'
ec2 describe-subnets --filters "Name=tag:team,Values=x" --query 'Subnets[].SubnetId'
ec2 delete-tags --resources "$pub" --tags Key=team
ec2 describe-subnets --filters Name=tag:team,Values=x --query 'Subnets[].SubnetId'

step "Pagination: DescribeVpcs and DescribeSubnets with MaxResults 5"
for i in 1 2 3 4 5 6; do aws ec2 create-vpc --cidr-block "10.$((100 + i)).0.0/16" --output text --query Vpc.VpcId; done >/tmp/probe-ec2-extra
page="$(aws ec2 describe-vpcs --max-results 5 --no-paginate --output json)"
echo "$page" | jq '{count: (.Vpcs | length), next: .NextToken}'
check "AWS: 5 VPCs and a NextToken"

step "DeleteVpc while it has dependencies (AWS: DependencyViolation)"
ec2 delete-vpc --vpc-id "$vpc"

step "Tear down in AWS's documented order"
ec2 delete-vpc-endpoints --vpc-endpoint-ids "$vpce"
ec2 delete-nat-gateway --nat-gateway-id "$nat"
for i in 1 2 3 4 5 6; do
  state="$(id describe-nat-gateways --nat-gateway-ids "$nat" --query 'NatGateways[0].State')"
  echo "nat state: $state"; [ "$state" = deleted ] && break; sleep 2
done
ec2 release-address --allocation-id "$eip"
ec2 delete-security-group --group-id "$db"
ec2 delete-security-group --group-id "$web"
ec2 detach-internet-gateway --internet-gateway-id "$igw" --vpc-id "$vpc"
ec2 delete-internet-gateway --internet-gateway-id "$igw"
ec2 delete-subnet --subnet-id "$pub"
ec2 delete-subnet --subnet-id "$priv"
ec2 delete-route-table --route-table-id "$rtb"
ec2 delete-route-table --route-table-id "$rtb2"
ec2 delete-route-table --route-table-id "$prt"
ec2 delete-vpc --vpc-id "$vpc"
check "AWS: succeeds once only the main route table, default SG and default NACL remain"
ec2 describe-vpcs --vpc-ids "$vpc"
while read -r v; do ec2 delete-vpc --vpc-id "$v" >/dev/null; done </tmp/probe-ec2-extra
rm -f /tmp/probe-ec2-extra

step "Delete the default VPC, then CreateDefaultVpc"
def="$(id describe-vpcs --filters Name=is-default,Values=true --query 'Vpcs[0].VpcId')"
echo "default=$def"
ec2 delete-vpc --vpc-id "$def"
check "AWS: fails while the default subnets and gateway exist"
ec2 create-default-vpc
check "AWS: DefaultVpcAlreadyExists while one exists"
```

## Plan

### Operations

- **Core:** as now (DescribeVpcs, DescribeSubnets, DescribeRouteTables,
  DescribeInternetGateways, the security group calls), read together for the map.
- **Left out:** NAT gateways, Elastic IPs and endpoints as their own lists, delete everything
  in a VPC, a search across VPCs, rules edited in place, a VPC-and-subnets create form, the
  default VPC recreated. Next iterations.

### Workflows

- See what a stack's network is and whether it's wired right: subnets by availability zone,
  each public, private or isolated from its route table, with the table and its next hops, on
  the VPC's Map tab.
- Go from a VPC to the stack that made it, from its details.
- Copy a VPC's or subnet's ID for a template or a call.

### Layouts

A. **A Map tab first on the VPC page (recommended),** columns by availability zone, the other
   tabs as now; Stack in the details.

B. **A diagram** with lines from subnets to tables to gateways (AWS's resource map). Lines are
   costly to lay out and read no better than the hops written on each subnet.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). No new term;
`@aws-sdk/client-ec2` was already a dev dependency.

## Build

Built 2026-12-19, layout A.

- `features/vpc/network-map.ts`: the table that routes a subnet (its own, else the main one),
  its kind from the IPv4 default route (internet gateway: public; anything else: private; none:
  isolated), columns by zone. `map-section.tsx`: the Map tab.
- `api/vpc`: `stackTag`, and `stack` on VPCs (subnets had one too, until it was dropped as
  nothing showed it). `vpc-page.tsx`: Map first, Stack
  linked to CloudFormation, the VPC ID copied.
- Tests: `test/vpc-network-map.test.ts`, the stack tag in `test/vpc-map.test.ts`. Smoke: the map
  empty at first, then the subnet public through the main table's route to the gateway.

Left for the next iteration: NAT gateways, Elastic IPs and endpoints; delete everything in a VPC;
a search across VPCs; rules edited in place with presets; the create-with-subnets form.

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
