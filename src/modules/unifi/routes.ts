// UniFi Network requests with known behavior get a specific approval policy.
// Other site requests use the owner-only policy. Paths are relative to the site:
// "stat/device" is the classic API (/proxy/network/api/s/<site>/...), and a "v2/"
// prefix is the newer one (/proxy/network/v2/api/site/<site>/...).
import type { Classification, Risk } from "../../core/contracts";
import { HomectlError } from "../../types";
import type { ModulePlan } from "../types";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type UnifiMethod = (typeof METHODS)[number];
export type UnifiMode = "read-only" | "read-write";

export interface UnifiRequest {
  method: UnifiMethod;
  path: string;
  body?: Record<string, unknown>;
}

const ID = "[0-9a-f]{24}";
const CLIENT_PATH = new RegExp(
  `^rest/user/(?:${ID}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$`,
);
const MAC = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/;
const BODY_LIMIT = 64 * 1024;
const SITE_PATH =
  /^(?:stat|rest|cmd|v2)\/[a-z0-9][a-z0-9_:-]*(?:\/[a-z0-9][a-z0-9_:-]*)*$/;
const COMMAND_PATH = /(?:^|\/)cmd(?:\/|$)/;
const PRIVATE_RESOURCE =
  /(?:^|\/)(?:accounts?|admins?|auth|credentials?|sessions?|tokens?|api[-_]?keys?)(?:\/|$)/;
export const UNIFI_SECRET_KEY =
  /^x_|password|passphrase|secret|token|psk|api[-_]?key|private[-_]?key|cookie|authorization/i;

const READS: [RegExp, string, string][] = [
  [/^stat\/health$/, "Read network health", "Network"],
  [/^stat\/sysinfo$/, "Read the controller's system info", "Network"],
  [/^stat\/device$/, "List network devices", "Devices"],
  [/^stat\/device\/[0-9a-f:]{17}$/, "Read one network device", "Devices"],
  [/^stat\/sta$/, "List connected clients", "Clients"],
  [/^stat\/alarm$/, "List alarms", "Network"],
  [/^rest\/user$/, "List known clients", "Clients"],
  [/^rest\/networkconf$/, "List networks and VLANs", "Networks"],
  [/^rest\/wlanconf$/, "List Wi-Fi networks", "Wi-Fi"],
  [/^rest\/firewallrule$/, "List firewall rules", "Firewall"],
  [/^rest\/firewallgroup$/, "List firewall groups", "Firewall"],
  [/^rest\/portconf$/, "List port profiles", "Ports"],
  [/^rest\/portforward$/, "List port forwards", "Firewall"],
  [/^rest\/routing$/, "List static routes", "Routing"],
  [/^rest\/setting$/, "Read controller settings", "Settings"],
  [/^v2\/firewall-policies$/, "List firewall policies", "Firewall"],
  [/^v2\/firewall\/zone$/, "List firewall zones", "Firewall"],
  [/^v2\/trafficrules$/, "List traffic rules", "Firewall"],
];

// Configuration collections: create (POST), change (PUT <id>), delete (DELETE <id>).
// Every change here can interrupt connectivity, so only the owner may approve it.
const CONFIG: Record<string, [string, string]> = {
  "rest/networkconf": ["network", "Networks"],
  "rest/wlanconf": ["Wi-Fi network", "Wi-Fi"],
  "rest/firewallrule": ["firewall rule", "Firewall"],
  "rest/firewallgroup": ["firewall group", "Firewall"],
  "rest/portconf": ["port profile", "Ports"],
  "rest/portforward": ["port forward", "Firewall"],
  "rest/routing": ["static route", "Routing"],
  "v2/firewall-policies": ["firewall policy", "Firewall"],
  "v2/trafficrules": ["traffic rule", "Firewall"],
};

