import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

// fiber-js ships as one self-contained module with its WASM inlined. It is served as a static file so the
// cross-origin isolated pages can import it without bundling 17 MB into the app.
const require = createRequire(import.meta.url);
const bundle = require.resolve("@nervosnetwork/fiber-js");

mkdirSync("public", { recursive: true });
copyFileSync(bundle, join("public", "fiber-js.js"));
