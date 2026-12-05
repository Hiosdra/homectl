// Every built-in module. Adding one means adding it here, to the inventory schema
// and to the MCP tools; nothing is discovered at run time.
import { HomectlError, type Inventory } from "../types";
import { proxmoxModule } from "./proxmox";
import type { IntegrationModule } from "./types";
import { unifiModule } from "./unifi";

export const MODULES: readonly IntegrationModule[] = [
  proxmoxModule,
  unifiModule as unknown as IntegrationModule,
];

export function moduleById(id: string): IntegrationModule {
  const found = MODULES.find((m) => m.id === id);
  if (!found) throw new HomectlError(2, "Unknown integration module");
  return found;
}

// A module's stored settings without the switch.
export function storedSettings(
  inventory: Inventory,
  id: string,
): Record<string, unknown> | undefined {
  const stored = inventory.modules?.[id];
  if (stored === undefined) return undefined;
  const { enabled: _enabled, ...settings } = stored;
  return settings;
}

// Proxmox is on unless turned off, so existing setups keep working. Other
// modules are off until the owner turns them on.
export function moduleEnabled(inventory: Inventory, id: string): boolean {
  const stored = inventory.modules?.[id];
  return stored?.enabled ?? id === "proxmox";
}

// The module's parsed settings, or a refusal when it is off or not set up.
export function activeConfig(inventory: Inventory, id: string): unknown {
  const module = moduleById(id);
  if (!moduleEnabled(inventory, id))
    throw new HomectlError(
      3,
      `${module.title} is turned off. Turn it on in the panel under System, Integrations.`,
    );
  const settings = storedSettings(inventory, id);
  if (settings === undefined)
    throw new HomectlError(3, `${module.title} is not set up yet`);
  return module.parseConfig(settings);
}

// Names agents can be granted besides machines, for modules that are on.
export function moduleTargets(inventory: Inventory): string[] {
  return MODULES.filter(
    (m) => m.target !== undefined && moduleEnabled(inventory, m.id),
  ).map((m) => m.target as string);
}

export function moduleForTarget(target: string): IntegrationModule | undefined {
  return MODULES.find((m) => m.target === target);
}
