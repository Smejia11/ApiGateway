export interface IService {
  /** Public path on the gateway, e.g. /external/generateJsonCore. */
  route: string;
  /** Full upstream URL the route is forwarded to. */
  target: string;
  /** Passport strategies tried in order; the first that succeeds authenticates. */
  strategies: string[];
  rateLimited: boolean;
}
