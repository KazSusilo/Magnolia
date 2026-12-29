import type { Metadata } from "next";
import { RoomTimePicker } from "@/features/mockup-room-time/Picker";

export const metadata: Metadata = { title: "Room time mockups · Magnolia" };

/** MOCKUP ONLY (exp/room-time-warning-mockups): pick an option, then open a room on this browser to see it. */
export default function Page() {
  return <RoomTimePicker />;
}
