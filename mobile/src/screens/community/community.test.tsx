import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { subDays } from "date-fns";
import * as Sharing from "expo-sharing";
import { router, useIsFocused, useLocalSearchParams } from "expo-router";
import { captureRef } from "react-native-view-shot";

import { Community } from "@/screens/community";
import { dialog } from "@/components/dialog";
import { Comments } from "@/screens/community/comments";
import { EditPost } from "@/screens/community/edit-post";
import { captureSize } from "@/screens/community/milestone-picture";
import { ShareMilestone } from "@/screens/community/share";
import { BlockedMembers } from "@/screens/settings/blocked-members";
import { fakeApi, profile, renderWithProviders, saveSession } from "@/test-utils";

const now = new Date();
const post = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  type: "milestone",
  message: "30 days sober!",
  anonymous: false,
  created_at: subDays(now, 1).toISOString(),
  public_profiles: { pseudonym: "Meena", level: 3, xp: 400 },
  love_count: 3,
  comment_count: 0,
  loved_by_me: false,
  is_mine: false,
  ...overrides,
});
const comment = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  interaction_id: "p1",
  content: "So proud of you",
  created_at: subDays(now, 1).toISOString(),
  public_profiles: { pseudonym: "Arun" },
  is_mine: false,
  ...overrides,
});
const stats = {
  total_members: 120,
  online_members: 4,
  milestones_this_week: 9,
  loves_this_week: 30,
  comments_this_week: 12,
};

type Routes = Parameters<typeof fakeApi>[0];
function routes(overrides: Routes = {}): Routes {
  return {
    "GET /profiles/me": { body: profile({ sobriety_start_date: subDays(now, 10).toISOString() }) },
    "GET /notifications": { body: [] },
    "GET /community/posts": { body: [post("p1")] },
    "GET /community/posts/new": { body: { count: 0 } },
    "GET /community/stats": { body: stats },
    "POST /community/heartbeat": { status: 204 },
    ...overrides,
  };
}

const ask = (params: Record<string, string> = {}) => jest.mocked(useLocalSearchParams).mockReturnValue(params);
const urls = (api: jest.Mock) => api.mock.calls.map(([url]) => String(url));
const sent = (api: jest.Mock, method: string, path: string) =>
  api.mock.calls.filter(([url, init]) => String(url).includes(path) && init?.method === method);
const refused = (status: number, detail: string) => ({ status, body: { detail } });

let alert: jest.SpyInstance;
beforeEach(() => {
  saveSession();
  ask();
  jest.mocked(useIsFocused).mockReturnValue(true);
  jest.mocked(router.push).mockClear();
  jest.mocked(router.back).mockClear();
  jest.mocked(captureRef).mockClear();
  jest.mocked(Sharing.shareAsync).mockClear();
  alert = jest.spyOn(dialog, "alert").mockImplementation(() => {});
});
afterEach(() => alert.mockRestore());

/** The buttons of the last alert shown. */
const alertButtons = () => alert.mock.calls.at(-1)?.[2] ?? [];
const pressAlert = async (text: string) => {
  await alertButtons()
    .find((b: { text?: string }) => b.text === text)
    ?.onPress?.();
};

