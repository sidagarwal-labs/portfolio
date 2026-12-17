import { useCallback, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { SiteView } from "../siteViews";

/* Phone Back returns from a full-screen app to the home screen. While an app covers home, one marker entry (same URL,
   router state `labosApp` = a unique id) sits on top of the history. It is pushed and consumed through the router so
   location.state stays in sync, and read from window.history.state, which is current inside popstate handlers.

   History is shared with frames: a frame can push entries above the marker, so a step back may land on a frame entry and
   never reach this window as a popstate.

   Where the Navigation API exists, the marker is consumed by traversing to the top-level entry below it. That skips
   frame entries and reports completion, so no step is ever issued blind. Elsewhere one navigate(-1) is issued and the
   outcome is observed, never guessed: a top-level popstate that leaves the marker ends it; a popstate in a frame (the step
   only rewound the frame) means the marker may still be current, so the step is repeated, once per observed signal. The
   marker is never adopted mid-consume: once it is gone, settle pushes a fresh one if an app is showing. */

/* Safety only: clears stuck state if no signal ever arrives (e.g. a cross-origin frame). It never navigates. */
const STUCK_MS = 5000;
let markerCount = 0;

interface NavEntry { key: string; index: number }
interface Nav {
  currentEntry: NavEntry | null;
  entries(): NavEntry[];
  traverseTo(key: string): { committed: Promise<unknown>; finished: Promise<unknown> };
}
const getNavigation = (): Nav | undefined => ("navigation" in window ? (window.navigation as Nav | undefined) : undefined);

/* Calls `onSignal` once, on a popstate in a frame that exists now: the step rewound that frame's entry, so the top-level
   document saw nothing. Loads are not trusted as evidence of a traversal. Returns the detach function. */
function listenForFrameStep(onSignal: () => void): () => void {
  const wins: Window[] = [];
  let done = false;
  const detach = () => {
    done = true;
    wins.forEach((win) => {
      try {
        win.removeEventListener("popstate", signal);
      } catch {
        /* frame already gone */
      }
    });
  };
  const signal = () => {
    if (done) return;
    detach();
    onSignal();
  };
  document.querySelectorAll("iframe").forEach((frame) => {
    try {
      const win = frame.contentWindow;
      if (!win) return;
      win.addEventListener("popstate", signal);
      wins.push(win);
    } catch {
      /* cross-origin: unobservable; the stuck timer settles */
    }
  });
  return detach;
}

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
    /* Fallback only. The router's pushState has committed synchronously. Chromium does not deliver a later step back to a
       frame whose current history item predates the marker (the step commits silently, so it is unobservable). Re-writing
       each existing frame's current item, same state and URL, makes it newer than the marker. No entry is added. */
    if (getNavigation()) return;
    document.querySelectorAll("iframe").forEach((frame) => {
      try {
        const win = frame.contentWindow;
        if (!win || win.location.href === "about:blank") return; // not loaded yet: it will load after the marker
        win.history.replaceState(win.history.state, "", win.location.href);
      } catch {
        /* cross-origin or detached: stays unobservable; the stuck timer settles */
      }
    });
  }, []);

  const detach = useRef<() => void>();
  const stepOpen = useRef(false); // a fallback step was issued and its outcome has not been seen yet

  const stop = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    detach.current?.();
    detach.current = undefined;
    consuming.current = undefined;
    stepOpen.current = false;
  }, []);

  /* The consuming step is over: finish a deferred view switch, or re-mark if an app opened meanwhile and no marker is left. */
  const settle = useCallback(() => {
    stop();
    const next = pendingView.current;
    pendingView.current = undefined;
    if (next) viewRef.current(next);
    else if (coveredRef.current && !markerId()) push();
  }, [stop, push]);

  /* Fallback only: one step back, and its outcome observed: a popstate in a frame that exists now (the step rewound a frame
     entry) or in this window (see onPop). A step with no signal is never repeated; the timer only clears the state. */
  const stepRef = useRef<(id: string) => void>(() => undefined);
  const observed = useCallback(() => {
    const id = consuming.current;
    if (!alive.current || id === undefined || !stepOpen.current) return;
    stepOpen.current = false;
    /* Never adopt the marker here: a frame entry, or the marker entry itself, may still be above or below the step.
       Keep stepping, one observed step at a time, until the current top-level entry is no longer the marker. */
    if (markerId() !== id) settle();
    else stepRef.current(id);
  }, [settle]);
  const step = useCallback((id: string): void => {
    detach.current?.();
    stepOpen.current = true;
    detach.current = listenForFrameStep(observed);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      if (consuming.current === id) settle();
    }, STUCK_MS);
    navigateRef.current(-1);
  }, [observed, settle]);
  stepRef.current = step;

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
    step(id);
  }, [step, settle]);
  const consumeRef = useRef(consume);
  consumeRef.current = consume;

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
      detach.current?.();
      detach.current = undefined;
    };
  }, []);

  useEffect(() => {
    const onPop = () => {
      if (consuming.current !== undefined) {
        if (markerId() !== consuming.current) settle();
        else observed();
      } else if (coveredRef.current && !markerId()) {
        homeRef.current(); // Back past the marker while an app is showing
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [settle, observed]);

  return setView;
}
