import { expect, test, type Locator, type Page } from "@playwright/test";

/*
 * Issue #270: the SpaceX launch tracker should say who each launch flies for, so a customer payload (Amazon Leo,
 * U.S. Space Force, ...) is not mistaken for another rocket company's launch.
 *
 * The label text is only loosely specified ("For <agency>", at most two names plus "+N", "SpaceX mission" for SpaceX's
 * own flights), so these tests match the words that matter and not an exact joined string or any markup.
 */

const upcomingApi = "https://ll.thespacedevs.com/2.3.0/launches/upcoming/**";
const previousApi = "https://ll.thespacedevs.com/2.3.0/launches/previous/**";
const day = 24 * 60 * 60 * 1000;
/* Red assertions on the unfixed page fail on a missing label, not on a long wait. */
const quick = { timeout: 3_000 };
/* Anything a half-read record could leak into the page. */
const broken = /undefined|\[object|\bnull\b|NaN/;

const agency = (name: unknown, id = 1) => ({ id, name, type: { name: "Commercial" } });

type Options = { status?: [string, string]; agencies?: unknown };

/* A Launch Library 2 `mode=detailed` record. `agencies: undefined` leaves the key out entirely. */
function launch(id: string, mission: string, net: number, options: Options = {}) {
  const [abbrev, name] = options.status ?? ["Go", "Go for Launch"];
  return {
    id,
    name: `Falcon 9 Block 5 | ${mission}`,
    net: new Date(net).toISOString(),
    net_precision: { name: "Minute" },
    status: { abbrev, name, description: "" },
    launch_service_provider: { id: 121, name: "SpaceX" },
    mission: {
      name: mission,
      type: "Communications",
      description: `${mission} test payload.`,
      orbit: { name: "Low Earth Orbit" },
      ...(options.agencies === undefined ? {} : { agencies: options.agencies })
    },
    rocket: { configuration: { full_name: "Falcon 9 Block 5" } },
    pad: { name: "Space Launch Complex 40", location: { name: "Cape Canaveral SFS, FL, USA" } },
    webcast_live: false,
    vid_urls: []
  };
}

const success: [string, string] = ["Success", "Launch Successful"];

/* Five scheduled launches. The earliest is the hero; the other four are "Coming up". */
function upcomingFeed(now: number) {
  return [
    launch("leo-next", "Amazon Leo LF-07", now + 1 * day, { agencies: [agency("Amazon Leo", 11)] }),
    launch("starlink-next", "Starlink Group 12-3", now + 2 * day, { agencies: [agency("SpaceX", 121)] }),
    launch("rideshare-next", "Bandwagon-5", now + 3 * day, {
      agencies: [agency("U.S. Space Force", 12), agency("NASA", 13), agency("European Space Agency", 14), agency("Space Development Agency", 15)]
    }),
    launch("noagency-next", "Rideshare Alpha", now + 4 * day),
    launch("malformed-next", "Rideshare Beta", now + 5 * day, { agencies: [null, 7, agency("  "), agency(42), {}] })
  ];
}

/* Six finished launches, newest first. */
function previousFeed(now: number) {
  return [
    launch("ussf-prev", "USSF-36", now - 2 * day, { status: success, agencies: [agency("U.S. Space Force", 12)] }),
    launch("starlink-prev", "Starlink Group 10-9", now - 3 * day, { status: success, agencies: [] }),
    launch("dragon-prev", "Crew Dragon Demo", now - 4 * day, { status: success, agencies: [agency("SpaceX", 121)] }),
    launch("leo-prev", "Amazon Leo LF-06", now - 5 * day, { status: success, agencies: [agency("Amazon Leo", 11)] }),
    launch("noagency-prev", "Transporter-X", now - 6 * day, { status: success }),
    launch("malformed-prev", "Rideshare Gamma", now - 7 * day, { status: success, agencies: { name: "Amazon Leo" } })
  ];
}

type Seen = { upcoming: string[]; previous: string[] };

async function mockTracker(page: Page, upcoming: unknown[], previous: unknown[]): Promise<Seen> {
  const seen: Seen = { upcoming: [], previous: [] };
  await page.route(/^https:\/\/(www\.youtube-nocookie\.com|i\.ytimg\.com|avatars\.githubusercontent\.com)\//, (route) => route.abort());
  await page.route(upcomingApi, (route) => {
    seen.upcoming.push(route.request().url());
    return route.fulfill({ json: { results: upcoming } });
  });
  await page.route(previousApi, (route) => {
    seen.previous.push(route.request().url());
    return route.fulfill({ json: { results: previous } });
  });
  return seen;
}

const hero = (page: Page) => page.locator(".lt-hero");
const upcomingItem = (page: Page, mission: string) =>
  page.locator(".lt-upcoming > li").filter({ has: page.getByRole("heading", { name: mission, exact: true }) });
const recentCard = (page: Page, mission: string) =>
  page.locator(".lt-grid > li").filter({ has: page.getByRole("heading", { name: mission, exact: true }) });

/* Waits for the data to be on screen, using only what the page already shows today. */
async function openTracker(page: Page, counts = { upcoming: 4, previous: 6 }, heroName = "Amazon Leo LF-07") {
  await page.goto("./launches");
  await expect(page.getByRole("heading", { name: "SpaceX launch tracker", level: 1 })).toBeVisible();
  await expect(hero(page).getByRole("heading", { name: heroName, level: 2 })).toBeVisible();
  await expect(page.locator(".lt-upcoming > li")).toHaveCount(counts.upcoming);
  await expect(page.locator(".lt-grid > li")).toHaveCount(counts.previous);
}

async function expectNoBrokenLabel(page: Page, scope: Locator) {
  await expect(scope).not.toContainText(broken);
  await expect(scope).not.toContainText(/\bFor\s*(?:undefined|null)/);
  /* A "For" with nobody after it, standing alone as its own label. */
  await expect(scope.getByText(/^\s*For\s*:?\s*$/)).toHaveCount(0);
}

async function horizontalScroll(page: Page) {
  return page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
}

const viewports = [
  { name: "desktop 1440x900", viewport: { width: 1440, height: 900 }, hasTouch: false },
  { name: "phone 390x844", viewport: { width: 390, height: 844 }, hasTouch: true }
];

for (const { name, viewport, hasTouch } of viewports) {
  test.describe(`launch customers at ${name}`, () => {
    /* A fixed zone keeps "GMT+1"-style suffixes out of the date text, so "+N" can only come from the label. */
    test.use({ viewport, hasTouch, timezoneId: "UTC" });

    test.beforeEach(async ({ page }) => {
      /* A fresh context has empty storage already; clearing it makes that explicit. */
      await page.addInitScript(() => localStorage.removeItem("spacex-tracker-v1"));
    });

    test("control: the page keeps its heading, both feeds and every mission", async ({ page }) => {
      const now = Date.now();
      const seen = await mockTracker(page, upcomingFeed(now), previousFeed(now));
      await openTracker(page);

      await expect(page.getByRole("heading", { name: "SpaceX launch tracker", level: 1 })).toBeVisible();
      await expect(hero(page)).toContainText("Next SpaceX launch");
      for (const mission of ["Starlink Group 12-3", "Bandwagon-5", "Rideshare Alpha", "Rideshare Beta"]) {
        await expect(upcomingItem(page, mission)).toHaveCount(1);
      }
      for (const mission of ["USSF-36", "Starlink Group 10-9", "Crew Dragon Demo", "Amazon Leo LF-06", "Transporter-X", "Rideshare Gamma"]) {
        await expect(recentCard(page, mission)).toHaveCount(1);
      }
      /* Both detailed SpaceX feeds were requested, which is where the agency data comes from. */
      expect(seen.upcoming.length).toBeGreaterThan(0);
      expect(seen.previous.length).toBeGreaterThan(0);
      for (const url of [...seen.upcoming, ...seen.previous]) {
        const query = new URL(url).searchParams;
        expect(query.get("lsp__id")).toBe("121");
        expect(query.get("mode")).toBe("detailed");
      }
    });

    test("the next launch says it flies for its customer, and not that it is SpaceX's own", async ({ page }) => {
      const now = Date.now();
      await mockTracker(page, upcomingFeed(now), previousFeed(now));
      await openTracker(page);

      await expect(hero(page)).toContainText(/For\s*Amazon Leo/, quick);
      await expect(hero(page)).not.toContainText("SpaceX mission");
      await expect(hero(page)).not.toContainText(/For\s*SpaceX/);
    });

    test("a Starlink launch in the hero is a SpaceX mission, not a launch for SpaceX", async ({ page }) => {
      const now = Date.now();
      /* Starlink named in the mission, with SpaceX as its only agency. */
      await mockTracker(page, [launch("starlink-only", "Starlink Group 17-2", now + day, { agencies: [agency("SpaceX", 121)] })], []);
      await page.goto("./launches");
      await expect(hero(page).getByRole("heading", { name: "Starlink Group 17-2", level: 2 })).toBeVisible();

      await expect(hero(page)).toContainText("SpaceX mission", quick);
      await expect(hero(page)).not.toContainText(/For\s*SpaceX/);
    });

    test("Coming up labels each launch with its customers, at most two, with +N for the rest", async ({ page }) => {
      const now = Date.now();
      await mockTracker(page, upcomingFeed(now), previousFeed(now));
      await openTracker(page);

      /* Four agencies: the first two by name and "+2" for the others. */
      const rideshare = upcomingItem(page, "Bandwagon-5");
      await expect(rideshare).toContainText(/For\s*U\.S\. Space Force[\s\S]{0,24}NASA/, quick);
      await expect(rideshare).toContainText(/\+2(?!\d)/);
      await expect(rideshare).not.toContainText("European Space Agency");
      await expect(rideshare).not.toContainText("Space Development Agency");
      await expect(rideshare).not.toContainText("SpaceX mission");

      /* SpaceX's own Starlink flight reads differently from the customer launch above. */
      const starlink = upcomingItem(page, "Starlink Group 12-3");
      await expect(starlink).toContainText("SpaceX mission", quick);
      await expect(starlink).not.toContainText(/For\s*SpaceX/);
      await expect(starlink).not.toContainText(/\+\d/);
    });

    test("Recent launches label each card with who it flew for", async ({ page }) => {
      const now = Date.now();
      await mockTracker(page, upcomingFeed(now), previousFeed(now));
      await openTracker(page);

      await expect(recentCard(page, "USSF-36")).toContainText(/For\s*U\.S\. Space Force/, quick);
      await expect(recentCard(page, "Amazon Leo LF-06")).toContainText(/For\s*Amazon Leo/, quick);
      await expect(recentCard(page, "USSF-36")).not.toContainText("SpaceX mission");

      /* Starlink with no agency listed, and a mission whose only agency is SpaceX, are both SpaceX's own flights. */
      for (const mission of ["Starlink Group 10-9", "Crew Dragon Demo"]) {
        await expect(recentCard(page, mission), mission).toContainText("SpaceX mission", quick);
        await expect(recentCard(page, mission), mission).not.toContainText(/For\s*SpaceX/);
      }
    });

    test("launches with missing, empty or malformed agency data still render with no broken label", async ({ page }) => {
      const now = Date.now();
      await mockTracker(page, upcomingFeed(now), previousFeed(now));
      await openTracker(page);

      /* Proves the feature is on while the launches below, which have nothing usable to show, stay clean. */
      await expect(hero(page)).toContainText(/For\s*Amazon Leo/, quick);

      const cases = [
        upcomingItem(page, "Rideshare Alpha"),
        upcomingItem(page, "Rideshare Beta"),
        recentCard(page, "Transporter-X"),
        recentCard(page, "Rideshare Gamma")
      ];
      for (const item of cases) {
        await expect(item).toHaveCount(1);
        await expect(item).toBeVisible();
        await expectNoBrokenLabel(page, item);
      }
      await expectNoBrokenLabel(page, page.locator("main"));
      await expect(page.getByText("could not load", { exact: false })).toHaveCount(0);
    });

    test("the lede says SpaceX flies Starlink plus commercial, government and international customers", async ({ page }) => {
      const now = Date.now();
      await mockTracker(page, upcomingFeed(now), previousFeed(now));
      await openTracker(page);

      await expect(page.getByRole("heading", { name: "SpaceX launch tracker", level: 1 })).toBeVisible();
      const lede = page.locator(".live-hero__lede");
      await expect(lede).toContainText(/Starlink/i, quick);
      await expect(lede).toContainText(/commercial/i, quick);
      await expect(lede).toContainText(/government/i, quick);
      await expect(lede).toContainText(/international/i, quick);
      await expect(lede).toContainText(/customers?/i, quick);
    });

    test("labels fit without horizontal overflow", async ({ page }) => {
      const now = Date.now();
      await mockTracker(page, upcomingFeed(now), previousFeed(now));
      await openTracker(page);

      /* Overflow is only meaningful once the labels are actually on the page. */
      await expect(hero(page)).toContainText(/For\s*Amazon Leo/, quick);
      await expect(upcomingItem(page, "Bandwagon-5")).toContainText(/\+2(?!\d)/, quick);
      await expect(recentCard(page, "USSF-36")).toContainText(/For\s*U\.S\. Space Force/, quick);

      const { scrollWidth, clientWidth } = await horizontalScroll(page);
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    });
  });
}

for (const width of [320, 390]) {
  test(`long customer names stay inside the ${width}px screen`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const now = Date.now();
    const longNames = ["Commercial Resupply Services Consortium of International Partners", "Space Systems Command Mission Assurance Directorate", "Third Agency"];
    await mockTracker(page, [launch("long-names", "Customer Rideshare Mission", now + day, { agencies: longNames.map((long, index) => agency(long, 30 + index)) })], []);
    await page.goto("./launches");
    await expect(hero(page).getByRole("heading", { name: "Customer Rideshare Mission", level: 2 })).toBeVisible();

    await expect(hero(page)).toContainText(/For\s*Commercial Resupply Services Consortium/, quick);
    await expect(hero(page)).toContainText(/\+1(?!\d)/);
    await expect(hero(page)).not.toContainText("Third Agency");

    const label = hero(page).getByText(/For\s*Commercial Resupply Services Consortium/).first();
    const box = await label.boundingBox();
    expect(box, "the label has a layout box").not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
    const { scrollWidth, clientWidth } = await horizontalScroll(page);
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  });
}

/* A saved copy from before this change has no agency field on its launches. */
type SavedCopy = { fetchedAgo: number; upcoming: [string, string][]; previous: [string, string][] };

async function seedOlderCache(page: Page, saved: SavedCopy) {
  await page.addInitScript((copy: SavedCopy) => {
    const now = Date.now();
    const oneDay = 24 * 60 * 60 * 1000;
    const old = (id: string, mission: string, offset: number, finished: boolean) => ({
      id, name: `Falcon 9 Block 5 | ${mission}`, mission, missionType: "Communications", description: "", orbit: "Low Earth Orbit",
      rocket: "Falcon 9 Block 5", net: new Date(now + offset).toISOString(), precision: "Minute", windowStart: "", windowEnd: "",
      status: finished ? { abbrev: "Success", name: "Launch Successful", description: "" } : { abbrev: "Go", name: "Go for Launch", description: "" },
      pad: "Space Launch Complex 40", location: "Cape Canaveral SFS, FL, USA", webcastLive: false, videos: []
    });
    const feed = (items: [string, string][], finished: boolean) => ({
      fetchedAt: now - copy.fetchedAgo,
      launches: items.map(([id, mission], index) => old(id, mission, (finished ? -(index + 2) : index + 1) * oneDay, finished))
    });
    localStorage.setItem("spacex-tracker-v1", JSON.stringify({ upcoming: feed(copy.upcoming, false), previous: feed(copy.previous, true) }));
  }, saved);
}

test.describe("saved launches from before customer labels", () => {
  test.use({ timezoneId: "UTC" });

  test("control: a fresh saved copy without agency data still renders and shows no broken label", async ({ page }) => {
    await seedOlderCache(page, {
      fetchedAgo: 0,
      upcoming: [["cached-next", "Cached Next Mission"], ["cached-later", "Cached Later Mission"]],
      previous: [["cached-prev", "Cached Recent Mission"]]
    });
    /* The saved copy is fresh, so the page should not need the network; if it does ask, it gets nothing new. */
    await mockTracker(page, [], []);
    await page.goto("./launches");

    await expect(page.getByRole("heading", { name: "SpaceX launch tracker", level: 1 })).toBeVisible();
    await expect(hero(page).getByRole("heading", { name: "Cached Next Mission", level: 2 })).toBeVisible();
    await expect(upcomingItem(page, "Cached Later Mission")).toHaveCount(1);
    await expect(recentCard(page, "Cached Recent Mission")).toHaveCount(1);
    await expectNoBrokenLabel(page, page.locator("main"));
    await expect(page.getByText("could not load", { exact: false })).toHaveCount(0);
  });

  test("an out-of-date saved copy without agency data is replaced by the labelled schedule", async ({ page }) => {
    const now = Date.now();
    /* Same ids as the live feed, saved a day ago before agencies were kept. */
    await seedOlderCache(page, {
      fetchedAgo: day,
      upcoming: [["leo-next", "Amazon Leo LF-07"]],
      previous: [["ussf-prev", "USSF-36"]]
    });
    await mockTracker(page, upcomingFeed(now), previousFeed(now));
    await page.goto("./launches");

    await expect(page.getByRole("heading", { name: "SpaceX launch tracker", level: 1 })).toBeVisible();
    await expect(hero(page).getByRole("heading", { name: "Amazon Leo LF-07", level: 2 })).toBeVisible();
    await expect(page.locator(".lt-grid > li")).toHaveCount(6);

    await expect(hero(page)).toContainText(/For\s*Amazon Leo/, quick);
    await expect(recentCard(page, "USSF-36")).toContainText(/For\s*U\.S\. Space Force/, quick);
    await expectNoBrokenLabel(page, page.locator("main"));
  });
});