const DEVICE_COMMANDS: Record<string, [string, Risk]> = {
  restart: ["Restart device", "R2"],
  "power-cycle": ["Power-cycle a PoE port on device", "R2"],
  "set-locate": ["Blink the locate LED on device", "R1"],
  "unset-locate": ["Stop the locate LED on device", "R1"],
  upgrade: ["Upgrade the firmware on device", "R3"],
};
const CLIENT_COMMANDS: Record<string, [string, Risk]> = {
  "block-sta": ["Block client", "R2"],
  "unblock-sta": ["Unblock client", "R2"],
  "kick-sta": ["Disconnect client", "R2"],
  "authorize-guest": ["Let guest client online", "R2"],
  "unauthorize-guest": ["Take guest client offline", "R2"],
};

function refuse(message: string): never {
  throw new HomectlError(2, message);
}

// UniFi often marks secrets with an x_ prefix. Agents never send secret fields.
function hasSecretKey(value: unknown, depth = 0): boolean {
  if (depth > 12) return true;
  if (Array.isArray(value))
    return value.some((v) => hasSecretKey(v, depth + 1));
  if (value === null || typeof value !== "object") return false;
  return Object.entries(value).some(
    ([key, v]) => UNIFI_SECRET_KEY.test(key) || hasSecretKey(v, depth + 1),
  );
}

export function validateUnifiRequest(
  input: Record<string, unknown>,
): UnifiRequest {
  const { method, path, body } = input;
  if (
    typeof method !== "string" ||
    !(METHODS as readonly string[]).includes(method)
  )
    refuse("method must be GET, POST, PUT, PATCH or DELETE");
  if (
    typeof path !== "string" ||
    path.length > 200 ||
    path !== path.trim() ||
    !SITE_PATH.test(path)
  )
    refuse("path must be a UniFi site path such as stat/device");
  if (body !== undefined) {
    if (body === null || typeof body !== "object" || Array.isArray(body))
      refuse("body must be a JSON object");
    if (JSON.stringify(body).length > BODY_LIMIT) refuse("body is too large");
    if (hasSecretKey(body))
      refuse(
        "Secrets are never accepted. Set passwords and keys in UniFi itself.",
      );
  }
  if (method === "GET" && body !== undefined) refuse("A read takes no body");
  return {
    method: method as UnifiMethod,
    path,
    ...(body === undefined ? {} : { body: body as Record<string, unknown> }),
  };
}

interface Shape {
  impact: string;
  classification: Classification;
  risk: Risk;
  ownerOnly: boolean;
  area: string;
}

function command(request: UnifiRequest): Shape | undefined {
  if (request.method !== "POST") return undefined;
  const table =
    request.path === "cmd/devmgr"
      ? DEVICE_COMMANDS
      : request.path === "cmd/stamgr"
        ? CLIENT_COMMANDS
        : undefined;
  if (!table) return undefined;
  const body = request.body ?? {};
  const cmd = body.cmd;
  if (
    typeof cmd !== "string" ||
    cmd !== cmd.trim() ||
    !/^[a-z0-9][a-z0-9_-]*$/.test(cmd)
  )
    refuse("Give the UniFi command name in body.cmd");
  const entry = Object.hasOwn(table, cmd) ? table[cmd] : undefined;
  if (!entry) return undefined;
  const mac = body.mac;
  if (typeof mac !== "string" || !MAC.test(mac))
    refuse("Give the device or client MAC address as aa:bb:cc:dd:ee:ff");
  const allowed = new Set(["cmd", "mac"]);
  if (cmd === "power-cycle") {
    allowed.add("port_idx");
    if (!Number.isInteger(body.port_idx) || (body.port_idx as number) < 1)
      refuse("power-cycle needs port_idx, the port number");
  }
  if (cmd === "authorize-guest") {
    for (const key of ["minutes", "up", "down", "bytes"]) allowed.add(key);
  }
  if (Object.keys(body).some((key) => !allowed.has(key))) return undefined;
  const port = cmd === "power-cycle" ? ` port ${body.port_idx}` : "";
  return {
    impact: `${entry[0]} ${mac}${port}`,
    classification: "mutation",
    risk: entry[1],
    ownerOnly: false,
    area: request.path === "cmd/devmgr" ? "Devices" : "Clients",
  };
}

