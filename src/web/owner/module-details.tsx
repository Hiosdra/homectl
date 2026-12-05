// Integration-module requests (for example UniFi) in Needs you. The title is the
// plain impact the module planned ("Restart device aa:bb:... on unifi?"); the
// exact request and its body sit under Details. The broker refuses secret
// fields, so the body holds none.
import type { PendingOperation } from "./api";

export interface ModuleRequest {
  id: string;
  request: { method?: string; path?: string; body?: unknown };
}

export function moduleRequestLine(module: ModuleRequest): string {
  const { method, path } = module.request;
  return `${module.id} ${method ?? ""} ${path ?? ""}`.trim();
}

export function ModuleDetailRows({
  operation,
}: {
  operation: PendingOperation;
}) {
  const module = operation.module as ModuleRequest | undefined;
  if (module === undefined) return null;
  const body = module.request.body;
  return (
    <>
      <dt>Area</dt>
      <dd>{operation.area ?? module.id}</dd>
      <dt>Request</dt>
      <dd>
        <span className="mono">{moduleRequestLine(module)}</span>
      </dd>
      {body !== undefined ? (
        <>
          <dt>Body</dt>
          <dd>
            <pre className="mono">{JSON.stringify(body, null, 2)}</pre>
          </dd>
        </>
      ) : null}
    </>
  );
}
