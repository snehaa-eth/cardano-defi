import { redirect } from "next/navigation";

/** The calendar is now a view of the Streams page; old links land there. */
export default function Page() {
  redirect("/streams?view=calendar");
}
