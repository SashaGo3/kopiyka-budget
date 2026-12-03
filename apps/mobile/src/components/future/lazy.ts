type Future = typeof import("./Purrphecy") & typeof import("./Goal");

let loaded: Future | null = null;

export function future(): Future {
  /* eslint-disable @typescript-eslint/no-require-imports */
  loaded ??= { ...(require("./Purrphecy") as typeof import("./Purrphecy")), ...(require("./Goal") as typeof import("./Goal")) };
  /* eslint-enable @typescript-eslint/no-require-imports */
  return loaded;
}
