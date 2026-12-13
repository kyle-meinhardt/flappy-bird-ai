# The simulator passes a dictionary to choose_action on every tick.
# Read any of its four scaled inputs using the exact key shown here.
# observation["positionY"]    - Bird height relative to the play area's midpoint. Positive is below.
# observation["velocityY"]    - Vertical speed. Positive is falling, negative is rising.
# observation["gateDistance"] - Distance to the gate's front edge. Negative means that edge is behind the bird's left edge.
# observation["gapOffset"]    - Bird height relative to the gap center. Positive is below.

MODEL_NAME = "Baseline"


def choose_action(observation):
    # Flap below the gap threshold, regardless of vertical speed.
    return observation["gapOffset"] > 0.20


# Earlier baseline with a vertical-speed check.
# def choose_action(observation):
#     # Flap when below the gap center by enough and no longer rising.
#     return observation["gapOffset"] > 0.20 and observation["velocityY"] >= 0
