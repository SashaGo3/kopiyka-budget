type Future = typeof import("./Purrphecy") & typeof import("./Goal") & typeof import("./DepositGrowth");

let loaded: Future | null = null;

export function future(): Future {
  /* eslint-disable @typescript-eslint/no-require-imports */
  loaded ??= { ...(require("./Purrphecy") as typeof import("./Purrphecy")), ...(require("./Goal") as typeof import("./Goal")), ...(require("./DepositGrowth") as typeof import("./DepositGrowth")) };
  /* eslint-enable @typescript-eslint/no-require-imports */
  return loaded;
}
