import { IService } from "../interfaces/services.interface";

export class TargetRouter {
  public readonly targetRouter: string;

  constructor(
    public readonly urlBase: string,
    public readonly api: string,
    public readonly version: string,
    public readonly otherParams: string,
  ) {
    for (const [name, value] of Object.entries({ urlBase, api, version, otherParams }))
      if (typeof value !== "string") throw new TypeError(`${name} must be a string`);
    this.targetRouter = `${urlBase.replace(/\/+$/, "")}/${api}/${version}/${otherParams}`;
    if (!URL.canParse(this.targetRouter)) throw new Error(`Invalid target router: ${this.targetRouter}`);
  }
}

export class Service implements IService {
  public readonly target: string;

  constructor(
    public readonly route: string,
    targetRouter: TargetRouter,
    public readonly strategies: string[],
    public readonly rateLimited = true,
  ) {
    this.target = targetRouter.targetRouter;
  }
}
