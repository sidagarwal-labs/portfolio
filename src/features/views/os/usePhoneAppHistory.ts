import { useCallback, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { SiteView } from "../siteViews";

/* Phone Back returns from a full-screen app to the home screen. While an app covers home, one marker entry (same URL,
   router state `labosApp` = a unique id) sits on top of the history. It is pushed and consumed through the router so
   location.state stays in sync, and read from window.history.state, which is current inside popstate handlers.

   History is shared with frames: a frame can push entries above the marker, so a step back may land on a frame entry and
   never reach this window as a popstate.

   Where the Navigation API exists, the marker is consumed by traversing to the top-level entry below it. That skips
   frame entries and reports completion, so no step is ever issued blind. Elsewhere a single navigate(-1) is issued and
   never repeated; a timer only gives up waiting (the marker stays adopted), so a deferred view switch cannot stall. */

const GIVE_UP_MS = 600;
let markerCount = 0;

interface NavEntry { key: string; index: number }
interface Nav {
  currentEntry: NavEntry | null;
  entries(): NavEntry[];
  traverseTo(key: string): { committed: Promise<unknown>; finished: Promise<unknown> };
}
const getNavigation = (): Nav | undefined => (window as unknown as { navigation?: Nav }).navigation;

const markerId = (): string | undefined => {
  const id: unknown = window.history.state?.usr?.labosApp;
  return typeof id === "string" ? id : undefined;
};

interface Options {
  covered: boolean;
  home: () => void;
  setSiteView: (view: SiteView) => void;
}

/* Returns the view switch to use inside the OS: it first leaves the marker, because a view switch replaces the current entry. */
export function usePhoneAppHistory({ covered, home, setSiteView }: Options) {
  const location = useLocation();
  const navigate = useNavigate();
  const locationRef = useRef(location);
  locationRef.current = location;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const coveredRef = useRef(covered);
  coveredRef.current = covered;
  const homeRef = useRef(home);
  homeRef.current = home;
  const viewRef = useRef(setSiteView);
  viewRef.current = setSiteView;

  const consuming = useRef<string>(); // id of the marker being stepped back from
  const alive = useRef(true);
  const timer = useRef<number>();
  const pendingView = useRef<SiteView>();
  const wasCovered = useRef(false);

  const push = useCallback(() => {
    const { pathname, search, hash } = locationRef.current;
    navigateRef.current({ pathname, search, hash }, { state: { labosApp: `${Date.now()}-${++markerCount}` } });
  }, []);

  const stop = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    consuming.current = undefined;
  }, []);

  /* The consuming step is over: finish a deferred view switch, or re-mark if an app opened meanwhile and no marker is left. */
  const settle = useCallback(() => {
    stop();
    const next = pendingView.current;
    pendingView.current = undefined;
    if (next) viewRef.current(next);
    else if (coveredRef.current && !markerId()) push();
  }, [stop, push]);

  /* Watchdog for the fallback only: it never navigates. If the step is absorbed by a frame the marker stays adopted. */
  const watch = useCallback((): void => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      if (consuming.current !== undefined) settle();
    }, GIVE_UP_MS);
  }, [settle]);

  const consume = useCallback(() => {
    const id = markerId();
    if (!id) return;
    consuming.current = id;
    const nav = getNavigation();
    const below = nav?.currentEntry ? nav.entries()[nav.currentEntry.index - 1] : undefined;
    if (nav && below) {
      /* Top-level traversal: skips frame entries, and its commit is observable. */
      const done = () => {
        if (alive.current && consuming.current === id) settle();
      };
      try {
        const { committed, finished } = nav.traverseTo(below.key);
        committed.then(done, (error) => {
          console.warn("Lab OS could not leave its history marker", error);
          done(); // the marker stays adopted
        });
        finished.catch(() => undefined); // reported through committed
      } catch (error) {
        console.warn("Lab OS could not leave its history marker", error);
        done();
      }
      return;
    }
    navigateRef.current(-1); // single step, never repeated
    watch();
  }, [watch, settle]);

  const setView = useCallback((next: SiteView) => {
    if (!markerId()) return viewRef.current(next);
    pendingView.current = next;
    if (consuming.current === undefined) consume();
  }, [consume]);

  useEffect(() => {
    if (covered && !wasCovered.current) {
      /* Mid-consume nothing is adopted: settle pushes a fresh marker once the step has committed. */
      if (consuming.current === undefined && !markerId()) push();
    } else if (!covered && wasCovered.current && consuming.current === undefined && markerId()) {
      consume();
    }
    wasCovered.current = covered;
  }, [covered, push, consume]);

  /* A marker that survived a reload has no app behind it: consume it so one Back leaves the site. */
  useEffect(() => {
    if (consuming.current === undefined && markerId() && !coveredRef.current) consume();
  }, [consume]);

  /* StrictMode re-runs effects: re-arm a consume that was in flight, and never leave a timer behind. */
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      window.clearTimeout(timer.current);
      timer.current = undefined;
    };
  }, []);

  useEffect(() => {
    const onPop = () => {
      if (consuming.current !== undefined) {
        if (markerId() !== consuming.current) settle();
      } else if (coveredRef.current && !markerId()) {
        homeRef.current(); // Back past the marker while an app is showing
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [settle]);

  return setView;
}
