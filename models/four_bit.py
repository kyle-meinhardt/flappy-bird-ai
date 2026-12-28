"""Fixed controller with two bits per input and one binary output."""

MODEL_NAME = "Four-bit controller"


def choose_action(observation):
    # Recover pixel distances from the simulator's normalized observations.
    x = round(observation["gateDistance"] * 288)
    d = round(observation["gapOffset"] * 48)

    # Positive d means below the gap center.
    distance = int(x >= 17) + int(x >= 25)
    offset = int(d >= 10) + int(d >= 29) + int(d >= 37)
    return offset > distance
