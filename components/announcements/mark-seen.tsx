"use client";
import { useEffect, useRef } from "react";
import { markSeen } from "@/app/(app)/announcements/actions";

/** Opening the board marks what's on it as seen (once, after the page shows). */
export function MarkSeen({ ids }: { ids: string[] }) {
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !ids.length) return;
    done.current = true;
    void markSeen(ids);
  }, [ids]);
  return null;
}
