import { arena } from "./flight.mjs";

export function nextGapDelta(flight) {
  const index = flight.gates.findIndex(gate => gate.x + gate.width >= arena.pilotX);
  const gate = flight.gates[index], next = flight.gates[index + 1];
  return next ? (next.center - gate.center) / ((gate.bottom - gate.top) / 2) : 0;
}
