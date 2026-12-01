// The stdio MCP server's route to the broker: it finds the running daemon and
// calls its agent API with this agent's client token. Discovery happens on
// every call, so a broker started after the MCP server still works.
import {
  callBroker,
  clientToken,
  connectHint,
  findEndpoint,
} from "../broker/client";
import { callWithWait } from "../broker/long-wait";
import type { Endpoint } from "../broker/paths";
import { HomectlError } from "../types";
import type { AgentPort } from "./tools";

export const NO_BROKER =
  "The homectl broker is not running. Start it with `home-ctl start` in a terminal the owner keeps open (or `home-ctl daemon install` for the background service), then try again.";
export function noToken(panel?: string): string {
  return `This assistant is not connected to homectl yet. ${connectHint(panel)}`;
}

export interface BrokerPortOptions {
  inventoryPath?: string;
  endpoint?: () => Promise<Endpoint | undefined>;
  token?: () => Promise<string | undefined>;
}

export function brokerPort(options: BrokerPortOptions = {}): AgentPort {
  const endpoint =
    options.endpoint ?? (() => findEndpoint(options.inventoryPath));
  const token = options.token ?? clientToken;
  return {
    async call(path, input) {
      const found = await endpoint();
      if (!found) throw new HomectlError(5, NO_BROKER);
      const secret = await token();
      if (!secret) throw new HomectlError(3, noToken(found.panel));
      return callWithWait(
        (p, body) =>
          callBroker(p, body, {
            endpoint: found,
            authorization: `Bearer ${secret}`,
          }),
        path,
        input,
      );
    },
  };
}
