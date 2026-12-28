# Flappy Bird AI Experiment

## Goal

Clear 1,000 consecutive gates on each of 100 unseen courses. The three-neuron checkpoint and the simplified four-bit controller both reached **100/100 on Validation v1**. The reserved final test is the next independent benchmark.

## Experiments

### Experiment 1 — Hand-written baseline

The hand-written baseline in `models/hand_rule.py` flaps when `gapOffset` exceeds `0.20`, regardless of vertical speed. It has completed Validation v1.

Across 100 fixed validation courses, the baseline cleared **64.25 gates on average** and **43.5 at the median**. Scores ranged from **2 to 319 gates**, with a population standard deviation of **60.05 gates**. **0 of 100** courses reached the 1,000-gate endpoint. The best run was on seed `10120`.

The **Single Run** tab shows a live test on the selected seed. **100 Runs** shows the 100 fixed validation courses in a live grid. Each new batch resets the selected engine’s statistics, archives the previous report, and recalculates the summary once all 100 runs finish.

### Experiment 2 — Linear policy — Neuro Evolution

![Flappy Bird linear policy diagram](linear-policy.png)

The model gives bird height, vertical speed, distance to the pipe, and gap offset one weight each. A single trainable layer adds the four weighted inputs and a bias. A positive score makes the bird flap. A score of zero or below makes it coast.

**Training method.** We chose neuroevolution and started with a policy that already flies. Reusing the hand-written rule gives us a working parent and a direct comparison for its mutated copies.

#### How we built the first population

1. **Write and measure the baseline.** The original hand-written policy in `models/hand_rule.py` flaps when `gapOffset > 0.20`, regardless of whether the bird is rising or falling. Its 100-run Validation v1 results are the reference for Experiment 2.

2. **Express the same rule as a linear policy.** In `models/linear.py`, the four weights start at `[0.0, 0.0, 0.0, 1.0]` for bird height, vertical speed, distance to the gate, and gap offset. The bias is `-0.20`, so the score starts as `gapOffset - 0.20`. The simulator labels this policy **neuro evolution**. With these settings, its flap decisions matched the hand-written rule tick for tick on course seeds `37`, `42`, and `10018`.

3. **Keep the parent and make 20 copies.** Candidate `0` is the unchanged reference. For each copy, independently add a uniformly sampled value from `−0.03` to `+0.03` to each of its four weights and bias. Every copy starts from the same parent. The first population has **21 candidates**.

4. **Make the population reproducible.** Run `python3 models/linear.py` to print the population generated with mutation seed `42`. The mutation seed controls the parameter changes. Course seeds control the pipe layouts used to score those candidates.

#### Generations 1 and 2

