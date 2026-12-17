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
   outcome is observed, never guessed: a top-level popstate means the step left the marker; a popstate or load in a frame
   that existed before the step (first signal only) means it only rewound the frame, so the marker is still on top. Then the marker is adopted if an app is showing (the
   next Back reaches the home branch below), else the step is repeated once per such signal. */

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

/* Calls `onSignal` once, when the step lands on a frame entry: a popstate in, or a load of, a frame that existed when
   armed. Frames created later own no entries below the marker, so they are ignored. Returns the detach function. */
function listenForFrameStep(onSignal: () => void): () => void {
  const frames = Array.from(document.querySelectorAll("iframe"));
  const wins: Window[] = [];
  let done = false;
  const detach = () => {
    done = true;
    document.removeEventListener("load", onLoad, true);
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
  function onLoad(event: Event) {
    if (event.target instanceof HTMLIFrameElement && frames.includes(event.target)) signal();
  }
  frames.forEach((frame) => {
    try {
      const win = frame.contentWindow;
      if (!win) return;
      win.addEventListener("popstate", signal);
      wins.push(win);
    } catch {
      /* cross-origin: only its load can be observed */
    }
  });
  document.addEventListener("load", onLoad, true);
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
  }, []);

  const detach = useRef<() => void>();
  const consumeRef = useRef<() => void>(() => undefined);

  const stop = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    detach.current?.();
    detach.current = undefined;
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

  /* Fallback only: watch for the step landing on a frame entry, leaving the marker on top. */
  const watch = useCallback((id: string): void => {
    detach.current?.();
    detach.current = listenForFrameStep(() => {
      if (!alive.current || consuming.current !== id || markerId() !== id) return;
      if (coveredRef.current && pendingView.current === undefined) stop(); // adopt: next Back reaches home()
      else consumeRef.current(); // a confirmed frame step: leave the marker for Home or a view switch
    });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      if (consuming.current === id) settle();
    }, STUCK_MS);
  }, [stop, settle]);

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
    watch(id);
    navigateRef.current(-1);
  }, [watch, settle]);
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
      } else if (coveredRef.current && !markerId()) {
        homeRef.current(); // Back past the marker while an app is showing
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [settle]);

  return setView;
}
