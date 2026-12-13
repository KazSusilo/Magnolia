import type { Metadata } from "next";
import { RoomPage } from "@/features/rooms/RoomPage";

// A generic title on purpose: the code isn't shown in tab titles, bookmarks' names or window lists (#12 P6,
// #25 P8). (It's still in the URL, which is how sharing the link works.)
export const metadata: Metadata = { title: "Room · Magnolia" };

/** Every room's page, /room/CODE (#25 P5): one static page; the code is read in the browser (#44 P1). */
export default function Page() {
  return <RoomPage />;
}
