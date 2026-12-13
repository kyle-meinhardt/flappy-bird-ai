"""Four-input flap controller with one hidden layer of four tanh neurons."""
from functools import lru_cache, partial
import json
from math import tanh
from pathlib import Path

MODEL_NAME = "Four-neuron controller"
DEFAULT_GENERATION = 200

# Winners and candidate ID ranges for the seed 2718 replicate.
GENERATION_CANDIDATES = {
    1: (10, 0, 20),
    2: (3, 1, 21),
    3: (13, 1, 21),
    4: (7, 1, 21),
    5: (2, 1, 21),
    6: (15, 1, 21),
    7: (15, 1, 21),
    8: (7, 1, 21),
    9: (16, 1, 21),
    10: (2, 1, 21),
    11: (3, 1, 21),
    12: (5, 1, 21),
    13: (13, 1, 21),
    14: (13, 1, 21),
    15: (9, 1, 21),
    16: (10, 1, 21),
    17: (15, 1, 21),
    18: (19, 1, 21),
    19: (7, 1, 21),
    20: (19, 1, 21),
    21: (6, 1, 21),
    22: (21, 1, 21),
    23: (21, 1, 21),
    24: (14, 1, 21),
    25: (7, 1, 21),
    26: (9, 1, 21),
    27: (10, 1, 21),
    28: (21, 1, 21),
    29: (15, 1, 21),
    30: (18, 1, 21),
    31: (8, 1, 21),
    32: (1, 1, 21),
    33: (15, 1, 21),
    34: (1, 1, 21),
    35: (9, 1, 21),
    36: (19, 1, 21),
    37: (5, 1, 21),
    38: (8, 1, 21),
    39: (6, 1, 21),
    40: (6, 1, 21),
    41: (5, 1, 21),
    42: (19, 1, 21),
    43: (18, 1, 21),
    44: (5, 1, 21),
    45: (4, 1, 21),
    46: (9, 1, 21),
    47: (14, 1, 21),
    48: (10, 1, 21),
    49: (13, 1, 21),
    50: (11, 1, 21),
    51: (18, 1, 21),
    52: (14, 1, 21),
    53: (6, 1, 21),
    54: (9, 1, 21),
    55: (1, 1, 21),
    56: (10, 1, 21),
    57: (13, 1, 21),
    58: (11, 1, 21),
    59: (12, 1, 21),
    60: (8, 1, 21),
    61: (15, 1, 21),
    62: (12, 1, 21),
    63: (10, 1, 21),
    64: (9, 1, 21),
    65: (10, 1, 21),
    66: (11, 1, 21),
    67: (8, 1, 21),
    68: (12, 1, 21),
    69: (16, 1, 21),
    70: (19, 1, 21),
    71: (11, 1, 21),
    72: (18, 1, 21),
    73: (15, 1, 21),
    74: (21, 1, 21),
    75: (16, 1, 21),
    76: (9, 1, 21),
    77: (17, 1, 21),
    78: (3, 1, 21),
    79: (20, 1, 21),
    80: (3, 1, 21),
    81: (13, 1, 21),
    82: (1, 1, 21),
    83: (1, 1, 21),
    84: (1, 1, 21),
    85: (7, 1, 21),
    86: (2, 1, 21),
    87: (5, 1, 21),
    88: (13, 1, 21),
    89: (12, 1, 21),
    90: (4, 1, 21),
    91: (2, 1, 21),
    92: (5, 1, 21),
    93: (16, 1, 21),
    94: (14, 1, 21),
    95: (5, 1, 21),
    96: (4, 1, 21),
    97: (15, 1, 21),
    98: (7, 1, 21),
    99: (19, 1, 21),
    100: (16, 1, 21),
    101: (6, 1, 21),
    102: (15, 1, 21),
    103: (5, 1, 21),
    104: (20, 1, 21),
    105: (3, 1, 21),
    106: (16, 1, 21),
    107: (19, 1, 21),
    108: (8, 1, 21),
    109: (5, 1, 21),
    110: (14, 1, 21),
    111: (16, 1, 21),
    112: (6, 1, 21),
    113: (3, 1, 21),
    114: (5, 1, 21),
    115: (4, 1, 21),
    116: (11, 1, 21),
    117: (11, 1, 21),
    118: (9, 1, 21),
    119: (4, 1, 21),
    120: (4, 1, 21),
    121: (9, 1, 21),
    122: (11, 1, 21),
    123: (9, 1, 21),
    124: (17, 1, 21),
    125: (6, 1, 21),
    126: (11, 1, 21),
    127: (11, 1, 21),
    128: (17, 1, 21),
    129: (12, 1, 21),
    130: (10, 1, 21),
    131: (2, 1, 21),
    132: (11, 1, 21),
    133: (15, 1, 21),
    134: (21, 1, 21),
    135: (21, 1, 21),
    136: (18, 1, 21),
    137: (17, 1, 21),
    138: (18, 1, 21),
    139: (2, 1, 21),
    140: (4, 1, 21),
    141: (19, 1, 21),
    142: (11, 1, 21),
    143: (8, 1, 21),
    144: (2, 1, 21),
    145: (8, 1, 21),
    146: (2, 1, 21),
    147: (9, 1, 21),
    148: (9, 1, 21),
    149: (20, 1, 21),
    150: (1, 1, 21),
    151: (11, 1, 21),
    152: (1, 1, 21),
    153: (14, 1, 21),
    154: (9, 1, 21),
    155: (6, 1, 21),
    156: (2, 1, 21),
    157: (7, 1, 21),
    158: (18, 1, 21),
    159: (15, 1, 21),
    160: (1, 1, 21),
    161: (20, 1, 21),
    162: (12, 1, 21),
    163: (1, 1, 21),
    164: (5, 1, 21),
    165: (20, 1, 21),
    166: (2, 1, 21),
    167: (11, 1, 21),
    168: (10, 1, 21),
    169: (16, 1, 21),
    170: (10, 1, 21),
    171: (6, 1, 21),
    172: (17, 1, 21),
    173: (5, 1, 21),
    174: (6, 1, 21),
    175: (5, 1, 21),
    176: (2, 1, 21),
    177: (7, 1, 21),
    178: (9, 1, 21),
    179: (2, 1, 21),
    180: (14, 1, 21),
    181: (9, 1, 21),
    182: (9, 1, 21),
    183: (14, 1, 21),
    184: (18, 1, 21),
    185: (17, 1, 21),
    186: (3, 1, 21),
    187: (1, 1, 21),
    188: (21, 1, 21),
    189: (1, 1, 21),
    190: (13, 1, 21),
    191: (6, 1, 21),
    192: (2, 1, 21),
    193: (12, 1, 21),
    194: (11, 1, 21),
    195: (17, 1, 21),
    196: (11, 1, 21),
    197: (12, 1, 21),
    198: (15, 1, 21),
    199: (6, 1, 21),
    200: (14, 1, 21),
}
# Output bias, then four groups of hidden bias, four input weights, and output weight.
PARAMETERS = (
    -0.03128852365538476,
    -0.5314774355478585, 0.40745767070911804, -0.3344977876078336, 0.9139619916491211, 0.8954153209691866, 0.4900822782702744,
    -0.16615290231537105, -0.055511005860753304, 0.4684199538035317, 0.15119393952190882, 1.0365683369198813, 0.0459342064941302,
    -0.3299874126072973, 0.15888687937986112, -0.13644290393684058, 0.1115392149752005, 0.6821896243514503, 0.47233079476747647,
    -0.41208209847100097, -0.3092874865885824, 0.0131298878230155, 0.33273830805905164, 1.3306336479634056, 0.46844668998848654,
)


