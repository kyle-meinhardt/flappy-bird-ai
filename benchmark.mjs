import { readFile } from "node:fs/promises";
import { benchmark, courseTarget, evolve, sizes } from "./flight.mjs";

const full = process.argv.includes("--full");
const validationSeeds = JSON.parse(await readFile(new URL("./seeds/validation.json", import.meta.url), "utf8"));
const courses = validationSeeds.slice(0, full ? 100 : 20);
const candidates = [[0, null], ...sizes.map(size => [size, evolve(size)])];
console.log(`Target: ${courseTarget} gates on each of ${courses.length} held-out courses\n`);
console.table(candidates.map(([parameters, weights]) => {
  const result = benchmark(weights, courses, courseTarget);
  return { parameters, clears: result.clears, mean: result.mean.toFixed(1), worst: Math.min(...result.scores) };
}));
