// HTTPS client for a UniFi OS console (Dream Router, Cloud Gateway, ...). It logs
// in with a local account from the vault, sends one request, and logs out. The
// console's own certificate is pinned: homectl trusts exactly the certificate the
// owner confirmed in the panel, and nothing else.
import { X509Certificate } from "node:crypto";
import { readFile } from "node:fs/promises";
import { connect } from "node:tls";
import { HomectlError, type ProcessResult } from "../../types";
import type { ModuleContext, ModuleFetch } from "../types";
import { UNIFI_SECRET_KEY, type UnifiMode, type UnifiRequest } from "./routes";

export interface UnifiConfig {
  url: string;
  mode: UnifiMode;
  site: string;
  cert_file: string;
  cert_sha256: string;
  credential_entry: string;
}

export interface PresentedCertificate {
  sha256: string;
  pem: string;
  subject: string;
  validTo: string;
}

const TIMEOUT_MS = 15_000;

export function certificateDigest(pem: string): string {
  return new X509Certificate(pem).fingerprint256
    .replaceAll(":", "")
    .toLowerCase();
}

// Reads the certificate the console presents, without trusting it. The owner
// compares the fingerprint with the one UniFi shows before it is saved.
export function presentedCertificate(
  url: string,
  timeoutMs = TIMEOUT_MS,
): Promise<PresentedCertificate> {
  const target = new URL(url);
  return new Promise((resolve, reject) => {
    const socket = connect({
      host: target.hostname,
      port: Number(target.port || 443),
      servername: /^[\d.]+$/.test(target.hostname)
        ? undefined
        : target.hostname,
      rejectUnauthorized: false,
    });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new HomectlError(5, "The UniFi console did not answer in time"));
    }, timeoutMs);
    socket.once("secureConnect", () => {
      clearTimeout(timer);
      const raw = socket.getPeerCertificate()?.raw;
      socket.end();
      if (!raw) {
        reject(new HomectlError(5, "The UniFi console sent no certificate"));
        return;
      }
      const body = Buffer.from(raw)
        .toString("base64")
        .replace(/(.{64})/g, "$1\n");
      const pem = `-----BEGIN CERTIFICATE-----\n${body.trimEnd()}\n-----END CERTIFICATE-----\n`;
      const cert = new X509Certificate(pem);
      // Pinning trusts exactly one certificate, which works only when it signs
      // itself, as UniFi's own certificate does.
      if (!cert.checkIssued(cert)) {
        reject(
          new HomectlError(
            3,
            "This console uses a certificate signed by another authority. homectl supports only UniFi's own certificate; remove the custom certificate in UniFi or use the console's address that serves it.",
          ),
        );
        return;
      }
      resolve({
        sha256: certificateDigest(pem),
        pem,
        subject: cert.subject.replaceAll("\n", ", "),
        validTo: cert.validTo,
      });
    });
    socket.once("error", () => {
      clearTimeout(timer);
      reject(
        new HomectlError(5, "Could not reach the UniFi console over HTTPS"),
      );
    });
  });
}

// Hides secret-looking values in what the console returns.
export function redactUnifi(value: unknown, depth = 0): unknown {
  if (depth > 20) return "[hidden]";
  if (Array.isArray(value)) return value.map((v) => redactUnifi(v, depth + 1));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, v]) => [
      key,
      UNIFI_SECRET_KEY.test(key) ? "[hidden]" : redactUnifi(v, depth + 1),
    ]),
  );
}

function sitePath(config: UnifiConfig, path: string): string {
  const site = encodeURIComponent(config.site);
  return path.startsWith("v2/")
    ? `/proxy/network/v2/api/site/${site}/${path.slice(3)}`
    : `/proxy/network/api/s/${site}/${path}`;
}

export async function runUnifi(
  config: UnifiConfig,
  request: UnifiRequest,
  ctx: ModuleContext,
): Promise<ProcessResult> {
  const pem = await readFile(config.cert_file, "utf8").catch(() => {
    throw new HomectlError(
      3,
      "The saved UniFi certificate is missing; set it up again in the panel",
    );
  });
  if (certificateDigest(pem) !== config.cert_sha256)
    throw new HomectlError(
      3,
      "The saved UniFi certificate does not match its fingerprint",
    );
  const fetcher: ModuleFetch = ctx.fetcher ?? ((url, init) => fetch(url, init));
  // The pinned certificate is the only trust anchor. Its name is not checked:
  // consoles are reached by address and present a self-signed certificate.
  const tls = { ca: pem, checkServerIdentity: () => undefined };
  const credentials = await ctx.credentials(config.credential_entry);
  const base = new URL(config.url);
  const send = (path: string, init: RequestInit) =>
    fetcher(new URL(path, base).toString(), {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      tls,
    });

  const login = await send("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      username: credentials.username,
      password: credentials.password,
      rememberMe: false,
    }),
  }).catch(() => {
    throw new HomectlError(
      5,
      "Could not reach the UniFi console, or it no longer presents the certificate saved in Integrations",
    );
  });
  if (!login.ok)
    return {
      exitCode: 1,
      stdout: "",
      stderr: `UniFi sign-in failed (HTTP ${login.status}). Check the account in Integrations.`,
    };
  const cookie = login.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .filter((value): value is string => Boolean(value))
    .join("; ");
  const csrf = login.headers.get("x-csrf-token") ?? undefined;
  const session = {
    cookie,
    ...(csrf ? { "x-csrf-token": csrf } : {}),
  };
  try {
    const response = await send(sitePath(config, request.path), {
      method: request.method,
      headers: {
        ...session,
        accept: "application/json",
        ...(request.body ? { "content-type": "application/json" } : {}),
      },
      ...(request.body ? { body: JSON.stringify(request.body) } : {}),
    });
    if (!response.ok)
      return {
        exitCode: 1,
        stdout: "",
        stderr: `UniFi returned HTTP ${response.status}`,
      };
    // Some successful writes have no body. A nonempty reply must be JSON.
    const text = await response.text();
    let parsed: { data?: unknown; meta?: { rc?: unknown } } | null = null;
    if (text.trim()) {
      try {
        parsed = JSON.parse(text);
      } catch {
        return {
          exitCode: 1,
          stdout: "",
          stderr:
            "UniFi returned a non-JSON response. Check the operation result before retrying.",
        };
      }
    }
    if (parsed?.meta?.rc === "error")
      return { exitCode: 1, stdout: "", stderr: "UniFi rejected the request" };
    const data =
      parsed && typeof parsed === "object" && "data" in parsed
        ? parsed.data
        : parsed;
    return {
      exitCode: 0,
      stdout: JSON.stringify(redactUnifi(data)),
      stderr: "",
    };
  } finally {
    await send("/api/auth/logout", {
      method: "POST",
      headers: { ...session, accept: "application/json" },
    }).catch(() => undefined);
  }
}

// Test button: signs in and reads the site's health. Never changes anything.
export async function checkUnifi(config: UnifiConfig, ctx: ModuleContext) {
  try {
    const result = await runUnifi(
      config,
      { method: "GET", path: "stat/health" },
      ctx,
    );
    return result.exitCode === 0
      ? { ok: true, detail: "Signed in and read the network health." }
      : { ok: false, detail: result.stderr };
  } catch (error) {
    return {
      ok: false,
      detail:
        error instanceof HomectlError
          ? error.message
          : "Could not reach the UniFi console",
    };
  }
}
