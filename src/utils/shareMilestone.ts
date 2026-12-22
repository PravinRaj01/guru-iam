import { createPost } from "@/services/communityService";
import { errorMessage } from "@/lib/errors";

export async function shareMilestone(days: number, isAnonymous: boolean = false) {
  try {
    await createPost({
      type: "milestone_share",
      message: `${isAnonymous ? "Someone" : "A community member"} reached ${days} days of sobriety! 🎉`,
      anonymous: isAnonymous,
    });

    return { success: true };
  } catch (error) {
    console.error("Error sharing milestone:", error);
    return { success: false, error: errorMessage(error) };
  }
}
