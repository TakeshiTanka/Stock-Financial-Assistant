import { performance } from "node:perf_hooks";
import { loadCompany } from "../lib/company-data";
import { buildAnchor, buildHistory, deriveDefaults } from "../lib/valuation/inputs";
import { buildScenarios } from "../lib/valuation/scenarios";
import { buildDcfSensitivityMatrix, type SensitivityGridSize } from "../lib/valuation/sensitivity";

const TICKER = process.env.BENCH_TICKER ?? "AAPL";
const ITERATIONS = 200;
const nativeFetch = globalThis.fetch;
let externalRequests = 0;

globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (/^https?:\/\//.test(url) && !/^https?:\/\/(?:localhost|127\.0\.0\.1)/.test(url)) externalRequests += 1;
  return nativeFetch(input, init);
};

function measure(
  size: SensitivityGridSize,
  anchor: ReturnType<typeof buildAnchor>,
  assumptions: ReturnType<typeof buildScenarios>["base"]["assumptions"],
) {
  externalRequests = 0;
  const started = performance.now();
  for (let index = 0; index < ITERATIONS; index++) {
    buildDcfSensitivityMatrix(anchor, assumptions, { scenarioId: "base", size });
  }
  const elapsed = performance.now() - started;
  return { size, elapsed, perMatrix: elapsed / ITERATIONS, externalRequests };
}

async function main() {
  const data = await loadCompany(TICKER);
  const anchor = buildAnchor(data);
  const { assumptions: drivers } = deriveDefaults(buildHistory(data.financials, 5));
  const scenarios = buildScenarios(drivers);
  const rows = [
    measure(5, anchor, scenarios.base.assumptions),
    measure(7, anchor, scenarios.base.assumptions),
    measure(5, anchor, { ...scenarios.base.assumptions, terminalMethod: "exitMultiple" }),
    measure(7, anchor, { ...scenarios.base.assumptions, terminalMethod: "exitMultiple" }),
  ];
  console.log(`\nDCF sensitivity benchmark (${TICKER}; ${ITERATIONS} matrices per row)`);
  console.log("method       grid  total      per matrix  external");
  console.log("-".repeat(55));
  rows.forEach((row, index) => {
    const method = index < 2 ? "perpetuity" : "exit multiple";
    console.log(
      `${method.padEnd(14)}${`${row.size}x${row.size}`.padEnd(6)}` +
      `${`${row.elapsed.toFixed(1)}ms`.padStart(10)}` +
      `${`${row.perMatrix.toFixed(3)}ms`.padStart(13)}` +
      `${String(row.externalRequests).padStart(10)}`,
    );
  });
  console.log("");
}

void main();