function config(request: UnifiRequest): Shape | undefined {
  for (const [collection, [noun, area]] of Object.entries(CONFIG)) {
    const create = request.path === collection;
    const one = new RegExp(`^${collection}/${ID}$`).test(request.path);
    if (!create && !one) continue;
    if (create && request.method !== "POST") return undefined;
    if (one && request.method !== "PUT" && request.method !== "DELETE")
      return undefined;
    if (request.method !== "DELETE" && request.body === undefined)
      refuse("This change needs a body");
    const id = one ? ` ${request.path.slice(collection.length + 1)}` : "";
    const verb =
      request.method === "POST"
        ? "Create a"
        : request.method === "PUT"
          ? "Change"
          : "Delete";
    return {
      impact: `${verb} ${noun}${id} (may interrupt the network)`,
      classification: request.method === "DELETE" ? "destructive" : "mutation",
      risk: "R4",
      ownerOnly: true,
      area,
    };
  }
  // Device settings, for example port overrides or a name.
  if (
    request.method === "PUT" &&
    new RegExp(`^rest/device/${ID}$`).test(request.path)
  ) {
    if (request.body === undefined) refuse("This change needs a body");
    return {
      impact: `Change device ${request.path.slice(12)} settings (may interrupt the network)`,
      classification: "mutation",
      risk: "R4",
      ownerOnly: true,
      area: "Devices",
    };
  }
  // A known client's name or fixed IP.
  if (request.method === "PUT" && CLIENT_PATH.test(request.path)) {
    if (request.body === undefined) refuse("This change needs a body");
    return {
      impact: `Change known client ${request.path.slice(10)}`,
      classification: "mutation",
      risk: "R3",
      ownerOnly: false,
      area: "Clients",
    };
  }
  return undefined;
}

function otherSiteRequest(request: UnifiRequest): Shape {
  if (
    PRIVATE_RESOURCE.test(request.path) ||
    (COMMAND_PATH.test(request.path) && request.method !== "POST")
  )
    refuse("This UniFi site resource cannot be requested through homectl");
  if (
    (request.method === "PUT" || request.method === "PATCH") &&
    request.body === undefined
  )
    refuse("This change needs a body");
  const read = request.method === "GET";
  return {
    impact: read
      ? `Read UniFi ${request.path}`
      : `${request.method} ${request.path} on UniFi (may interrupt the network)`,
    classification: read
      ? "inspect"
      : request.method === "DELETE"
        ? "destructive"
        : "mutation",
    risk: "R4",
    ownerOnly: true,
    area: "Network",
  };
}

export function parseUnifiMode(value: unknown = "read-write"): UnifiMode {
  if (value !== "read-only" && value !== "read-write")
    refuse("UniFi mode must be read-only or read-write");
  return value;
}

export function planUnifi(
  input: Record<string, unknown>,
  mode: UnifiMode = "read-write",
): ModulePlan {
  const request = validateUnifiRequest(input);
  if (mode === "read-only" && request.method !== "GET")
    throw new HomectlError(
      3,
      "UniFi is in Read only mode. To request changes, the owner can select Read-write in System, Integrations.",
    );
  let shape: Shape | undefined;
  if (request.method === "GET") {
    const read = READS.find(([pattern]) => pattern.test(request.path));
    if (read)
      shape = {
        impact: read[1],
        classification: "inspect",
        risk: "R1",
        ownerOnly: false,
        area: read[2],
      };
  } else shape = command(request) ?? config(request);
  shape ??= otherSiteRequest(request);
  return {
    request: { ...request },
    argv: ["unifi", request.method, request.path],
    ...shape,
  };
}
