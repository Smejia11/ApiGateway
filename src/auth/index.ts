import { GatewayConfig } from "../config";
import { PassportConfigurator } from "./config";
import { createJwtStrategy } from "./strategies/jwt.strategy";

export const STRATEGIES = { jwt: "jwt", jwtExternal: "jwtExternal" } as const;

export function createPassport({ tokens }: GatewayConfig): PassportConfigurator {
  return new PassportConfigurator([
    { name: STRATEGIES.jwt, strategy: createJwtStrategy(tokens.jwt) },
    { name: STRATEGIES.jwtExternal, strategy: createJwtStrategy(tokens.jwtExternal) },
  ]).configurePassport();
}
