# Flappy Bird AI Experiment

## Goal

Clear 1,000 consecutive gates on each of 100 unseen courses.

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

## Simulator

- **Mechanics.** Use Android v1.3 as documented by Flappy Bird Restored. The glider runs at 60 ticks per second, truncates vertical position each tick, and treats hitbox edge contact as a collision. [Reference](https://github.com/FlappyBirdRestored/flappybird-restored/tree/08e76fcd8d31c4ae1b55d696c097f95d94228436)

- **Seeded starts.** Each run starts with a flap and stages the first gate offscreen. The course seed reproduces the gate sequence. The seed field and Play button sit in the Human panel.

- **Scoring.** Track arcade points at the leading-edge crossing. Use fully cleared gates for the AI benchmark.

- **Verification.** Eight simulator tests pass, covering flight trajectory, collision boundaries, scoring order, seed replay, observations, and episode outcomes.

- **Playable simulator.** Humans flap with Space or tap. Python engines support Single Run and a live 100-run grid, with speed and pause controls. The neuro evolution panel shows every tenth generation through 200 and lets you choose any candidate from a listed generation.

- **Reference fidelity.** The simulator uses Android v1.3 flight constants, collision rules, and pipe spacing. It starts each episode from a fresh state, while the original carries pipe state across attempts. Frame-by-frame APK parity remains unverified. [Android v1.3 reference](https://github.com/FlappyBirdRestored/flappybird-restored)

## Experiment design

- **Model inputs and action.** Each Python model lives in its own file. Before each tick, it observes bird height, vertical velocity, distance to the current gate, and vertical offset from the gap center, then chooses flap or coast. It can read the gate before it appears onscreen.

  ![Flight Lab gate measurements showing the bird hitbox, the gate’s leading edge, the top, center, and bottom of the gap, and where gate distance and gap offset are measured](gate-measurements.png)

  The blue arrow measures horizontally from the left edge of the bird’s hitbox to the gate’s leading edge. The purple arrow measures vertically from the gap center to the center of the bird’s hitbox. The simulator divides these measurements by 288 and 48 respectively. In the example, the model receives `gateDistance = 0.375` and `gapOffset = -0.5`.

- **Run record.** Each batch saves the course seed, fully cleared gates, survival time in ticks and seconds, and outcome. Run Details also shows the seed suite, model file and version, simulator version, and 1,000-gate endpoint. The baseline report lives at `experiments/baseline-100.json`.

- **Seed split.** `seeds/training.json`, `seeds/validation.json`, and `seeds/final-test.json` each contain 100 distinct course seeds with no overlap. Use training courses to learn, the current **100 Runs** tab to compare revisions on Validation v1, and the reserved final-test courses after freezing the model.

## Training strategies

- **Neuroevolution.** Score complete policies, select the top performers as parents, and mutate their weights to create the next generation. Experiment 2 uses this method.

- **Random search.** Score independently sampled weight sets and keep the best. Use it as a control for neuroevolution with the same architecture and training budget.

- **Policy-gradient reinforcement learning.** Sample flap or coast during training and raise the probability of actions associated with higher return. REINFORCE is the first candidate in this family.

- **Q-learning or DQN.** Estimate future return for flap and coast from the current observation. DQN uses a network to estimate those two values.

- **Imitation learning.** Train a policy on observations and flap decisions recorded from a human or another controller. Evaluate it on whole courses to check how it recovers from its own mistakes.

## Next steps

1. Review the early crashes on Validation v1 for the strongest saved checkpoint before choosing a policy to freeze.

2. Freeze the chosen candidate’s weights and preserve the course seeds and simulator version.

3. Compare the frozen model and the baseline on the same 100 reserved final-test courses.

Use the linear results to decide whether to try a larger model. Explore quantization once a trained reference model is available.
