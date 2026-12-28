const builtInTitles = new Map([
  ["hand_rule.py", { short: "Baseline", full: "Hand-written baseline" }],
  ["linear.py", { short: "Linear", full: "Linear controller neuroevolution" }],
  ["four_neurons.py", { short: "Four neurons", full: "Four-hidden-neuron controller neuroevolution" }],
]);

function shorten(name, limit = 26) {
  const characters = [...name];
  if (characters.length <= limit) return name;
  const prefix = characters.slice(0, limit - 1).join("");
  const wordEnd = prefix.lastIndexOf(" ");
  return `${wordEnd >= limit / 2 ? prefix.slice(0, wordEnd) : prefix}…`;
}

export function engineTitles({ id, name, inputs, layers }) {
  const reference = /^trained_([a-f0-9]{8})-/.exec(id)?.[1];
  if (reference && inputs?.length && Array.isArray(layers)) {
    const inputCount = inputs.length;
    const architecture = [inputCount, ...layers, 1].join("–");
    const inputLabel = inputCount === 1 ? "input" : "inputs";
    const controller = layers.length
      ? `${layers.length} hidden ${layers.length === 1 ? "layer" : "layers"} (${layers.join(" × ")})`
      : "linear controller";
    return {
      short: `${architecture} · ${reference.slice(0, 4)}`,
      full: `${inputCount} ${inputLabel} · ${controller} · 1 output · ${reference}`,
    };
  }
  return builtInTitles.get(id) ?? { short: shorten(name), full: name };
}

export function reportTitles({ engine, name, config, generation, candidate }) {
  const builtIn = builtInTitles.get(engine);
  const model = !builtIn || name === builtIn.short
    ? engineTitles({ id: engine, name, inputs: config?.inputs, layers: config?.layers })
    : { short: shorten(name), full: name };
  if (generation == null) return model;

  const checkpoint = candidate == null ? `G${generation}` : `G${generation} C${candidate}`;
  const fullCheckpoint = candidate == null ? `Generation ${generation}` : `Generation ${generation}, candidate ${candidate}`;
  return {
    short: `${model.short} · ${checkpoint}`,
    full: `${model.full} · ${fullCheckpoint}`,
  };
}
