# MAAS Network Canvas

[Live application](https://maas-network-canvas-production.up.railway.app/)

MAAS Network Canvas is a browser-based editor for designing MAAS network topologies and exporting the design as either a MAAS CLI script or Terraform configuration. It models fabrics, VLANs, spaces, subnets, IP ranges, rack-controller DHCP assignments, and DHCP relay relationships.

The editor validates the topology before export. Designs are stored in browser local storage and can be saved to or restored from versioned JSON files. The browser does not create MAAS objects directly; run the generated CLI script or apply the Terraform configuration to make changes in MAAS.

## Features

- Arrange topology components on a visual canvas and connect them with typed relationships.
- Configure VLAN IDs, MTUs, spaces, DHCP rack controllers, subnet gateways and DNS servers, MAAS subnet flags, and IP ranges.
- Define both **dynamic** and **reserved** IP ranges, including comments.
- Review validation errors and warnings before exporting.
- Export a Bash script using the MAAS CLI or Terraform using the `canonical/maas` provider.
- Save and import designs as JSON, or keep working from browser local storage.

Switches are documentation-only: MAAS does not model them as network resources, so exports use them only for context/comments.

## Topology model

| Component | Purpose |
| --- | --- |
| Rack controller | Selects the MAAS rack controller that serves DHCP on a VLAN. |
| Switch | Documents physical switching; not created in MAAS. |
| Fabric | Groups VLANs into an L2 domain. |
| VLAN | Defines VID, MTU, optional space, DHCP settings, and relay relationships. VID `0` is the untagged VLAN MAAS creates with each fabric. |
| Space | Groups VLANs by network purpose. |
| Subnet | Defines CIDR, name, gateway, DNS servers, managed allocation, DNS/proxy flags, description, and IP ranges. |

Connections express these relationships:

| Connection | Meaning |
| --- | --- |
| Switch → fabric | The switch carries the fabric; documentation only. |
| Fabric → VLAN | The VLAN belongs to the fabric. |
| VLAN → subnet | The subnet is hosted on the VLAN. |
| Space → VLAN | The VLAN belongs to the space. |
| Rack controller → VLAN | Selects a DHCP-serving rack controller; the connected rack is primary or secondary. |
| Relayed VLAN → serving VLAN | Configures the relay VLAN reference in MAAS. |

## Run locally

Requires Node.js and npm.

```sh
npm install
npm run dev
```

Open the URL printed by Vite (the project defaults to `http://localhost:8080`).

Build and preview the production bundle with:

```sh
npm run build
npm run preview
```

## Design workflow

1. Add components from the left panel, or load the example topology.
2. Connect component handles to express fabric, VLAN, subnet, space, rack, and relay relationships.
3. Select each node to edit its properties. Use **Suggest** or **Add** in a subnet’s IP ranges section to define address pools.
4. Resolve validation errors in the Design panel. Warnings identify designs that may be rejected or only partially exported.
5. Select **Export**, then choose **MAAS CLI script** or **Terraform**.
6. Save the design as JSON when you need a portable backup or want to share it.

The editor persists the current design in local storage for the current browser origin. JSON files are versioned (`version: 1`) and can be imported through the toolbar.

## MAAS CLI export

The generated `maas-network.sh` requires the MAAS CLI and `jq`. Log in before running it:

```sh
maas login admin http://<maas-host>:5240/MAAS <api-key>
chmod +x maas-network.sh
PROFILE=admin ./maas-network.sh
```

The profile must have permission to create network objects. Rack-controller hostnames in the design must match registered MAAS rack controllers. Run the script against a MAAS that does not already contain the objects it creates; inspect existing fabrics, spaces, VLANs, and subnet CIDRs first.

For a VLAN with MAAS DHCP enabled, the selected rack controller must already have a MAAS interface attached to that VLAN. The export selects the DHCP rack controller but does not create or reassign rack-controller interfaces. The interface requirement is also shown in the editor and generated script.

MAAS stores the DHCP relay VLAN relationship but does not run the relay service. Configure a router or other DHCP relay agent to forward requests to the serving network; the generated exports include this prerequisite.

## Terraform export

The generated `main.tf` uses the Canonical provider (`canonical/maas`, `~> 2.0`). Supply the MAAS API URL and a sensitive API key through Terraform variables, then initialize, review, and apply:

```sh
export TF_VAR_maas_api_url='http://<maas-host>:5240/MAAS'
export TF_VAR_maas_api_key='<maas-api-key>'
terraform init
terraform plan
terraform apply
```

Do not commit API keys or other credentials. Use your normal secret-management mechanism for production deployments.

Rack controllers referenced by the design must already exist in MAAS, and their interfaces must be attached to VLANs where they serve DHCP. Terraform reads those rack controllers as data sources; it does not create controllers or configure their interfaces.

### Terraform provider limitations

The provider schema does not expose MAAS description fields or the subnet `managed` attribute. The generated configuration emits warnings when non-empty descriptions or `managed=false` are present; those values are not applied by Terraform (`managed=false` falls back to MAAS’s managed default). VID `0` is read as a data source because MAAS creates it with the fabric; the generated file includes a manual MAAS CLI instruction for supported VID `0` properties. The CLI export supports descriptions and the `managed` flag directly.

## MAAS references

- [Install MAAS](https://canonical.com/maas/docs/3.8/how-to-guides/get-started/install-maas/)
- [Configure MAAS DHCP](https://canonical.com/maas/docs/3.8/how-to-guides/get-started/configure-maas/)
- [MAAS CLI IP range reference](https://canonical.com/maas/docs/3.8/reference/cli-reference/iprange/)
- [Canonical Terraform provider](https://registry.terraform.io/providers/canonical/maas/latest)