def choose_action(observation, parameters=PARAMETERS):
    height = observation["positionY"]
    speed = observation["velocityY"]
    distance = observation["gateDistance"]
    gap = observation["gapOffset"]
    score = parameters[0]
    for offset in range(1, len(parameters), 6):
        bias, height_weight, speed_weight, distance_weight, gap_weight, output_weight = parameters[offset:offset + 6]
        activation = (bias + height_weight * height + speed_weight * speed
                      + distance_weight * distance + gap_weight * gap)
        score += output_weight * tanh(activation)
    return score > 0


@lru_cache(maxsize=1)
def saved_population():
    report = Path(__file__).resolve().parent.parent / "experiments" / "linear-vs-four-neuron.json"
    with report.open() as stream:
        results = json.load(stream)
    seed = results["siteCandidate"]["seed"]
    replicate = next(row for row in results["replicates"] if row["seed"] == seed)
    branch = next(row for row in replicate["branches"] if row["name"] == "Four hidden neurons")
    history = branch["history"]
    for filename in ("four-neuron-gen-26-to-100.json", "four-neuron-gen-101-to-200.json"):
        if max(GENERATION_CANDIDATES) <= history[-1]["generation"]:
            break
        with report.with_name(filename).open() as stream:
            continuation = json.load(stream)
        if continuation["seed"] != seed:
            raise ValueError("Saved generations use a different mutation seed.")
        history = history + continuation["history"]
    return {
        (generation["generation"], row["candidate"]): tuple(row["parameters"])
        for generation in history
        for row in generation["candidates"]
    }


def policy_for_generation(generation, candidate=None):
    winner, _, _ = GENERATION_CANDIDATES[generation]
    selected = winner if candidate is None else candidate
    return partial(choose_action, parameters=saved_population()[generation, selected])
