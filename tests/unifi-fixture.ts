// A public, self-signed test certificate (CN=unifi.test). Its private key was
// never kept: tests only parse it and pin it, the HTTP side is faked.
export const UNIFI_TEST_CERT = `-----BEGIN CERTIFICATE-----
MIIBfzCCASWgAwIBAgIUD0QWnqBkww/NRZ4L5at56fB9/JwwCgYIKoZIzj0EAwIw
FTETMBEGA1UEAwwKdW5pZmkudGVzdDAeFw0yNjExMjkwOTIwNTVaFw0zNjExMjYw
OTIwNTVaMBUxEzARBgNVBAMMCnVuaWZpLnRlc3QwWTATBgcqhkjOPQIBBggqhkjO
PQMBBwNCAASPNn2rb7C5jQDWoMa78XpWkvAGP99jlDW/aCKeWGcsFwUKTmNJMfVK
itSOQjecfBQHCBK8O53gFILlVsWmH3GNo1MwUTAdBgNVHQ4EFgQU7E/rY1Pv5irq
+NNqMfnUAFC1aX4wHwYDVR0jBBgwFoAU7E/rY1Pv5irq+NNqMfnUAFC1aX4wDwYD
VR0TAQH/BAUwAwEB/zAKBggqhkjOPQQDAgNIADBFAiBLA9PQpL4dUFX9ATjcE+8D
5j+I9EhUgeT6zpxci99MLgIhAIkJDeDZBaieeyxRxmQXCURSL4RHj6DoF4bXFKIn
y95j
-----END CERTIFICATE-----
`;

export interface FakeCall {
  method: string;
  path: string;
  headers: Record<string, string>;
  body?: unknown;
  tls?: unknown;
}

// A fake UniFi OS console: login sets a cookie and a CSRF token; every API call
// must carry both. Answers come from the given table, keyed by path.
export function fakeConsole(
  answers: Record<string, unknown> = {},
  options: { loginStatus?: number; status?: number } = {},
) {
  const calls: FakeCall[] = [];
  const fetcher = async (
    url: string,
    init: RequestInit & { tls?: unknown },
  ): Promise<Response> => {
    const path = new URL(url).pathname;
    const headers = Object.fromEntries(
      Object.entries((init.headers ?? {}) as Record<string, string>).map(
        ([k, v]) => [k.toLowerCase(), v],
      ),
    );
    calls.push({
      method: String(init.method),
      path,
      headers,
      ...(init.body ? { body: JSON.parse(String(init.body)) } : {}),
      tls: init.tls,
    });
    if (path === "/api/auth/login") {
      const status = options.loginStatus ?? 200;
      return new Response("{}", {
        status,
        headers:
          status === 200
            ? {
                "set-cookie": "TOKEN=abc; Path=/; HttpOnly",
                "x-csrf-token": "csrf-1",
              }
            : {},
      });
    }
    if (path === "/api/auth/logout") return new Response("{}");
    if (headers.cookie !== "TOKEN=abc" || headers["x-csrf-token"] !== "csrf-1")
      return new Response("{}", { status: 401 });
    return new Response(
      JSON.stringify({ meta: { rc: "ok" }, data: answers[path] ?? [] }),
      { status: options.status ?? 200 },
    );
  };
  return { calls, fetcher };
}
