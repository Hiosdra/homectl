// The UniFi Network module: reads, device and client actions, and owner-approved
// network configuration on one UniFi OS console, through a local account.
import { isAbsolute } from "node:path";
import { HomectlError } from "../../types";
import type { IntegrationModule } from "../types";
import { checkUnifi, runUnifi, type UnifiConfig } from "./client";
import { parseUnifiMode, planUnifi, validateUnifiRequest } from "./routes";

function text(
  raw: Record<string, unknown>,
  key: string,
  pattern: RegExp,
  message: string,
) {
  const value = raw[key];
  if (typeof value !== "string" || !pattern.test(value))
    throw new HomectlError(2, message);
  return value;
}

export function parseUnifiConfig(raw: Record<string, unknown>): UnifiConfig {
  const known = [
    "url",
    "site",
    "cert_file",
    "cert_sha256",
    "credential_entry",
    "mode",
  ];
  if (Object.keys(raw).some((key) => !known.includes(key)))
    throw new HomectlError(2, "Unknown UniFi setting");
  const url = text(
    raw,
    "url",
    /^https:\/\/[A-Za-z0-9.-]{1,253}(:[0-9]{1,5})?$/,
    "UniFi address must look like https://192.168.1.1",
  );
  const certFile = text(
    raw,
    "cert_file",
    /^.{1,512}$/,
    "UniFi certificate file is missing",
  );
  if (!isAbsolute(certFile))
    throw new HomectlError(
      2,
      "UniFi certificate file must be an absolute path",
    );
  return {
    url,
    mode: parseUnifiMode(raw.mode),
    site:
      raw.site === undefined
        ? "default"
        : text(
            raw,
            "site",
            /^[A-Za-z0-9_-]{1,64}$/,
            "UniFi site is a short name such as default",
          ),
    cert_file: certFile,
    cert_sha256: text(
      raw,
      "cert_sha256",
      /^[a-f0-9]{64}$/,
      "UniFi certificate fingerprint is missing",
    ),
    credential_entry: text(
      raw,
      "credential_entry",
      /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,127}$/,
      "Name the vault entry that holds the UniFi account",
    ),
  };
}

export const unifiModule: IntegrationModule<UnifiConfig> = {
  id: "unifi",
  title: "UniFi Network",
  summary:
    "Lets assistants inspect your UniFi network or request changes, depending on the access mode you choose.",
  target: "unifi",
  fields: [
    { key: "mode", label: "Access mode", kind: "choice", required: false },
    {
      key: "url",
      label: "Console address",
      kind: "url",
      required: true,
      placeholder: "https://192.168.1.1",
      help: "The address of your UniFi router or console.",
    },
    {
      key: "site",
      label: "Site",
      kind: "text",
      required: false,
      placeholder: "default",
      help: "Leave empty unless you run more than one site.",
    },
    {
      key: "credential_entry",
      label: "Account",
      kind: "secret-entry",
      required: true,
      help: "A local UniFi account made for homectl. Its name and password are kept in your homectl vault.",
    },
  ],
  parseConfig: parseUnifiConfig,
  plan: (input, config) => planUnifi(input, config.mode),
  run: (request, config, ctx) =>
    runUnifi(config, validateUnifiRequest(request), ctx),
  check: (config, ctx) => checkUnifi(config, ctx),
};
