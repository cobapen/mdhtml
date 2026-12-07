
import { existsSync } from "node:fs";
import { test } from "vitest";
// @ts-ignore
import { cliMain, libMain, measurePerf } from "./perf.js";

const TEST_TIMEOUT_MS = 25000;

test.skipIf(!existsSync(libMain))("Performance Check (lib)", async () => {
  await measurePerf(libMain);
}, TEST_TIMEOUT_MS);

test.skipIf(!existsSync(cliMain))("Performance Check (dist)", async () => {
  await measurePerf(cliMain);
}, TEST_TIMEOUT_MS);