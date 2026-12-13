import assert from "node:assert/strict";
import test from "node:test";
import { controller, createFlight, observe, runEpisode, step } from "./flight.mjs";

test("the opening flap and coast follow the Android reference trajectory", () => {
  const flight = createFlight(42);
  const trajectory = [];
  const pitch = [];
  for (let tick = 0; tick < 35; tick++) {
    step(flight, false);
    trajectory.push(flight.y);
    pitch.push(flight.pitch);
  }
  assert.deepEqual(trajectory, [
    241, 236, 231, 227, 223, 219, 216, 213, 210, 208, 206, 204, 202, 201, 200,
    199, 199, 199, 199, 200, 201, 202, 203, 205, 207, 209, 212, 215, 218, 222,
    226, 230, 234, 239, 244,
  ]);
  assert.equal(pitch[0], -10);
  assert.equal(pitch[2], -20);
  assert.ok(pitch[34] > pitch[19], "the bird pitches down during descent");
  const descendingPitch = flight.pitch;
  step(flight, true);
  assert.equal(flight.pitch, Math.fround(descendingPitch - 10));
  assert.equal(flight.y, 239);
  assert.equal(flight.velocity, Math.fround(-4.7));
});

test("fall speed caps at 8, ground contact ends the run, and flaps above the ceiling are ignored", () => {
  const flight = createFlight(42);
  Object.assign(flight, { ticks: 1, y: -3, velocity: 0 });
  step(flight, true);
  assert.equal(flight.y, -2);
  assert.equal(flight.velocity, Math.fround(0.3));
  assert.equal(flight.alive, true);

  Object.assign(flight, { y: 372, velocity: 8 });
  step(flight, false);
  assert.equal(flight.velocity, 8);
  assert.equal(flight.y, 380);
  assert.equal(flight.alive, false);
  step(flight, true);
  assert.equal(flight.ticks, 3);
});

function atGate(x, y) {
  const flight = createFlight(42);
  Object.assign(flight, { y, ticks: 1 });
  Object.assign(flight.gates[0], { x, top: 100, bottom: 196, center: 148 });
  return flight;
}

test("gate edges collide on contact and one pixel of clearance is safe", () => {
  for (const [x, y, alive] of [
    [102, 100, false], [102, 101, true],
    [102, 176, false], [102, 175, true],
    [103, 100, true], [30, 100, false], [29, 100, true],
  ]) {
    const flight = atGate(x, y);
    step(flight, false);
    assert.equal(flight.alive, alive, `gate x=${x}, glider y=${y}`);
  }
});

test("arcade points count once at either crossing parity and before same-tick collisions", () => {
  for (const x of [82, 81]) {
    const flight = atGate(x, 148);
    step(flight, false);
    assert.equal(flight.score, 1);
    assert.equal(flight.cleared, 0);
    step(flight, false);
    assert.equal(flight.score, 1);
  }

  const crash = atGate(82, 100);
  step(crash, false);
  assert.equal(crash.alive, false);
  assert.equal(crash.score, 1);
  assert.equal(crash.cleared, 0);
});

test("a gate counts as cleared once its trailing edge is behind the glider", () => {
  const flight = atGate(30, 148);
  flight.score = 1;
  step(flight, false);
  assert.equal(flight.cleared, 0);
  step(flight, false);
  assert.equal(flight.cleared, 1);
  step(flight, false);
  assert.equal(flight.cleared, 1);
  assert.equal(flight.score, 1);
});

test("course seeds reproduce gate layouts, recycling, and replay state", () => {
  function replay(seed) {
    const flight = createFlight(seed);
    const opening = flight.gates.map(({ x, bottom }) => [x, bottom]);
    for (let tick = 0; tick < 340 && flight.alive; tick++) {
      step(flight, tick % 30 === 0);
    }
    const { random, ...state } = flight;
    return { opening, state };
  }

  const first = replay(42);
  assert.deepEqual(first, replay(42));
  assert.notDeepEqual(first.opening, replay(43).opening);
  assert.deepEqual(first.opening.map(([x]) => x), [550, 707, 864]);

  function recycledGate(seed) {
    const flight = createFlight(seed);
    flight.gates[0].x = -52;
    step(flight, false);
    return flight.gates.at(-1);
  }
  assert.deepEqual(recycledGate(42), recycledGate(42));
  assert.notDeepEqual(recycledGate(42), recycledGate(43));
});

test("observations describe the bird and current gate before each decision", () => {
  const flight = atGate(30, 148);
  flight.velocity = 2;
  assert.deepEqual(observe(flight), {
    positionY: -0.21,
    velocityY: 0.25,
    gateDistance: -50 / 288,
    gapOffset: 10 / 48,
  });
  step(flight, false);
  assert.equal(observe(flight).gateDistance, -52 / 288);
  step(flight, false);
  assert.equal(observe(flight).gateDistance, (707 - 4 - 80) / 288);
});

test("episode summaries distinguish a cleared target from gate and ground crashes", () => {
  const pilot = flight => {
    const { gapOffset, velocityY } = observe(flight);
    return gapOffset > 0.58 && velocityY >= 0;
  };
  const clear = runEpisode(pilot, 42, 1);
  assert.deepEqual(clear, {
    courseSeed: 42,
    target: 1,
    ticksSurvived: 262,
    gatesCleared: 1,
    arcadePoints: 1,
    outcome: "target_reached",
  });
  assert.deepEqual(runEpisode(pilot, 42, 1), clear);
  assert.equal(runEpisode(controller(null), 42, 1).outcome, "gate_collision");
  assert.equal(runEpisode(() => false, 42, 1).outcome, "ground_collision");
});
