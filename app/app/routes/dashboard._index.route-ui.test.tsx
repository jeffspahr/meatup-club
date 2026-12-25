import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DashboardPage, { HydrateFallback } from "./dashboard._index";
import type { Route } from "./+types/dashboard._index";

const fetcherSubmit = vi.fn();
const submitMock = vi.fn();
const fetcherState: { data: { error?: string; ok?: true } | null } = { data: null };

vi.mock("react-router", async () => {
  const actual = await vi.importActual<typeof import("react-router")>("react-router");

  return {
    ...actual,
    useFetcher: () => ({
      submit: fetcherSubmit,
      data: fetcherState.data,
      state: "idle",
      Form: ({ children, ...props }: { children: React.ReactNode }) => (
        <form {...props}>{children}</form>
      ),
    }),
    useSubmit: () => submitMock,
    useNavigation: () => ({ state: "idle", formData: null }),
    Form: ({ children, ...props }: { children: React.ReactNode }) => (
      <form {...props}>{children}</form>
    ),
  };
});

vi.mock("../lib/dateUtils", async () => {
  const actual = await vi.importActual<typeof import("../lib/dateUtils")>("../lib/dateUtils");

  return {
    ...actual,
    formatDateForDisplay: vi.fn((value: string) => `formatted:${value}`),
    formatTimeForDisplay: vi.fn((value: string) => `time:${value}`),
  };
});

