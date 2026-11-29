// Runs an approved integration-module operation. The module's settings must be
// the ones in force at approval, and the stored request must still plan to the
// same thing; otherwise nothing is sent. Nothing is retried.
import { dirname } from "node:path";
import { fingerprint } from "../control/canonical";
import { loadInventory } from "../inventory";
import { activeConfig, moduleById } from "../modules/registry";
import type {
  ModuleContext,
  ModuleCredentials,
  ModuleFetch,
} from "../modules/types";
import { HomectlError, type ProcessResult } from "../types";
import type { ModuleOperationRequest } from "./module-plan";

export interface ModulesPort {
  run(input: {
    operation: ModuleOperationRequest;
    moduleHash?: string;
  }): Promise<ProcessResult>;
}

export interface ModulesExecutorOptions {
  inventoryPath: string;
  credentials(entry: string): Promise<ModuleCredentials>;
  fetcher?: ModuleFetch;
}

export function moduleContext(options: ModulesExecutorOptions): ModuleContext {
  return {
    credentials: options.credentials,
    inventoryDirectory: dirname(options.inventoryPath),
    ...(options.fetcher ? { fetcher: options.fetcher } : {}),
  };
}

export function modulesExecutor(options: ModulesExecutorOptions): ModulesPort {
  return {
    async run({ operation, moduleHash }) {
      const module = moduleById(operation.id);
      if (!module.plan || !module.run)
        throw new HomectlError(3, `${module.title} has no requests to run`);
      const inventory = await loadInventory(options.inventoryPath);
      const config = activeConfig(inventory, operation.id) as Record<
        string,
        unknown
      >;
      if (fingerprint(inventory.modules?.[operation.id] ?? null) !== moduleHash)
        throw new HomectlError(
          3,
          `${module.title} settings changed since approval; submit a new request`,
        );
      const again = module.plan(operation.request, config);
      if (fingerprint(again.request) !== fingerprint(operation.request))
        throw new HomectlError(3, "The request changed since approval");
      return module.run(operation.request, config, moduleContext(options));
    },
  };
}
