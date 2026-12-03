#!/usr/bin/env node
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
process.env.EXPO_ROUTER_APP_ROOT = join(root, "src", "app");
const require = createRequire(join(root, "package.json"));
const { regenerateDeclarations } = require("@expo/router-server/build/typed-routes");
await regenerateDeclarations(join(root, ".expo", "types"), {});
