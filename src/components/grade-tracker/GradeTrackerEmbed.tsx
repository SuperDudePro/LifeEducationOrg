import { useEffect, useRef } from "react";
import { mountGradeTracker } from "./tracker.mjs";
import "./tracker.css";

/** Embed the same calculator as the standalone Q2 reader companion. */
export function GradeTrackerEmbed() {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!container.current) return;
    return mountGradeTracker(container.current, {
      downloadHref: "/grade-tracker/AQR_Q2_Grade_Tracker.xlsx",
    });
  }, []);
  return <div ref={container} />;
}