describe("Community feed", () => {
  it("shows the week's figures, who's online and the latest posts", async () => {
    fakeApi(routes());
    await renderWithProviders(<Community />);

    expect(await screen.findByText("30 days sober!")).toBeTruthy();
    expect(screen.getByText("Meena")).toBeTruthy();
    expect(screen.getByText("Lvl 3")).toBeTruthy();
    expect(screen.getByText("30 Days")).toBeTruthy();
    expect(await screen.findByLabelText("Members: 120")).toBeTruthy();
    expect(screen.getByLabelText("Milestones this week: 9")).toBeTruthy();
    expect(screen.getByText("4 online now")).toBeTruthy();
  });

  it("loads the next 20 posts at the end of the feed (#290)", async () => {
    let page = 0;
    const api = fakeApi(
      routes({
        "GET /community/posts": () => {
          page += 1;
          const first = page === 1 ? 0 : 20;
          const count = page === 1 ? 20 : 2;
          return { body: Array.from({ length: count }, (_, n) => post(`p${first + n}`)) };
        },
      }),
    );
    await renderWithProviders(<Community />);
    await screen.findAllByText("30 days sober!");

    await fireEvent(screen.getByTestId("community-feed"), "onEndReached");
    await waitFor(() => expect(urls(api).some((u) => u.includes("after=p19"))).toBe(true));

    // The last page was short: nothing more to ask for
    await fireEvent(screen.getByTestId("community-feed"), "onEndReached");
    expect(urls(api).filter((u) => u.includes("/community/posts?"))).toHaveLength(2);
  });

  it("offers new posts as a button instead of reloading the feed (#291)", async () => {
    const api = fakeApi(routes({ "GET /community/posts/new": { body: { count: 2 } } }));
    await renderWithProviders(<Community />);

    await fireEvent.press(await screen.findByRole("button", { name: "2 new posts" }));

    await waitFor(() => expect(urls(api).filter((u) => u.includes("/community/posts?"))).toHaveLength(2));
    expect(urls(api).some((u) => u.includes("/community/posts/new?since="))).toBe(true);
  });

  it("hides the name and level of an anonymous post, and marks a finished goal", async () => {
    fakeApi(
      routes({
        "GET /community/posts": {
          body: [
            post("p1", { anonymous: true, public_profiles: null }),
            post("p2", { type: "goal_completed", message: "I finished my goal: Walk 🎯" }),
          ],
        },
      }),
    );
    await renderWithProviders(<Community />);

    expect(await screen.findByText("Anonymous Warrior")).toBeTruthy();
    expect(screen.getByText("Goal reached")).toBeTruthy();
    expect(screen.getAllByText(/^Lvl/)).toHaveLength(1);
  });

  it("asks for the first milestone when the feed is empty", async () => {
    fakeApi(routes({ "GET /community/posts": { body: [] } }));
    await renderWithProviders(<Community />);

    expect(await screen.findByText("No milestones yet")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Share a milestone" }));
    expect(router.push).toHaveBeenCalledWith("/share-milestone");
  });

  it("sorts the popular feed by loves or comments, and reads only your posts under Mine", async () => {
    const api = fakeApi(routes());
    await renderWithProviders(<Community />);
    await screen.findByText("30 days sober!");

    await fireEvent.press(screen.getByRole("tab", { name: "Popular" }));
    await waitFor(() => expect(urls(api).some((u) => u.includes("sort=loves"))).toBe(true));
    await fireEvent.press(screen.getByRole("radio", { name: "Most comments" }));
    await waitFor(() => expect(urls(api).some((u) => u.includes("sort=comments"))).toBe(true));

    await fireEvent.press(screen.getByRole("tab", { name: "Mine" }));
    await waitFor(() => expect(urls(api).some((u) => u.includes("mine=true"))).toBe(true));
    expect(screen.queryByRole("radio", { name: "Most comments" })).toBeNull();
  });

  it("goes back to the latest posts from an empty popular feed", async () => {
    fakeApi(routes({ "GET /community/posts": { body: [] } }));
    await renderWithProviders(<Community />);

    await fireEvent.press(await screen.findByRole("tab", { name: "Popular" }));
    await fireEvent.press(await screen.findByRole("button", { name: "See the latest milestones" }));
    expect(screen.getByRole("tab", { name: "Latest" })).toBeSelected();
  });

  it("loves a post at once, then unloves it", async () => {
    let loved = false;
    const api = fakeApi(
      routes({
        "GET /community/posts": () => ({ body: [post("p1", { loved_by_me: loved, love_count: loved ? 4 : 3 })] }),
        "PUT /community/posts/p1/love": () => ((loved = true), { status: 204 }),
        "DELETE /community/posts/p1/love": () => ((loved = false), { status: 204 }),
      }),
    );
    await renderWithProviders(<Community />);

    await fireEvent.press(await screen.findByRole("button", { name: "Love, 3" }));
    expect(await screen.findByRole("button", { name: "Love, 4" })).toBeSelected();
    expect(sent(api, "PUT", "/community/posts/p1/love")).toHaveLength(1);

    await fireEvent.press(screen.getByRole("button", { name: "Love, 4" }));
    expect(await screen.findByRole("button", { name: "Love, 3" })).not.toBeSelected();
    expect(sent(api, "DELETE", "/community/posts/p1/love")).toHaveLength(1);
  });

  it("puts a love back and says why when the email isn't confirmed", async () => {
    fakeApi(routes({ "PUT /community/posts/p1/love": refused(403, "Confirm your email to take part") }));
    await renderWithProviders(<Community />);

    await fireEvent.press(await screen.findByRole("button", { name: "Love, 3" }));

    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith("Confirm your email first", expect.any(String), undefined, { tone: "error" }),
    );
    expect(await screen.findByRole("button", { name: "Love, 3" })).not.toBeSelected();
  });

  it("opens a post's comments", async () => {
    fakeApi(routes({ "GET /community/posts": { body: [post("p1", { anonymous: true, comment_count: 2 })] } }));
    await renderWithProviders(<Community />);

    await fireEvent.press(await screen.findByRole("button", { name: "Comment, 2" }));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/post/[id]", params: { id: "p1", anonymous: "1" } });
  });

  it("offers to edit or delete your own post, and asks before deleting", async () => {
    const api = fakeApi(
      routes({
        "GET /community/posts": { body: [post("p1", { is_mine: true }), post("p2")] },
        "DELETE /community/posts/p1": { status: 204 },
      }),
    );
    await renderWithProviders(<Community />);

    const options = await screen.findAllByRole("button", { name: "Post options" });
    expect(options).toHaveLength(2);

    await fireEvent.press(options[0]);
    expect(alertButtons().map((b: { text: string }) => b.text)).toEqual(["Edit", "Delete", "Cancel"]);
    await pressAlert("Edit");
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/edit-post",
      params: { id: "p1", message: "30 days sober!" },
    });

    await fireEvent.press(options[0]);
    await pressAlert("Delete");
    expect(alert).toHaveBeenLastCalledWith("Delete this milestone?", expect.any(String), expect.any(Array));
    expect(sent(api, "DELETE", "/community/posts/p1")).toHaveLength(0);
    await pressAlert("Delete");
    expect(sent(api, "DELETE", "/community/posts/p1")).toHaveLength(1);
  });

  it("keeps the member counted as online while the tab is open, and not otherwise", async () => {
    const api = fakeApi(routes());
    const view = await renderWithProviders(<Community />);
    await waitFor(() => expect(sent(api, "POST", "/community/heartbeat")).toHaveLength(1));
    await view.unmount();

    jest.mocked(useIsFocused).mockReturnValue(false);
    const quiet = fakeApi(routes());
    await renderWithProviders(<Community />);
    await screen.findByText("30 days sober!");
    expect(sent(quiet, "POST", "/community/heartbeat")).toHaveLength(0);
  });
});

