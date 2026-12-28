import { randomUUID } from "node:crypto";
import { link, readFile, unlink, writeFile } from "node:fs/promises";

const inputs = ["positionY", "velocityY", "gateDistance", "gapOffset", "nextGapDelta"];
const models = new URL("./models/", import.meta.url);
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export async function saveTrainedModel({ token, model } = {}) {
  const { config, generation, candidate, mean, weights, startGeneration = 0, population, history, rngState, sourceEngine } = model ?? {};
  const { inputs: features, layers, generations, seed } = config ?? {};
  const inRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  if ((config?.mutation!=null && (!Number.isFinite(config.mutation)||config.mutation<0||config.mutation>2)) ||
      !["mean","finish"].includes(config?.fitness??"mean") || ![0,1].includes(config?.elites??0)) throw new RangeError("Invalid training options.");
  if (typeof token !== "string" || !uuidPattern.test(token) ||
      !Array.isArray(features) || !features.length || new Set(features).size !== features.length ||
      !features.every(feature => inputs.includes(feature)) ||
      !Array.isArray(layers) || layers.length > 3 || !layers.every(size => inRange(size, 1, 16)) ||
      !inRange(generations, 1, 200) || !inRange(seed, 0, 0xffffffff) ||
      !inRange(startGeneration, 0, Number.MAX_SAFE_INTEGER - 200) ||
      (sourceEngine !== undefined && (typeof sourceEngine !== "string" ||
        !/^(?:linear|four_neurons|trained_[a-f0-9-]{36})\.py$/.test(sourceEngine))) ||
      !inRange(generation, startGeneration + 1, startGeneration + generations) || !inRange(candidate, 1, 21) ||
      !Number.isFinite(mean) || mean < 0 || mean > 1000) {
    throw new RangeError("The trained model metadata is invalid.");
  }
  const sizes = [features.length, ...layers, 1];
  const count = sizes.slice(1).reduce((total, size, i) => total + size * (sizes[i] + 1), 0);
  const validWeights = values => Array.isArray(values) && values.length === count && values.every(Number.isFinite);
  const validPopulation = values => Array.isArray(values) && values.length === 21 && values.every(validWeights);
  if (!validWeights(weights) ||
      (population !== undefined && (!validPopulation(population) || !inRange(rngState, 0, 0xffffffff))) ||
      (history !== undefined && (!Array.isArray(history) || history.length !== generations ||
        !history.every(row => inRange(row?.winner, 1, 21) && validPopulation(row.population)) ||
        !inRange(rngState, 0, 0xffffffff)))) {
    throw new RangeError("The trained model weights do not match its architecture.");
  }

  if (history) {
    const best = history[generation - startGeneration - 1];
    if (best.winner !== candidate || !weights.every((value, index) => value === best.population[candidate - 1][index])) {
      throw new RangeError("The best checkpoint does not match the saved population.");
    }
  }

  const id = `trained_${token}.py`;
  const name = `${population || history ? "" : "Custom "}${sizes.join("–")} · ${token.slice(0, 6)}`;
  const trainedThrough = startGeneration + generations;
  const generationsSaved = history
    ? history.map(({ winner }, index) => ({
      generation: startGeneration + index + 1,
      candidate: winner,
      candidates: Array.from({ length: 21 }, (_, candidate) => candidate + 1),
    }))
    : [{ generation, candidate, candidates: [candidate] }];
  const catalog = generationsSaved.map(row =>
    `${row.generation}: (${row.candidate}, ${row.candidates[0]}, ${row.candidates.at(-1)})`).join(", ");
  const historyMarker = "# Saved candidate populations";
  const continuationConstants = history
    ? `FIRST_SAVED_GENERATION = ${startGeneration + 1}\nMUTATION_STATE = ${rngState}\n`
    : population ? `FINAL_POPULATION = [\n${population.map(values =>
    `    ${JSON.stringify(values)},`).join("\n")}\n]\nMUTATION_STATE = ${rngState}\n` : "";
  const lineageConstants = sourceEngine
    ? `SOURCE_ENGINE = ${JSON.stringify(sourceEngine)}\nSOURCE_GENERATION = ${startGeneration}\n` : "";
  let offset = 0;
  const network = sizes.slice(1).map((size, index) => Array.from({ length: size }, () => {
    const width = sizes[index] + 1;
    const values = weights.slice(offset, offset + width);
    offset += width;
    return values;
  }));
  const weightsSource = network.map(layer =>
    `    [\n${layer.map(neuron => `        ${JSON.stringify(neuron)},`).join("\n")}\n    ],`
  ).join("\n");
  const header = `"""Neuroevolution checkpoint trained in Tiny Flight Lab."""
from math import tanh${history ? "\nfrom functools import partial\nfrom itertools import islice\nimport json\nfrom pathlib import Path\nimport runpy" : ""}

MODEL_NAME = ${JSON.stringify(name)}
DEFAULT_GENERATION = ${generation}
GENERATION_CANDIDATES = {${catalog}}
INPUTS = ${JSON.stringify(features)}
LAYERS = ${JSON.stringify(layers)}
MUTATION_SEED = ${seed}
TRAINING_OPTIONS = ${JSON.stringify({mutation:config.mutation??0.03,fitness:config.fitness??"mean",elites:config.elites??0})}
GENERATIONS_TRAINED = ${trainedThrough}
TRAINING_AVERAGE = ${mean}
WEIGHTS = [
${weightsSource}
]
${continuationConstants || lineageConstants ? `\n${continuationConstants}${lineageConstants}` : ""}

def choose_action(observation${history ? ", network=WEIGHTS" : ""}):
    values = [observation[feature] for feature in INPUTS]
    for layer in ${history ? "network" : "WEIGHTS"}[:-1]:
        values = [tanh(weighted_sum(neuron, values)) for neuron in layer]
    return weighted_sum(${history ? "network" : "WEIGHTS"}[-1][0], values) > 0


def weighted_sum(neuron, values):
    score = neuron[0]
    for weight, value in zip(neuron[1:], values):
        score += weight * value
    return score


${history ? `def population_for_generation(generation):
    if generation not in GENERATION_CANDIDATES:
        raise ValueError("That generation is unavailable.")
    with open(__file__, "rb") as source:
        for line in source:
            if line.rstrip() == b"${historyMarker}":
                row = next(islice(source, generation - FIRST_SAVED_GENERATION, None))
                return json.loads(row[2:])
    raise ValueError("The saved population is missing.")


def policy_for_generation(generation, candidate=None):
    source_engine = globals().get("SOURCE_ENGINE")
    if generation < FIRST_SAVED_GENERATION and source_engine:
        source = Path(__file__).with_name(source_engine)
        return runpy.run_path(str(source))["policy_for_generation"](generation, candidate)
    winner, first, last = GENERATION_CANDIDATES[generation]
    selected = winner if candidate is None else candidate
    if not first <= selected <= last:
        raise ValueError("That candidate is unavailable.")
    weights = iter(population_for_generation(generation)[selected - first])
    sizes = [len(INPUTS), *LAYERS, 1]
    network = [
        [list(islice(weights, previous + 1)) for _ in range(size)]
        for previous, size in zip(sizes, sizes[1:])
    ]
    return partial(choose_action, network=network)
` : `def policy_for_generation(generation, candidate=None):
    winner, _, _ = GENERATION_CANDIDATES[generation]
    if candidate is not None and candidate != winner:
        raise ValueError("That candidate is unavailable.")
    return choose_action
`}`;
  const source = history
    ? header + historyMarker + "\n" + history.map(row => "# " + JSON.stringify(row.population) + "\n").join("")
    : header;
  const destination = new URL(id, models);
  const temporary = new URL(`.${token}-${randomUUID()}.tmp`, models);
  await writeFile(temporary, source, { flag: "wx" });
  try {
    await link(temporary, destination);
  } catch (error) {
    if (error.code !== "EEXIST" || await readFile(destination, "utf8") !== source) throw error;
  } finally {
    await unlink(temporary);
  }
  return {
    id, name, defaultGeneration: generation,
    trainedThrough: population || history ? trainedThrough : generation, checkpointOnly: !population && !history,
    trainingAverage: mean, sourceEngine,
    generations: generationsSaved,
  };
}
