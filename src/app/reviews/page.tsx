import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { ReviewTable } from "@/components/reviews/review-table";
import { ErrorState } from "@/components/ui/error-state";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { getDashboardDataForUser } from "@/lib/db/queries";

export const dynamic = "force-dynamic";

export default async function ReviewsPage() {
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    redirect("/sign-in?next=%2Freviews");
  }

  let reviews = null;
  try {
    const data = await getDashboardDataForUser(auth.supabase, auth.user.id, {
      limit: 50,
    });
    reviews = data.reviews;
  } catch {
    reviews = null;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pull Request Reviews"
        description="Browse queued, analyzing, completed, and failed pull request security reviews."
      />
      {reviews === null ? (
        <ErrorState
          title="Unable to load reviews"
          message="Verify that Supabase migrations are applied and your session is active."
        />
      ) : (
        <ReviewTable
          reviews={reviews}
          state={reviews.length === 0 ? "empty" : "populated"}
        />
      )}
    </div>
  );
}