describe("Comments", () => {
  beforeEach(() => ask({ id: "p1", anonymous: "0" }));

  it("reports someone else's post with a reason, then drops it from the feed (#289)", async () => {
    const api = fakeApi(
      routes({
        "GET /community/posts": { body: [post("p2")] },
        "POST /community/posts/p2/report": { status: 204 },
      }),
    );
    await renderWithProviders(<Community />);

    await fireEvent.press(await screen.findByRole("button", { name: "Post options" }));
    expect(alertButtons().map((b: { text: string }) => b.text)).toEqual(["Report", "Block member", "Cancel"]);
    await pressAlert("Report");
    expect(alert).toHaveBeenLastCalledWith("Report this post", expect.any(String), expect.any(Array), { sheet: true });
    const before = urls(api).filter((u) => u.includes("/community/posts?")).length;
    await act(() => pressAlert("Spam or selling"));

    const [report] = sent(api, "POST", "/community/posts/p2/report");
    expect(JSON.parse(String(report[1].body))).toEqual({ reason: "spam" });
    expect(alert).toHaveBeenLastCalledWith("Thanks for telling us", "You won't see it again.", undefined, {
      tone: "success",
    });
    await waitFor(() =>
      expect(urls(api).filter((u) => u.includes("/community/posts?")).length).toBeGreaterThan(before),
    );
  });

  it("blocks a writer only after asking (#289)", async () => {
    const api = fakeApi(
      routes({ "GET /community/posts": { body: [post("p2")] }, "POST /community/blocks": { status: 204 } }),
    );
    await renderWithProviders(<Community />);

    await fireEvent.press(await screen.findByRole("button", { name: "Post options" }));
    await pressAlert("Block member");
    expect(alert).toHaveBeenLastCalledWith("Block this member?", expect.any(String), expect.any(Array), {
      tone: "block",
    });
    expect(sent(api, "POST", "/community/blocks")).toHaveLength(0);
    await act(() => pressAlert("Block"));
    const [block] = sent(api, "POST", "/community/blocks");
    expect(JSON.parse(String(block[1].body))).toEqual({ post_id: "p2" });
  });

  it("lists the comments with who wrote them", async () => {
    fakeApi(routes({ "GET /community/posts/p1/comments": { body: [comment("c1")] } }));
    await renderWithProviders(<Comments />);

    expect(await screen.findByText("So proud of you")).toBeTruthy();
    expect(screen.getByText("Arun")).toBeTruthy();
    expect(screen.getByText("Comments (1)")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete comment" })).toBeNull();
  });

  it("reports someone else's comment (#289)", async () => {
    const api = fakeApi(
      routes({
        "GET /community/posts/p1/comments": { body: [comment("c1")] },
        "POST /community/comments/c1/report": { status: 204 },
      }),
    );
    ask({ id: "p1" });
    await renderWithProviders(<Comments />);

    await fireEvent.press(await screen.findByRole("button", { name: "Comment options" }));
    await pressAlert("Report");
    expect(alert).toHaveBeenLastCalledWith("Report this comment", expect.any(String), expect.any(Array), {
      sheet: true,
    });
    await act(() => pressAlert("Harassment or bullying"));
    const [report] = sent(api, "POST", "/community/comments/c1/report");
    expect(JSON.parse(String(report[1].body))).toEqual({ reason: "harassment" });
  });

  it("keeps commenters anonymous on an anonymous post", async () => {
    ask({ id: "p1", anonymous: "1" });
    fakeApi(routes({ "GET /community/posts/p1/comments": { body: [comment("c1")] } }));
    await renderWithProviders(<Comments />);

    expect(await screen.findByText("Anonymous")).toBeTruthy();
    expect(screen.queryByText("Arun")).toBeNull();
  });

  it("posts a comment and clears the box", async () => {
    const posted: unknown[] = [];
    fakeApi(
      routes({
        "GET /community/posts/p1/comments": { body: [] },
        "POST /community/posts/p1/comments": (body) => (posted.push(body), { body: comment("c2") }),
      }),
    );
    await renderWithProviders(<Comments />);
    expect(await screen.findByText("No comments yet. Be the first to comment!")).toBeTruthy();

    const box = screen.getByLabelText("Add a supportive comment…");
    await fireEvent.changeText(box, "  You've got this  ");
    await fireEvent.press(screen.getByRole("button", { name: "Post comment" }));

    await waitFor(() => expect(posted).toEqual([{ content: "You've got this" }]));
    expect(screen.getByLabelText("Add a supportive comment…").props.value).toBe("");
  });

  it("says why a comment was refused and keeps the words", async () => {
    fakeApi(
      routes({
        "GET /community/posts/p1/comments": { body: [] },
        "POST /community/posts/p1/comments": refused(422, "Please keep comments supportive."),
      }),
    );
    await renderWithProviders(<Comments />);
    await screen.findByText("No comments yet. Be the first to comment!");

    await fireEvent.changeText(screen.getByLabelText("Add a supportive comment…"), "rude words");
    await fireEvent.press(screen.getByRole("button", { name: "Post comment" }));

    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith("Content not allowed", "Please keep comments supportive.", undefined, {
        tone: "error",
      }),
    );
    expect(screen.getByLabelText("Add a supportive comment…").props.value).toBe("rude words");
  });

  it("shows the helplines before a comment that sounds like a crisis, then posts it if asked (#288)", async () => {
    const posted: unknown[] = [];
    fakeApi(
      routes({
        "GET /community/posts/p1/comments": { body: [] },
        "POST /community/posts/p1/comments": (body) => {
          posted.push(body);
          return (body as { crisis_ok?: boolean }).crisis_ok
            ? { body: comment("c2") }
            : { status: 409, body: { detail: { code: "crisis", message: "…" } } };
        },
      }),
    );
    await renderWithProviders(<Comments />);
    await screen.findByText("No comments yet. Be the first to comment!");

    await fireEvent.changeText(screen.getByLabelText("Add a supportive comment…"), "I want to die");
    await fireEvent.press(screen.getByRole("button", { name: "Post comment" }));

    await waitFor(() => expect(alert).toHaveBeenCalledWith("Before you post", expect.any(String), expect.any(Array)));
    const buttons = alert.mock.calls.at(-1)![2] as { text: string; onPress?: () => unknown }[];
    expect(buttons.map((b) => b.text)).toEqual(["See helplines", "Post anyway", "Not now"]);
    expect(posted).toEqual([{ content: "I want to die" }]);

    await act(async () => {
      await buttons[1].onPress?.();
    });
    expect(posted).toEqual([{ content: "I want to die" }, { content: "I want to die", crisis_ok: true }]);
    expect(screen.getByLabelText("Add a supportive comment…").props.value).toBe("");
  });

  it("deletes your own comment after asking", async () => {
    const api = fakeApi(
      routes({
        "GET /community/posts/p1/comments": { body: [comment("c1", { is_mine: true })] },
        "DELETE /community/comments/c1": { status: 204 },
      }),
    );
    await renderWithProviders(<Comments />);

    await fireEvent.press(await screen.findByRole("button", { name: "Delete comment" }));
    expect(sent(api, "DELETE", "/community/comments/c1")).toHaveLength(0);
    await pressAlert("Delete");
    expect(sent(api, "DELETE", "/community/comments/c1")).toHaveLength(1);
  });
});

