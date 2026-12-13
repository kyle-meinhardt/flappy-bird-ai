import { benchmark, evolve, sizes, testSeeds } from "./flight.mjs";

const options = new URL(self.location.href).searchParams;
const courses = testSeeds.slice(0, Number(options.get("courses")));
const target = Number(options.get("target"));
for (const size of sizes) {
  const weights = evolve(size);
  self.postMessage({ size, weights, result: benchmark(weights, courses, target) });
}
self.postMessage({ done: true });
