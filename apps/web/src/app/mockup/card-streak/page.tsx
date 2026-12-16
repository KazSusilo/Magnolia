import type { Metadata } from "next";
import { CardStreakGame } from "@/features/card-streak/CardStreakGame";

// MOCKUP (exp/card-streak-mockups): the game against a pretend partner.
export const metadata: Metadata = { title: "Card Streak (mockup) · Magnolia" };

export default function CardStreakMockupPage() {
  return <CardStreakGame />;
}