describe("Share a milestone", () => {
  it("posts the days sober, anonymous unless the privacy setting shares milestones", async () => {
    const posted: unknown[] = [];
    fakeApi(routes({ "POST /community/posts": (body) => (posted.push(body), { body: post("p9") }) }));
    await renderWithProviders(<ShareMilestone />);

    expect(await screen.findByText("Share your milestone")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Post anonymously" })).toBeChecked();
    await fireEvent.press(screen.getByRole("button", { name: "Share milestone" }));

    await waitFor(() => expect(posted).toEqual([{ type: "milestone", message: "10 days sober!", anonymous: true }]));
    expect(alert).toHaveBeenCalledWith("Milestone shared! 🎉", expect.any(String), undefined, { tone: "success" });
    expect(router.back).toHaveBeenCalled();
  });

  it("starts with the name shown when the member shares milestones, and sends their own words", async () => {
    const posted: unknown[] = [];
    fakeApi(
      routes({
        "GET /profiles/me": {
          body: profile({
            sobriety_start_date: subDays(now, 10).toISOString(),
            privacy_settings: { share_milestones: true },
          }),
        },
        "POST /community/posts": (body) => (posted.push(body), { body: post("p9") }),
      }),
    );
    await renderWithProviders(<ShareMilestone />);

    const anonymous = await screen.findByRole("switch", { name: "Post anonymously" });
    expect(anonymous).not.toBeChecked();
    await fireEvent.changeText(screen.getByLabelText("Your message (optional)"), "One day at a time");
    expect(screen.getByText("263 characters left")).toBeTruthy();
    await fireEvent(anonymous, "valueChange", true);
    await fireEvent.press(screen.getByRole("button", { name: "Share milestone" }));

    await waitFor(() => expect(posted).toEqual([{ type: "milestone", message: "One day at a time", anonymous: true }]));
  });

  it("shares a finished goal", async () => {
    ask({ goal: "Walk 20 minutes" });
    const posted: unknown[] = [];
    fakeApi(routes({ "POST /community/posts": (body) => (posted.push(body), { body: post("p9") }) }));
    await renderWithProviders(<ShareMilestone />);

    expect(await screen.findByText("Share your finished goal")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Share goal" }));

    await waitFor(() =>
      expect(posted).toEqual([
        { type: "goal_completed", message: "I finished my goal: Walk 20 minutes 🎯", anonymous: true },
      ]),
    );
    expect(alert).toHaveBeenCalledWith("Goal shared! 🎯", expect.any(String), undefined, { tone: "success" });
  });

  it("stays open and says what to do when the email isn't confirmed", async () => {
    fakeApi(routes({ "POST /community/posts": refused(403, "Confirm your email to take part") }));
    await renderWithProviders(<ShareMilestone />);

    await fireEvent.press(await screen.findByRole("button", { name: "Share milestone" }));

    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith(
        "Confirm your email first",
        expect.stringContaining("Open the link"),
        undefined,
        { tone: "error" },
      ),
    );
    expect(router.back).not.toHaveBeenCalled();
  });

  it("sends the picture through the phone's share sheet", async () => {
    fakeApi(routes());
    await renderWithProviders(<ShareMilestone />);

    expect(await screen.findByText("10")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Share outside Guru" }));

    await waitFor(() => expect(Sharing.shareAsync).toHaveBeenCalled());
    expect(captureRef).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ format: "png" }));
    expect(jest.mocked(Sharing.shareAsync).mock.calls[0]).toEqual([
      "file:///tmp/milestone.png",
      expect.objectContaining({ mimeType: "image/png" }),
    ]);
  });

  it("asks for a 1080 px picture on each platform", () => {
    expect(captureSize("android", 2.625)).toBe(1080);
    expect(captureSize("ios", 3)).toBe(360);
  });

  it("says so when the phone can't open its share menu", async () => {
    jest.mocked(Sharing.isAvailableAsync).mockResolvedValueOnce(false);
    fakeApi(routes());
    await renderWithProviders(<ShareMilestone />);

    await fireEvent.press(await screen.findByRole("button", { name: "Share outside Guru" }));

    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith("Couldn't share", "This phone couldn't open its share menu.", undefined, {
        tone: "error",
      }),
    );
    expect(captureRef).not.toHaveBeenCalled();
  });
});

