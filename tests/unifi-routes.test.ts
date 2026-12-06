import { describe, expect, test } from "bun:test";
import { planUnifi } from "../src/modules/unifi/routes";
import { HomectlError } from "../src/types";

const MAC = "aa:bb:cc:dd:ee:ff";
const ID = "0123456789abcdef01234567";

function refusal(input: Record<string, unknown>): string {
  try {
    planUnifi(input);
  } catch (error) {
    expect(error).toBeInstanceOf(HomectlError);
    return (error as Error).message;
  }
  throw new Error("expected a refusal");
}

describe("UniFi request table", () => {
  test.each([
    "stat/health",
    "stat/device",
    `stat/device/${MAC}`,
    "stat/sta",
    "rest/networkconf",
    "rest/wlanconf",
    "rest/firewallrule",
    "rest/portconf",
    "v2/firewall-policies",
  ])("GET %s is a plain read", (path) => {
    const plan = planUnifi({ method: "GET", path });
    expect(plan.classification).toBe("inspect");
    expect(plan.risk).toBe("R1");
    expect(plan.ownerOnly).toBe(false);
    expect(plan.argv).toEqual(["unifi", "GET", path]);
  });

  test("device and client commands wait for approval", () => {
    expect(
      planUnifi({
        method: "POST",
        path: "cmd/devmgr",
        body: { cmd: "restart", mac: MAC },
      }),
    ).toMatchObject({
      impact: `Restart device ${MAC}`,
      classification: "mutation",
      risk: "R2",
      ownerOnly: false,
      area: "Devices",
    });
    expect(
      planUnifi({
        method: "POST",
        path: "cmd/devmgr",
        body: { cmd: "power-cycle", mac: MAC, port_idx: 5 },
      }).impact,
    ).toBe(`Power-cycle a PoE port on device ${MAC} port 5`);
    expect(
      planUnifi({
        method: "POST",
        path: "cmd/stamgr",
        body: { cmd: "block-sta", mac: MAC },
      }).area,
    ).toBe("Clients");
    expect(
      planUnifi({
        method: "POST",
        path: "cmd/devmgr",
        body: { cmd: "upgrade", mac: MAC },
      }).risk,
    ).toBe("R3");
  });

  test("network, Wi-Fi and firewall changes are owner-only R4; delete is destructive", () => {
    const change = planUnifi({
      method: "PUT",
      path: `rest/networkconf/${ID}`,
      body: { vlan: 51 },
    });
    expect(change).toMatchObject({
      classification: "mutation",
      risk: "R4",
      ownerOnly: true,
      area: "Networks",
    });
    expect(change.impact).toContain("may interrupt the network");
    expect(
      planUnifi({
        method: "POST",
        path: "rest/firewallrule",
        body: { name: "x" },
      }).ownerOnly,
    ).toBe(true);
    const removal = planUnifi({
      method: "DELETE",
      path: `v2/firewall-policies/${ID}`,
    });
    expect(removal.classification).toBe("destructive");
    expect(removal.risk).toBe("R4");
    expect(
      planUnifi({
        method: "PUT",
        path: `rest/device/${ID}`,
        body: { name: "sw" },
      }).ownerOnly,
    ).toBe(true);
    expect(
      planUnifi({
        method: "PUT",
        path: `rest/user/${ID}`,
        body: { name: "tv" },
      }),
    ).toMatchObject({ risk: "R3", ownerOnly: false });
  });

  test("Read only permits GET requests and blocks changes", () => {
    expect(
      planUnifi({ method: "GET", path: "stat/health" }, "read-only"),
    ).toMatchObject({
      classification: "inspect",
      risk: "R1",
    });
    expect(() =>
      planUnifi(
        {
          method: "POST",
          path: "cmd/devmgr",
          body: { cmd: "restart", mac: MAC },
        },
        "read-only",
      ),
    ).toThrow("Read only mode");
    expect(() =>
      planUnifi(
        { method: "PATCH", path: "v2/new-resource/1", body: { enabled: true } },
        "read-only",
      ),
    ).toThrow("Read only mode");
  });

  test("new site requests use the owner-only policy", () => {
    expect(
      planUnifi({ method: "GET", path: "v2/new-resource" }, "read-only"),
    ).toMatchObject({
      classification: "inspect",
      risk: "R4",
      ownerOnly: true,
    });
    expect(
      planUnifi({
        method: "PATCH",
        path: "v2/new-resource/1",
        body: { enabled: true },
      }),
    ).toMatchObject({
      classification: "mutation",
      risk: "R4",
      ownerOnly: true,
    });
    expect(
      planUnifi({ method: "DELETE", path: "rest/new-resource/1" }),
    ).toMatchObject({
      classification: "destructive",
      risk: "R4",
      ownerOnly: true,
    });
  });

  test("unrecognized commands and extra fields use the owner-only policy", () => {
    for (const body of [
      { cmd: "future-command", mac: MAC },
      { cmd: "restart", mac: MAC, extra: 1 },
      { cmd: "constructor", mac: MAC },
    ]) {
      expect(
        planUnifi({ method: "POST", path: "cmd/devmgr", body }),
      ).toMatchObject({
        risk: "R4",
        ownerOnly: true,
      });
    }
  });

  test("out-of-scope, malformed and secret-carrying requests are refused", () => {
    expect(refusal({ method: "GET", path: "rest/account" })).toContain(
      "cannot be requested",
    );
    expect(refusal({ method: "OPTIONS", path: "stat/device" })).toContain(
      "method",
    );
    expect(refusal({ method: "GET", path: "../api/auth" })).toContain("path");
    expect(refusal({ method: "GET", path: "stat//device" })).toContain("path");
    expect(refusal({ method: "GET", path: "stat/device", body: {} })).toContain(
      "no body",
    );
    expect(
      refusal({
        method: "POST",
        path: "cmd/devmgr",
        body: { cmd: "/adopt", mac: MAC },
      }),
    ).toContain("command name");
    expect(
      refusal({
        method: "POST",
        path: "cmd/devmgr",
        body: { cmd: "restart", mac: "x" },
      }),
    ).toContain("MAC");
    expect(refusal({ method: "GET", path: "stat/device\n" })).toContain("path");
    expect(
      refusal({
        method: "PUT",
        path: `rest/wlanconf/${ID}`,
        body: { name: "Home", nested: [{ x_passphrase: "hunter2" }] },
      }),
    ).toContain("Secrets are never accepted");
    expect(
      refusal({ method: "PUT", path: `rest/networkconf/${ID}` }),
    ).toContain("needs a body");
    expect(refusal({ method: "GET", path: "v2/cmd/devmgr" })).toContain(
      "cannot be requested",
    );
    expect(refusal({ method: "GET", path: "v2/clients/%2e%2e" })).toContain(
      "path",
    );
    expect(
      refusal({
        method: "POST",
        path: "rest/new-resource",
        body: { apiKey: "test-key" },
      }),
    ).toContain("Secrets are never accepted");
  });
});
