// Proxmox as a module. Its settings stay on the providers in the inventory (set up
// with `home-ctl owner proxmox-api`), and its requests keep their own path in the
// broker (proxmox-plan.ts). The module adds the on/off switch: when it is off,
// the proxmox tool refuses and qm or pct still work through exec.
import { HomectlError } from "../types";
import type { IntegrationModule } from "./types";

export const proxmoxModule: IntegrationModule = {
  id: "proxmox",
  title: "Proxmox API",
  summary:
    "Lets assistants use the Proxmox API for guests, storage and the node, instead of qm and pct over SSH. Set up each Proxmox host's API with home-ctl owner proxmox-api.",
  fields: [],
  parseConfig(raw) {
    if (Object.keys(raw).length > 0)
      throw new HomectlError(
        2,
        "Proxmox settings live on the providers in the inventory",
      );
    return {};
  },
};