describe("Edit a post", () => {
  beforeEach(() => ask({ id: "p1", message: "30 days sober!" }));

  it("saves the new words and closes", async () => {
    const changes: unknown[] = [];
    fakeApi(routes({ "PATCH /community/posts/p1": (body) => (changes.push(body), { body: post("p1") }) }));
    await renderWithProviders(<EditPost />);

    const box = screen.getByLabelText("Update your milestone…");
    expect(box.props.value).toBe("30 days sober!");
    expect(screen.getByRole("button", { name: "Update" })).toBeDisabled();
    await fireEvent.changeText(box, "30 days sober, and calmer");
    expect(screen.getByText("25/280")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Update" }));

    await waitFor(() => expect(changes).toEqual([{ message: "30 days sober, and calmer" }]));
    expect(router.back).toHaveBeenCalled();
  });

  it("says why an edit was refused and stays open", async () => {
    fakeApi(routes({ "PATCH /community/posts/p1": refused(422, "Please keep posts supportive.") }));
    await renderWithProviders(<EditPost />);

    await fireEvent.changeText(screen.getByLabelText("Update your milestone…"), "30 days, no regrets");
    await fireEvent.press(screen.getByRole("button", { name: "Update" }));

    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith("Content not allowed", "Please keep posts supportive.", undefined, {
        tone: "error",
      }),
    );
    expect(router.back).not.toHaveBeenCalled();
  });
});

describe("Blocked members", () => {
  it("lists blocked members, anonymous ones without a name, and unblocks (#289)", async () => {
    const api = fakeApi(
      routes({
        "GET /community/blocks": {
          body: [
            { id: "b1", pseudonym: "Lou", created_at: "2026-12-20T10:00:00Z" },
            { id: "b2", pseudonym: null, created_at: "2026-12-21T10:00:00Z" },
          ],
        },
        "DELETE /community/blocks/b1": { status: 204 },
      }),
    );
    await renderWithProviders(<BlockedMembers />);

    expect(await screen.findByText("Lou")).toBeTruthy();
    expect(screen.getByText("Anonymous member")).toBeTruthy();
    await fireEvent.press(screen.getAllByRole("button", { name: "Unblock" })[0]);
    await waitFor(() => expect(sent(api, "DELETE", "/community/blocks/b1")).toHaveLength(1));
  });

  it("says how to block when nobody is blocked", async () => {
    fakeApi(routes({ "GET /community/blocks": { body: [] } }));
    await renderWithProviders(<BlockedMembers />);
    expect(await screen.findByTestId("blocked-empty")).toBeTruthy();
  });
});
