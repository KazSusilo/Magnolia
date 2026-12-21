import { makerSuite } from "./test/stackedMakerSuite";

// #74 P12's floors for normal: different piles in 1,000 for each round, 90% of the spec's measured numbers.
makerSuite("normal", [337, 359, 280, 557, 606, 675, 833, 867, 681, 896]);
