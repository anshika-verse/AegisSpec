import Link from "next/link";
import { ShieldQuestion } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";

export default function NotFoundPage() {
  return (
    <div className="py-10">
      <EmptyState
        icon={ShieldQuestion}
        title="Resource not found"
        description="The requested review, finding, or page does not exist or is outside your authorized workspace."
        action={
          <Link
            href="/"
            className="inline-flex items-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
          >
            Return to dashboard
          </Link>
        }
      />
    </div>
  );
}
