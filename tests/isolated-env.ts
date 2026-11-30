// Environment for CLI child processes in tests. cleanEnv() keeps ProgramData and
// the user profile, so on a computer with homectl installed the child would find
// the real broker and this user's real assistant key. Pointing the broker
// endpoint at a file that never exists keeps the child on the local path.
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanEnv } from "../src/credentials";

export function isolatedEnv(): Record<string, string> {
  return {
    ...cleanEnv(),
    HOMECTL_BROKER_ENDPOINT: join(tmpdir(), "homectl-tests-no-broker.json"),
  };
}
