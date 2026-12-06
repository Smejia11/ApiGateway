import passport, { Strategy } from "passport";

export type PassportNameStrategyMap = {
  name: string;
  strategy: Strategy;
};

/** Own Passport instance, so each gateway (and each test) has its own strategies. */
export class PassportConfigurator extends passport.Passport {
  constructor(private strategies: PassportNameStrategyMap[]) {
    super();
  }

  configurePassport(): this {
    this.strategies.forEach(({ name, strategy }) => this.use(name, strategy));
    return this;
  }
}
