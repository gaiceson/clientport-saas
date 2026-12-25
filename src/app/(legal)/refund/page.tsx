import type { Metadata } from "next";
import { LegalPage } from "../legal-page";

export const metadata: Metadata = { title: "Refund Policy" };

export default function RefundPage() {
  return <LegalPage slug="refund" />;
}
