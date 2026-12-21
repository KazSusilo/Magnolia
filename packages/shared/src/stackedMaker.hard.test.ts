import { makerSuite } from "./test/stackedMakerSuite";

// #74 P12's floors for hard: different piles in 1,000 for each round, 90% of the spec's measured numbers.
makerSuite("hard", [351, 575, 702, 725, 872, 896, 788, 900, 789, 900]);
