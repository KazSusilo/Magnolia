import type { Metadata } from "next";
import { CardStreakLobby } from "@/features/card-streak/CardStreakLobby";

// MOCKUP (exp/card-streak-mockups).
export const metadata: Metadata = { title: "Card Streak · Magnolia" };

export default function CardStreakPage() {
  return <CardStreakLobby />;
}
