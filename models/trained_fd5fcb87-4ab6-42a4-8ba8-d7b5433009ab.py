"""Neuroevolution checkpoint trained in Tiny Flight Lab."""
from math import tanh

MODEL_NAME = "Custom 5–4–1 · fd5fcb"
DEFAULT_GENERATION = 61
GENERATION_CANDIDATES = {61: (18, 18, 18)}
INPUTS = ["positionY","velocityY","gateDistance","gapOffset","nextGapDelta"]
LAYERS = [4]
MUTATION_SEED = 42
GENERATIONS_TRAINED = 100
TRAINING_AVERAGE = 193.37
WEIGHTS = [
    [
        [-0.6716940245497973,0.007512846356257791,0.03885771334636957,0.2822276847017929,0.8706014556391166,0.03426961254794151],
        [0.0707964064227417,-0.04354410024359823,-0.21521548699121926,0.10530471310950815,-0.11616708701010786,0.17739388153888289],
        [0.09025829137768598,-0.07505754788406194,0.1887506856350228,-0.07153788895346225,0.01862873710691928,-0.07080370056442917],
        [0.055443636858835826,0.031648515011183945,0.1883841102104634,-0.14749055532272903,0.1717629921622574,-0.058943230896256776],
    ],
    [
        [0.03557892879936848,1.010004048589617,-0.19799062786158178,0.11303485665936021,0.2246220321580768],
    ],
]


def choose_action(observation):
    values = [observation[feature] for feature in INPUTS]
    for layer in WEIGHTS[:-1]:
        values = [tanh(weighted_sum(neuron, values)) for neuron in layer]
    return weighted_sum(WEIGHTS[-1][0], values) > 0


def weighted_sum(neuron, values):
    score = neuron[0]
    for weight, value in zip(neuron[1:], values):
        score += weight * value
    return score


def policy_for_generation(generation, candidate=None):
    winner, _, _ = GENERATION_CANDIDATES[generation]
    if candidate is not None and candidate != winner:
        raise ValueError("That candidate is unavailable.")
    return choose_action
