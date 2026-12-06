import { Algorithm } from "jsonwebtoken";
import { ExtractJwt, Strategy } from "passport-jwt";
import { JwtConfig } from "../../config";

/**
 * Bearer-token strategy. The accepted algorithm is pinned so a token cannot
 * choose how it is verified.
 */
export function createJwtStrategy({ secret, algorithm }: JwtConfig): Strategy {
  return new Strategy(
    {
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: secret,
      algorithms: [algorithm as Algorithm],
    },
    (payload, done) => done(null, payload),
  );
}
