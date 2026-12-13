export const arena = { width: 288, height: 512, floor: 400, pilotX: 80, hitbox: 20 };
export const tickRate = 60;
export const courseTarget = 1000;
const initialY = 246;
const scrollSpeed = 2;
const flapVelocity = -5;
const gravity = Math.fround(0.3);
const fallLimit = 8;
const flapPitchSpeed = -10;
const pitchAcceleration = Math.fround(0.4);
const gap = 96;
const gateWidth = 52;
const gateHeight = 320;
const gateSpacing = 157;
// The reference's opening recycle leaves the first live gate at x=414 after
// 68 ticks. Starting it offscreen here reproduces its arrival without dummy gates.
const firstGateX = 414 + 68 * scrollSpeed;
const trainingSeeds = [11, 19, 37, 59, 79, 101];
export const testSeeds = Array.from({ length: 100 }, (_, i) => 10001 + i * 17);
export const sizes = [5, 7, 13, 25];

function randomFrom(seed) {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function createGate(random, x) {
  const bottom = 180 + Math.floor(random() * 180);
  return { x, center: bottom - gap / 2, top: bottom - gap, bottom, width: gateWidth };
}

export function createFlight(seed) {
  const random = randomFrom(seed);
  return {
    y: initialY, velocity: 0, pitch: 0, pitchSpeed: 0, ticks: 0, score: 0, cleared: 0, alive: true, crash: null, random,
    gates: Array.from({ length: 3 }, (_, i) => createGate(random, firstGateX + i * gateSpacing)),
  };
}

export function step(flight, boost) {
  if (!flight.alive) return;
  const { pilotX, hitbox, floor } = arena;
  const firstTick = flight.ticks === 0;
  flight.ticks++;
  if ((firstTick || boost) && flight.y >= 0) {
    flight.velocity = flapVelocity;
    flight.pitchSpeed = flapPitchSpeed;
  }

  for (const gate of flight.gates) gate.x -= scrollSpeed;
  const leadingGate = flight.gates[0];
  if (leadingGate.x === pilotX || leadingGate.x === pilotX - 1) flight.score++;
  if (leadingGate.x < -gateWidth) {
    flight.gates.shift();
    const last = flight.gates[flight.gates.length - 1];
    flight.gates.push(createGate(flight.random, last.x + gateSpacing));
  }

  flight.velocity = Math.min(fallLimit, Math.fround(flight.velocity + gravity));
  flight.y = Math.trunc(Math.fround(flight.y + flight.velocity));
  flight.pitch = Math.max(-20, Math.min(90, Math.fround(flight.pitch + flight.pitchSpeed)));
  flight.pitchSpeed = Math.fround(flight.pitchSpeed + pitchAcceleration);
  if (flight.y + hitbox >= floor) {
    if (flight.y + hitbox > floor) {
      flight.y = floor - hitbox;
      flight.velocity = 0;
    }
    flight.alive = false;
    flight.crash = "ground_collision";
    return;
  }

  const gate = flight.gates.find(gate => gate.x + gate.width >= pilotX - scrollSpeed);
  if (gate.x > pilotX + hitbox) return;
  const right = gate.x + gate.width;
  if (right < pilotX) {
    // Count the first tick that ends entirely beyond the gate, after survival checks.
    flight.cleared++;
    return;
  }

  const upperHit = flight.y <= gate.top && flight.y + hitbox >= gate.top - gateHeight;
  const lowerHit = flight.y <= gate.bottom + gateHeight && flight.y + hitbox >= gate.bottom;
  if (upperHit || lowerHit) {
    flight.alive = false;
    flight.crash = "gate_collision";
  }
}

function nextGate(flight) {
  return flight.gates.find(gate => gate.x + gate.width >= arena.pilotX);
}

// Inputs available before the decision for a simulation tick.
export function observe(flight) {
  const gate = nextGate(flight);
  const centerY = flight.y + arena.hitbox / 2;
  return {
    positionY: (centerY - arena.floor / 2) / (arena.floor / 2),
    velocityY: flight.velocity / fallLimit,
    gateDistance: (gate.x - arena.pilotX) / arena.width,
    gapOffset: (centerY - gate.center) / (gap / 2),
  };
}

export function controller(weights) {
  if (!weights) return flight => flight.y + arena.hitbox / 2 > nextGate(flight).center;
  const hidden = weights.length === 5 ? 0 : (weights.length - 1) / 6;
  return flight => {
    const { positionY, velocityY, gateDistance, gapOffset } = observe(flight);
    if (hidden === 0) {
      return weights[0] + weights[1] * positionY + weights[2] * velocityY +
        weights[3] * gateDistance + weights[4] * gapOffset > 0;
    }
    let output = weights[0];
    for (let unit = 0; unit < hidden; unit++) {
      const offset = 1 + unit * 6;
      const activation = weights[offset] + weights[offset + 1] * positionY +
        weights[offset + 2] * velocityY + weights[offset + 3] * gateDistance +
        weights[offset + 4] * gapOffset;
      output += weights[offset + 5] * Math.tanh(activation);
    }
    return output > 0;
  };
}

export function runEpisode(pilot, courseSeed, target) {
  if (!Number.isSafeInteger(target) || target < 1) {
    throw new RangeError("The gate target must be a positive integer.");
  }
  const flight = createFlight(courseSeed);
  while (flight.alive && flight.cleared < target) step(flight, pilot(flight));
  return {
    courseSeed,
    target,
    ticksSurvived: flight.ticks,
    gatesCleared: flight.cleared,
    arcadePoints: flight.score,
    outcome: flight.crash ?? "target_reached",
  };
}

export function benchmark(weights, seeds, target) {
  const pilot = controller(weights);
  const scores = seeds.map(seed => runEpisode(pilot, seed, target).gatesCleared);
  const clears = scores.filter(score => score === target).length;
  const mean = scores.reduce((sum, score) => sum + score, 0) / scores.length;
  return { scores, clears, mean };
}

export function evolve(size, seed = 42, generations = 48) {
  const random = randomFrom(seed + size * 137);
  const randomWeight = () => random() * 2 - 1;
  let population = Array.from({ length: 48 }, () => Array.from({ length: size }, randomWeight));
  for (let generation = 0; generation < generations; generation++) {
    const ranked = population.map(weights => {
      const pilot = controller(weights);
      const times = trainingSeeds.map(course => runEpisode(pilot, course, 45).ticksSurvived);
      return { weights, fitness: Math.min(...times) * times.length + times.reduce((a, b) => a + b, 0) };
    }).sort((a, b) => b.fitness - a.fitness);
    if (generation === generations - 1) return ranked[0].weights;
    const elites = ranked.slice(0, 6).map(candidate => candidate.weights);
    population = elites.slice();
    const scale = 0.35 * (1 - generation / generations) + 0.025;
    while (population.length < 48) {
      const parent = elites[Math.floor(random() * elites.length)];
      population.push(parent.map(weight => weight + randomWeight() * scale));
    }
  }
}
