import { redirect } from "next/navigation";

/** The goods market lives at /play/market now. */
export default function TradeRedirect() {
  redirect("/play/market");
}
