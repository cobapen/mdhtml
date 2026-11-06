
import { test } from "vitest";
// @ts-ignore
import { cliMain, fileMissing, libMain, measurePerf } from "./perf.js";

const TEST_TIMEOUT_MS = 25000;

test.skipIf(fileMissing)("Performance Check", async () => {
  // @ts-ignore
  await import("./perf.js");
}, TEST_TIMEOUT_MS);

test("Performance Check (lib)", async () => {
  await measurePerf(libMain);
}, TEST_TIMEOUT_MS);

test("Performance Check (dist)", async () => {
  await measurePerf(cliMain);
}, TEST_TIMEOUT_MS);