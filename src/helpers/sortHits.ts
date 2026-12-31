import type { Hit } from "@/types";

/** Best score first. Ties go to the lower document number, so results are repeatable. */
export function sortHits(hits: Hit[]): Hit[] {
    return hits.sort((a, b) => b.score - a.score || a.doc - b.doc);
}
