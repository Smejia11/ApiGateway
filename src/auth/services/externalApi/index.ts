import { Service, TargetRouter } from "..";
import { STRATEGIES } from "../..";
import { GatewayConfig } from "../../../config";

/** Routes published to external consumers: internal or external JWT is accepted. */
export function externalServices({ upstreams }: GatewayConfig): Service[] {
  return [
    new Service(
      "/external/generateJsonCore",
      new TargetRouter(upstreams.core, "api", "v1", "core/generateJsonCore"),
      [STRATEGIES.jwt, STRATEGIES.jwtExternal],
    ),
  ];
}