Generation 1 evaluated all 21 candidates on the same 100 training courses. Candidate 19 led with **72.53 gates on average**, followed by candidate 11 at **72.17** and candidate 18 at **69.27**. The unchanged baseline averaged **64.81** on those training courses. [Generation 1 rankings](https://docs.google.com/spreadsheets/d/1zZr7-58zPT-xWH-zQJtfLIHM2cxSpaALfsyQyRy3ykE/edit#gid=2017345633)

Generation 2 used those three parents. Each produced seven offspring with fresh changes of up to ±0.03 per parameter, using mutation seed `43`. This became the main training procedure. Rank by average gates on the same 100 training courses, break ties by lower candidate ID, and mutate the top three. The policy keeps four weights and one bias. With no elitism, every slot goes to a mutated offspring. Generation 2 candidate 3 led at **75.31 gates on average**. [Generation 2 rankings](https://docs.google.com/spreadsheets/d/1zZr7-58zPT-xWH-zQJtfLIHM2cxSpaALfsyQyRy3ykE/edit#gid=202600201)

#### Generations 3 through 10

Generation 9 candidate 2 recorded the first 1,000-gate finish on training seed `1576538993`. Generation 10 candidate 1 led its generation with **295.67 gates on average** and **7 of 100** finished training courses.

#### Mean gates training through Generation 200

The mean-gates winner at Generation 100 was **candidate 3**. It completed **66 of 100 validation courses** and averaged **817.12 gates**. After 100 more generations, Generation 200 **candidate 15** completed **55 of the same 100 courses** and averaged **761.23 gates**. Both had a median of 1,000. Generation 100 remains the stronger of these two checkpoints on Validation v1. [Generation 100 results](https://docs.google.com/spreadsheets/d/1zZr7-58zPT-xWH-zQJtfLIHM2cxSpaALfsyQyRy3ykE/edit#gid=202600221)

#### Validation courses completed

![Runs reaching 1,000 gates on Validation v1. Hand-written baseline 0/100, Generation 100 66/100, Generation 200 55/100.](validation.svg)

### Experiment 3 — Four-neuron controller

We kept the linear policy’s four inputs and added one hidden layer of four neurons. Generation 200, candidate 14 cleared **67/100** Validation v1 courses and averaged **815.65 gates**. It became the common parent for the lookahead trials.

### Experiment 4 — Why models failed on steep drops

Three controllers failed on 21 of the same courses. A pathfinder completed all 21 under the simulator’s rules. All 63 recorded collisions occurred at the upper pipe on entry to a much lower gap. The bird was still rising when it left the previous gate. Adding an earlier flap and returning control to the original policy got the bird past the failing gate in 61 of the 63 replays.

### Experiment 5 — Lookahead pilot

We added a fifth input representing the height difference between the current and following gaps. Its four weights started at zero, so both branches began with the same flap decisions. Both started from four-neuron Generation 200, candidate 14. With mutation seed 2718, the four-input control finished **67/100** and the lookahead branch finished **74/100** on Validation v1.

### Experiment 6 — Five paired lookahead trials

Each pair repeated the pilot’s setup for 100 generations. Both branches used 21 candidates per generation, seven mutated copies of each of the three best parents, and no elites. Mutations were bounded by ±0.03, with matched changes to the 25 shared parameters. Each branch chose its best checkpoint by mean gates on the same 100 training courses. The table counts runs that reached 1,000 gates on the same 100 validation courses.

| Mutation seed | Four-input control | Five-input lookahead | Difference |
| ---: | ---: | ---: | ---: |
| 2719 | 66 | 72 | +6 |
| 2720 | 59 | 69 | +10 |
| 2721 | 67 | 65 | -2 |
| 2722 | 70 | 80 | +10 |
| 2723 | 72 | 67 | -5 |
| **Mean** | **66.8** | **70.6** | **+3.8** |

Lookahead won three of five pairs and averaged 9.2 finishes on the 21 shared failure courses, compared with 4.2 for control. Its worst ten runs averaged 100.36 gates across the five pairs, compared with 133.36 for control. The results vary across mutation seeds, so five pairs provide limited evidence of a consistent advantage. [Per-course scores for all five pairs](lookahead-validation.csv)

### Experiment 7 — Practice on steep transitions

We trained a six-neuron controller on 5,896 three-gate windows sampled from training courses. The windows balanced steep drops, moderate drops, climbs, and ordinary transitions. The best checkpoint finished **71/100** full training courses and was screened out before validation.

### Experiment 8 — Three neurons reach 100/100

Repeated flaps lift the bird 5 pixels as the gate moves 2 pixels each tick. We used that **2.5-to-1 ratio** to design the slope of a flap threshold that depends on distance to the gate. After a hand-designed prototype cleared the training courses, we encoded its structure in a three-neuron network and evolved three thresholds from a different starting point.

The network reads bird height, gate distance, and gap offset. Two neurons determine how far below the gap center the bird can drift before flapping. A third makes it flap near the floor. Evolution adjusted those three thresholds while the slope stayed fixed.

We evaluated 21 candidates per generation for 30 generations using mutation seed 454. Each of the top three parents produced seven descendants, with no elites. Each threshold could change by up to 2 pixels per mutation. Fitness ranked 1,000-gate training finishes first, then mean training gates. The earliest checkpoint won a tie.

| Generation | Best candidate | Training finishes | Mean training gates |
| ---: | ---: | ---: | ---: |
| 1 | 9 | 0 | 29.12 |
| 2 | 5 | 0 | 44.40 |
| 3 | 6 | 0 | 103.88 |
| 4 | 2 | 100 | 1,000 |

Generation 4, candidate 2 was frozen before validation and cleared **1,000 gates on all 100 Validation v1 courses**. In the following equivalent rule, `y` is the top of the bird’s hitbox, `x` is the gate’s leading edge minus the bird’s left edge, and `d` is the bird’s center minus the gap center. All three are in pixels.

```python
flap = (y >= 349) or (d >= 14 and d >= 2.5 * x - 25.5)
```

GPU and CPU agreed on every outcome and tick count, and the saved Python policy matched all 7,868,300 validation decisions. A separate check covered 277,380 reachable gate transitions under the current physics. The tightest pipe clearance was one pixel. [Winning checkpoint’s 100 validation runs](three-neuron-validation.csv)

### Experiment 9 — From three neurons to a four-bit controller

Could we keep the three-neuron winner’s score with fewer measurements and simpler arithmetic? We started with Generation 4, candidate 2 from Experiment 8 and kept the same physics, 1,000-gate target, and 100 Validation v1 courses.

#### What we could remove

**Quantization** reduces the number of values a signal can take. Replacing each hidden neuron’s smooth output with a single yes/no decision preserved all 7,868,300 flap and coast decisions on the original validation flights. Rounding the three hidden biases to five bits with a shared scale also gave 100/100 with binary activations. Four-bit biases gave 0/100. Rounding can shift the moment the bird flaps by a critical tick.

**Pruning** removes connections or biases. We tried every combination of keeping or zeroing the 11 nonzero parameters, with both smooth and binary activations. Of the 2,048 combinations in each case, only the intact model finished all 100 courses. Simply removing the floor guard failed, even though it was rarely active.

#### Changing the inputs

The original approach rule let the bird fall farther when the gate was farther away. At long distances the permitted drop grew so large that the bird needed its floor guard. We capped that allowance, then searched on training courses for a few distance bands with fixed flap thresholds. This let us drop the height input and all three hidden neurons. The new policy flies a different path from the original.

| Horizontal distance to the gate’s leading edge | Flap when the bird’s center is this far below the gap center |
| --- | --- |
| 25 pixels or more | 37 pixels or more |
| 17–24 pixels | 29 pixels or more |
| 16 pixels or less, including inside the gate | 10 pixels or more |

The [Python controller](../models/four_bit.py) converts the observations back to pixels, then counts how many thresholds each measurement crosses.

```python
distance = int(x >= 17) + int(x >= 25)
offset = int(d >= 10) + int(d >= 29) + int(d >= 37)
flap = offset > distance
```

For example, 20 pixels from the gate and 30 pixels below center gives distance 1 and offset 2, so the bird flaps. At 25 pixels away, the same offset gives a tie and the bird coasts.

**Four bits** describes the two encoded readings. Distance uses two bits for values 0–2 and offset uses two bits for values 0–3. The five thresholds require additional storage. The comparison is equivalent to a perceptron with weights +1 for offset and −1 for distance, zero bias, and no hidden layer. We classify it as a fixed rule because we designed the encoding and searched for the thresholds separately from neuroevolution.

#### Why we kept four bits

| Controller | Runs reaching 1,000 gates on Validation v1 | Gates cleared on stress seed `3476708067` |
| --- | ---: | ---: |
| Original three-neuron checkpoint | 100/100 | 1,000 |
| Three-bit inputs | 100/100 | 2 |
| Four-bit inputs | 100/100 | 1,000 |

The three-bit version used just two distance bands, with a cutoff at 72 pixels and flap thresholds of 18 and 54 pixels. On the extra stress course, the gap center dropped from 133 to 310 pixels. The bird touched the upper pipe at gate three. The four-bit version passed that gate and finished the course.

The [four-bit validation report](../experiments/four_bit.py-test.json) records all 100 seeds and outcomes. Python and browser replay agreed on all 7,868,300 decisions. In a separate check, we took every reachable state at the start of a gate and tried all 180 legal gap heights until no new states appeared. The controller survived **1,559,520 transitions** with a minimum clearance of one pixel at the pipes and 35 pixels above the floor. This check applies to the current simulator physics. The reserved final-test courses remain unplayed.

## Simulator

- **Mechanics.** Use Android v1.3 as documented by Flappy Bird Restored. The glider runs at 60 ticks per second, truncates vertical position each tick, and treats hitbox edge contact as a collision. [Reference](https://github.com/FlappyBirdRestored/flappybird-restored/tree/08e76fcd8d31c4ae1b55d696c097f95d94228436)

- **Seeded starts.** Each run starts with a flap and stages the first gate offscreen. The course seed reproduces the gate sequence. The seed field and Play button sit in the Human panel.

- **Scoring.** Track arcade points at the leading-edge crossing. Use fully cleared gates for the AI benchmark.

- **Verification.** Eight simulator tests pass, covering flight trajectory, collision boundaries, scoring order, seed replay, observations, and episode outcomes.

- **Playable simulator.** Humans flap with Space or tap. Python engines support Single Run and a live 100-run grid, with speed and pause controls. The neuro evolution panel shows every tenth generation through 200 and lets you choose any candidate from a listed generation.

- **Reference fidelity.** The simulator uses Android v1.3 flight constants, collision rules, and pipe spacing. It starts each episode from a fresh state, while the original carries pipe state across attempts. Frame-by-frame APK parity remains unverified. [Android v1.3 reference](https://github.com/FlappyBirdRestored/flappybird-restored)

## Experiment design

- **Model inputs and action.** Each Python model lives in its own file and chooses flap or coast once per tick. The original four inputs were bird height, vertical velocity, gate distance, and gap offset. Lookahead adds the height difference to the next gap. The three-neuron winner uses height, gate distance, and gap offset.

  ![Flight Lab gate measurements showing the bird hitbox, the gate’s leading edge, the top, center, and bottom of the gap, and where gate distance and gap offset are measured](gate-measurements.png)

  The blue arrow measures horizontally from the left edge of the bird’s hitbox to the gate’s leading edge. The purple arrow measures vertically from the gap center to the center of the bird’s hitbox. The simulator divides these measurements by 288 and 48 respectively. In the example, the model receives `gateDistance = 0.375` and `gapOffset = -0.5`.

- **Run record.** Each batch saves the course seed, fully cleared gates, survival time in ticks and seconds, and outcome. Run Details also shows the seed suite, model file and version, simulator version, and 1,000-gate endpoint. The baseline report lives at `experiments/baseline-100.json`.

- **Seed split.** `seeds/training.json`, `seeds/validation.json`, and `seeds/final-test.json` each contain 100 distinct course seeds with no overlap. Training used only the training list. Validation v1 compared checkpoints and informed follow-up experiments. The 100 reserved final-test courses are still unplayed.

## Training strategies

- **Neuroevolution.** Score complete policies, select the top performers as parents, and mutate their weights to create the next generation. Experiment 2 uses this method.

- **Random search.** Score independently sampled weight sets and keep the best. Use it as a control for neuroevolution with the same architecture and training budget.

- **Policy-gradient reinforcement learning.** Sample flap or coast during training and raise the probability of actions associated with higher return. REINFORCE is the first candidate in this family.

- **Q-learning or DQN.** Estimate future return for flap and coast from the current observation. DQN uses a network to estimate those two values.

- **Imitation learning.** Train a policy on observations and flap decisions recorded from a human or another controller. Evaluate it on whole courses to check how it recovers from its own mistakes.

## Next steps

Evaluate the frozen three-neuron checkpoint, four-bit controller, and hand-written baseline on the same 100 reserved final-test courses. Report those scores separately from Validation v1.
