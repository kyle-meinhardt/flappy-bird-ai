import { courseTarget, observe, runEpisode } from "./flight.mjs";
import { nextGapDelta } from "./training-inputs.mjs";

const features = ["positionY", "velocityY", "gateDistance", "gapOffset", "nextGapDelta"];
const populationSize = 21;
const mutationLimit = 0.03;

function seededRandom(seed) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  return { next, state: () => state >>> 0 };
}

function validate({ inputs, layers, generations, seed }) {
  if (!Array.isArray(inputs) || inputs.length < 1 || new Set(inputs).size !== inputs.length ||
      inputs.some(input => !features.includes(input))) throw new Error("Choose at least one input.");
  if (!Array.isArray(layers) || layers.length > 3 ||
      layers.some(size => !Number.isInteger(size) || size < 1 || size > 16)) {
    throw new Error("Choose up to three hidden layers with 1–16 neurons each.");
  }
  if (!Number.isInteger(generations) || generations < 1 || generations > 200 ||
      !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new Error("Enter 1–200 generations and a valid mutation seed.");
  }
}

function createPolicy(config, weights) {
  const buffers = [config.inputs.length, ...config.layers, 1].map(size => new Float64Array(size));
  const input = buffers[0];
  const last = buffers.length - 1;
  const lookahead = config.inputs.indexOf("nextGapDelta");
  return flight => {
    const observation = observe(flight);
    for (let i = 0; i < input.length; i++) input[i] = observation[config.inputs[i]];
    if (lookahead !== -1) input[lookahead] = nextGapDelta(flight);
    let offset = 0;
    for (let layer = 1; layer <= last; layer++) {
      const previous = buffers[layer - 1], current = buffers[layer];
      for (let neuron = 0; neuron < current.length; neuron++) {
        let score = weights[offset++];
        for (const value of previous) score += value * weights[offset++];
        current[neuron] = layer === last ? score : Math.tanh(score);
      }
    }
    return buffers[last][0] > 0;
  };
}

function startingWeights(config, random) {
  const sizes = [config.inputs.length, ...config.layers, 1];
  if (!config.inputs.includes("gapOffset")) {
    return sizes.slice(1).flatMap((width, index) =>
      Array.from({ length: width * (sizes[index] + 1) }, () => random() * 2 - 1));
  }
  // Route the handwritten flap rule through one neuron in each hidden layer.
  return sizes.slice(1).flatMap((width, index) => Array.from({ length: width }, (_, neuron) => [
    index === 0 && neuron === 0 ? -0.2 : 0,
    ...Array.from({ length: sizes[index] }, (_, input) =>
      neuron === 0 && input === (index === 0 ? config.inputs.indexOf("gapOffset") : 0) ? 1 : 0),
  ]).flat());
}

function rankPopulation(config, seeds, population, generation) {
  return population.map((weights, index) => {
    const pilot = createPolicy(config, weights);
    let total = 0;
    for (const seed of seeds) total += runEpisode(pilot, seed, courseTarget).gatesCleared;
    return { candidate: index + 1, generation, weights, mean: total / seeds.length };
  }).sort((a, b) => b.mean - a.mean || a.candidate - b.candidate);
}

function train(config, seeds, continuation) {
  validate(config);
  const startGeneration = continuation?.startGeneration ?? 0;
  const finalGeneration = startGeneration + config.generations;
  const random = seededRandom(continuation?.rngState ?? ((config.seed + startGeneration) >>> 0));
  const start = continuation ? null : startingWeights(config, random.next);
  let parents = continuation
    ? rankPopulation(config, seeds, continuation.population, startGeneration).slice(0, 3)
    : [];
  let best;
  const history = [];
  for (let generation = startGeneration + 1; generation <= finalGeneration; generation++) {
    const population = Array.from({ length: populationSize }, (_, candidate) => {
      if (!continuation && generation === 1 && candidate === 0) return start;
      const parent = parents.length ? parents[Math.floor(candidate / 7) % parents.length].weights : start;
      return parent.map(value => value + (random.next() * 2 - 1) * mutationLimit);
    });
    parents = rankPopulation(config, seeds, population, generation).slice(0, 3);
    history.push({ winner: parents[0].candidate, population });
    if (!best || parents[0].mean > best.mean) best = parents[0];
    postMessage({ type: "progress", generation, mean: best.mean });
  }
  return { config, startGeneration, history, rngState: random.state(), ...best };
}

self.onmessage = async ({ data }) => {
  try {
    const response = await fetch("./seeds/training.json");
    if (!response.ok) throw new Error("Could not load training courses.");
    const trained = train(data.config, await response.json(), data.continuation);
    postMessage({ type: "trained", ...trained });
  } catch (error) {
    postMessage({ type: "error", message: error.message });
  }
};
