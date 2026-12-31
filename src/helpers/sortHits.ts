import type { Hit } from "@/types";

/** Best score first. Ties go to the lower document number, so results are repeatable. */
export function sortHits<T extends Hit>(hits: T[]): T[] {
    return hits.sort((a, b) => b.score - a.score || a.doc - b.doc);
}
