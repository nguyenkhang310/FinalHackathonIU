import { useEffect, useRef, useState } from "react";
import {
  api,
  type Ratio,
  type Settings,
  type Source,
  type Suggested,
} from "./domain";

type Advice = { ratio: Ratio; length: number; limits: Suggested };

/** What to propose for the empty fields. The values hang together: more kits on a marker
 * need a longer table and leave fewer layers. So every change of a setting works all of
 * them out again, on the server. A plan that answers to exactly these settings knows
 * better, its own values come first. */
export function useAdvice(p: {
  source: Source | undefined;
  settings: Settings;
  /** The kits of a single marker, null while the software chooses them. */
  ratio: Ratio | null;
  marker: boolean;
  given: Suggested | null;
  rate: number | null;
  /** A field holds something that is not a number. */
  off: boolean;
}) {
  const { source, given, marker, off } = p;
  const [kits, setKits] = useState<{ ratio: Ratio; wish: string } | null>(null),
    // Counts the answers, so that the fields can show that they are new.
    [shown, setShown] = useState<{ limits: Suggested; beat: number } | null>(
      null,
    );
  const show = (limits: Suggested) =>
    setShown((old) => ({ limits, beat: (old?.beat ?? 0) + 1 }));
  const plan = useRef(given);
  plan.current = given;
  useEffect(() => {
    setShown(null);
    setKits(null);
  }, [source]);
  useEffect(() => {
    if (given) show(given);
  }, [given]);

  const { settings, ratio, rate } = p,
    wish = JSON.stringify({ settings, ratio, rate });
  useEffect(() => {
    if (!source || off) return;
    let gone = false;
    const ask = async () => {
      try {
        const body = { data: source.data, ...JSON.parse(wish) };
        const out = await api<Advice>("suggest", body);
        if (gone) return;
        setKits({ ratio: out.ratio, wish });
        if (!plan.current)
          show(marker ? { ...out.limits, max_length: out.length } : out.limits);
      } catch {
        // Nothing fits, or the server is away. The run says what is wrong.
        if (!gone && !plan.current) setShown(null);
      }
    };
    const id = setTimeout(() => void ask(), 200);
    return () => {
      gone = true;
      clearTimeout(id);
    };
  }, [source, wish, marker, off]);
  return {
    /** Kits for a single marker, once they answer to what is typed now. */
    ratio: kits?.wish === wish ? kits.ratio : null,
    limits: shown?.limits ?? null,
    beat: shown?.beat ?? 0,
  };
}