function createStorageMock() {
  const store = new Map<string, string>();

  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

function renderDashboard(loaderData: Route.ComponentProps["loaderData"]) {
  return render(
    <MemoryRouter>
      <DashboardPage
        {...(({ loaderData } as unknown) as Route.ComponentProps)}
      />
    </MemoryRouter>
  );
}

describe("dashboard._index UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const storage = createStorageMock();
    vi.stubGlobal("localStorage", storage);
    Object.defineProperty(window, "localStorage", {
      value: storage,
      configurable: true,
    });
  });

  it("expands first-visit content, prompts for SMS signup, and lets the user dismiss both", async () => {
    renderDashboard({
      user: {
        id: 123,
        name: "Jeff Example",
        email: "jeff@example.com",
        phone_number: null,
      },
      isAdmin: false,
      activePoll: {
        id: 7,
        title: "May Poll",
        created_at: "2026-05-01T12:00:00.000Z",
      },
      topRestaurants: [
        { name: "Prime Steakhouse", vote_count: 2 },
        { name: "Oak Room", vote_count: 2 },
      ],
      dateSuggestions: [],
      dateVotes: [],
      restaurantSuggestions: [
        { id: 1, name: "Prime Steakhouse", vote_count: 2, user_has_voted: 1 },
        { id: 2, name: "Oak Room", vote_count: 2, user_has_voted: 0 },
      ],
      previousPolls: [],
      upcomingEvents: [
        {
          id: 11,
          restaurant_name: "Prime Steakhouse",
          restaurant_address: "1 Main St",
          event_date: "2026-05-20",
          event_time: "19:00",
          status: "upcoming",
          calendar_sequence: 0,
          created_by: 999,
          creator_name: "Other User",
          creator_email: "other@example.com",
          canEdit: false,
          creatorLabel: "Created by Other User",
          userRsvp: null,
          allRsvps: [],
          notResponded: [],
        },
      ],
      pastEvents: [],
      restaurants: [],
    } as unknown as Route.ComponentProps["loaderData"]);

    expect(
      await screen.findByText("Get SMS reminders + RSVP by text")
    ).toBeInTheDocument();

    expect(screen.getByRole("heading", { name: "Meatup Club" })).toBeInTheDocument();
    expect(screen.getByText("No vegans.")).toBeInTheDocument();
    expect(screen.getByText("Tied: Prime Steakhouse, Oak Room")).toBeInTheDocument();
    expect(screen.queryByText("Date Leader")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Vote on Dates" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Vote on Restaurants" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "May Poll" }).closest(".card-shell")).toHaveAttribute(
      "id",
      "poll-7"
    );
    const restaurantVote = screen.getByRole("combobox", { name: "Your vote" });
    expect(restaurantVote).toHaveAttribute("name", "suggestion_id");
    expect(
      restaurantVote.closest("form")?.querySelector('input[name="_action"]')
    ).toHaveValue("vote_restaurant");
    expect(screen.getByRole("button", { name: "Save Vote" })).toHaveAttribute("type", "submit");
    expect(screen.getByRole("heading", { name: "Upcoming Events" })).toBeInTheDocument();
    expect(screen.getAllByText("RSVP needed").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    await waitFor(() => {
      expect(screen.queryByText("Get SMS reminders + RSVP by text")).not.toBeInTheDocument();
    });
    expect(window.localStorage.getItem("dismissedSmsPrompt")).toBe("true");
  });

  it.each(["action", "redirect"] as const)("shows an SMS warning after successful event creation via %s", (source) => {
    const warning = "Event created, but some SMS notifications could not be sent. An admin can retry from Event Management.";
    const loaderData = {
      user: { id: 1, name: "Member", email: "member@example.com", phone_number: "test" },
      isAdmin: true, activePoll: null,
      topRestaurants: [], dateSuggestions: [], dateVotes: [], restaurantSuggestions: [],
      previousPolls: [], upcomingEvents: [], pastEvents: [], restaurants: [],
      ...(source === "redirect" ? { smsWarning: warning } : {}),
    };
    render(<MemoryRouter><DashboardPage {...({
      loaderData,
      actionData: source === "action" ? { ok: true, performedAction: "create", warning } : undefined,
    } as unknown as Route.ComponentProps)} /></MemoryRouter>);
    expect(screen.getByText(warning)).toBeInTheDocument();
  });

  it.each([false, true])("shows dashboard poll closure only to admins (admin: %s)", (isAdmin) => {
    renderDashboard({
      user: { id: 1, name: "Member", email: "member@example.com", phone_number: "test" },
      isAdmin,
      activePoll: { id: 7, title: "Active dinner poll", created_at: "2026-09-01" },
      topRestaurants: [], dateSuggestions: [], dateVotes: [], restaurantSuggestions: [],
      previousPolls: [], upcomingEvents: [], pastEvents: [], restaurants: [],
    } as unknown as Route.ComponentProps["loaderData"]);
    expect(screen.queryByText("Admin only") !== null).toBe(isAdmin);
    expect(document.querySelector('form[action="/dashboard/admin/polls"]') !== null).toBe(isAdmin);
  });

  it("renders the returning-admin view with no active poll and an existing RSVP", async () => {
    window.localStorage.setItem("hasVisitedDashboard", "true");

    renderDashboard({
      user: {
        id: 1,
        name: "Alex Admin",
        email: "alex@example.com",
        phone_number: "+15551234567",
      },
      isAdmin: true,
      activePoll: null,
      topRestaurants: [],
      dateSuggestions: [],
      dateVotes: [],
      restaurantSuggestions: [],
      previousPolls: [],
      upcomingEvents: [
        {
          id: 12,
          restaurant_name: "Future House",
          restaurant_address: "2 Oak Ave",
          event_date: "2026-06-01",
          event_time: "18:30",
          status: "upcoming",
          calendar_sequence: 0,
          created_by: 1,
          creator_name: "Alex Admin",
          creator_email: "alex@example.com",
          canEdit: true,
          creatorLabel: "Created by you",
          userRsvp: { status: "yes", comments: null },
          allRsvps: [],
          notResponded: [],
        },
      ],
      pastEvents: [],
      restaurants: [],
    } as unknown as Route.ComponentProps["loaderData"]);

    expect(screen.queryByText("Get SMS reminders + RSVP by text")).not.toBeInTheDocument();
    expect(screen.getByText("No Active Poll")).toBeInTheDocument();
    expect(
      screen.getByText("Start a new poll to begin voting on the next meetup location and date.")
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start New Poll" })).toHaveAttribute(
      "href",
      "/dashboard/admin/polls"
    );
    expect(screen.getAllByText("You're in").length).toBeGreaterThan(0);
  });

  it("expands the event selected by a direct reminder link", () => {
    window.localStorage.setItem("hasVisitedDashboard", "true");

    const event = (id: number, restaurantName: string) => ({
      id,
      restaurant_name: restaurantName,
      restaurant_address: "1 Main St",
      event_date: "2026-09-20",
      event_time: "19:00",
      status: "upcoming",
      calendar_sequence: 0,
      created_by: 1,
      creator_name: "Member",
      creator_email: "member@example.com",
      canEdit: false,
      creatorLabel: "Created by Member",
      userRsvp: null,
      allRsvps: [],
      notResponded: [],
    });

    renderDashboard({
      user: {
        id: 5,
        name: "Member",
        email: "member@example.com",
        phone_number: "+15551234567",
      },
      isAdmin: false,
      activePoll: null,
      topRestaurants: [],
      dateSuggestions: [],
      dateVotes: [],
      restaurantSuggestions: [],
      previousPolls: [],
      upcomingEvents: [event(21, "First House"), event(22, "Linked House")],
      pastEvents: [],
      restaurants: [],
      targetEventId: 22,
    } as unknown as Route.ComponentProps["loaderData"]);

    expect(screen.getByRole("button", { name: "Open details for First House" })).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    expect(screen.getByRole("button", { name: "Hide details for Linked House" })).toHaveAttribute(
      "aria-expanded",
      "true"
    );
  });

  it("renders the restaurants table and opens the detail modal on row click", async () => {
    window.localStorage.setItem("hasVisitedDashboard", "true");
    fetcherState.data = null;
    fetcherSubmit.mockClear();

    renderDashboard({
      user: {
        id: 5,
        name: "Member",
        email: "member@example.com",
        phone_number: "+15550000000",
      },
      isAdmin: false,
      activePoll: null,
      topRestaurants: [],
      dateSuggestions: [],
      dateVotes: [],
      restaurantSuggestions: [],
      previousPolls: [],
      upcomingEvents: [],
      pastEvents: [],
      restaurants: [
        {
          id: 1,
          created_by: 5,
          name: "Alpha Steakhouse",
          address: "1 Main St, Brooklyn, NY 11201, USA",
          google_rating: 4.5,
          price_level: 3,
          photo_url: null,
          google_maps_url: "https://maps.google.com/?q=alpha",
          opening_hours: null,
          suggested_by_name: "Alice",
        },
      ],
    } as unknown as Route.ComponentProps["loaderData"]);

    expect(screen.getByText("Alpha Steakhouse")).toBeInTheDocument();
    expect(screen.getByText("Brooklyn, NY")).toBeInTheDocument();
    expect(screen.getByText("$$$")).toBeInTheDocument();
    expect(screen.getByText("4.5")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Alpha Steakhouse"));
    expect(await screen.findByRole("link", { name: "View on Google Maps →" })).toHaveAttribute(
      "href",
      "https://maps.google.com/?q=alpha",
    );
    expect(screen.getByText("Suggested by Alice")).toBeInTheDocument();
    // Suggester (current user matches created_by) sees Delete
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
  });

  it("opens the restaurant detail modal via keyboard (Enter and Space)", async () => {
    window.localStorage.setItem("hasVisitedDashboard", "true");
    fetcherState.data = null;
    fetcherSubmit.mockClear();

    renderDashboard({
      user: {
        id: 5,
        name: "Member",
        email: "member@example.com",
        phone_number: "+15550000000",
      },
      isAdmin: false,
      activePoll: null,
      topRestaurants: [],
      dateSuggestions: [],
      dateVotes: [],
      restaurantSuggestions: [],
      previousPolls: [],
      upcomingEvents: [],
      pastEvents: [],
      restaurants: [
        {
          id: 1,
          created_by: 8,
          menu_highlights: "Charred oysters",
          name: "Alpha Steakhouse",
          address: "1 Main St, Brooklyn, NY 11201, USA",
          google_rating: 4.5,
          price_level: 3,
          photo_url: null,
          google_maps_url: "https://maps.google.com/?q=alpha",
          opening_hours: null,
          suggested_by_name: "Alice",
        },
      ],
    } as unknown as Route.ComponentProps["loaderData"]);

    const row = screen.getByRole("button", { name: "View details for Alpha Steakhouse" });
    expect(row).toHaveAttribute("tabIndex", "0");

    fireEvent.keyDown(row, { key: "Enter" });
    expect(await screen.findByRole("link", { name: "View on Google Maps →" })).toBeInTheDocument();

    expect(screen.getByText("Charred oysters")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit menu highlights" })).not.toBeInTheDocument();

    // Close and re-open with Space to confirm both activation keys work
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.keyDown(row, { key: " " });
    expect(await screen.findByRole("link", { name: "View on Google Maps →" })).toBeInTheDocument();
  });

  it("hides the restaurants table when empty but keeps the Add Restaurant CTA", () => {
    window.localStorage.setItem("hasVisitedDashboard", "true");
    fetcherState.data = null;

    renderDashboard({
      user: {
        id: 5,
        name: "Member",
        email: "member@example.com",
        phone_number: "+15550000000",
      },
      isAdmin: false,
      activePoll: null,
      topRestaurants: [],
      dateSuggestions: [],
      dateVotes: [],
      restaurantSuggestions: [],
      previousPolls: [],
      upcomingEvents: [],
      pastEvents: [],
      restaurants: [],
    } as unknown as Route.ComponentProps["loaderData"]);

    expect(screen.getByRole("button", { name: "+ Add Restaurant" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText("No restaurants yet")).toBeInTheDocument();
    expect(
      screen.getByText("Add the first steakhouse to start the collection."),
    ).toBeInTheDocument();
  });

  it("renders the route hydrate fallback shell", () => {
    const { container } = render(<HydrateFallback />);

    expect(container.querySelectorAll(".animate-pulse")).toHaveLength(5);
  });
});
