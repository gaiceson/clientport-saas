import { Suspense } from "react";
import { PageLoading } from "@/components/ui";

export default function LegalLayout({ children }: LayoutProps<"/">) {
  return <Suspense fallback={<PageLoading />}>{children}</Suspense>;
}
