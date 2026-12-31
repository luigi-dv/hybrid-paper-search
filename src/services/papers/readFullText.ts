import { type DefaultTreeAdapterTypes, defaultTreeAdapter, parse } from "parse5";

import { collapseWhitespace } from "@/helpers";
import type { FullText, PaperPart } from "@/types";

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;

// arXiv makes these pages with LaTeXML, so the class names say what each element is.
const UNIT = ["ltx_part", "ltx_chapter", "ltx_section", "ltx_subsection", "ltx_subsubsection", "ltx_appendix"];
// Not the text of the paper. The abstract is stored already, and references are other people's titles.
const SKIP = [
    "ltx_abstract", "ltx_acknowledgements", "ltx_authors", "ltx_bibliography", "ltx_classification", "ltx_dates", "ltx_ERROR",
    "ltx_index", "ltx_keywords", "ltx_listing_data", "ltx_note", "ltx_pagination", "ltx_rdf", "ltx_TOC", "ltx_title_document",
];
const SKIP_TAGS = ["script", "style", "nav", "svg", "button", "annotation", "annotation-xml"];
// Each of these is one paragraph.
const BLOCK = ["ltx_p", "ltx_equation", "ltx_equationgroup", "ltx_eqn_table", "ltx_listing", "ltx_theorem_title"];
const RUN_IN_TITLE = ["ltx_title_paragraph", "ltx_title_subparagraph", "ltx_title_theorem", "ltx_title_proof"];
// Words that touch without a space on the page, but are separate.
const SPACED = ["td", "th", "tr", "li", "p", "div", "br", "dt", "dd", "table"];

const isElement = (node: Node): node is Element => defaultTreeAdapter.isElementNode(node);
const childrenOf = (node: Node): Node[] => ("childNodes" in node ? node.childNodes : []);
const elementsIn = (el: Element) => el.childNodes.filter(isElement);
const attribute = (el: Element, name: string) => el.attrs.find((attr) => attr.name === name)?.value;
const has = (el: Element, names: string[]) => {
    const classes = (attribute(el, "class") ?? "").split(/\s+/);
    return names.some((name) => classes.includes(name));
};
const skipped = (el: Element) => SKIP_TAGS.includes(el.tagName) || has(el, SKIP);

function find(node: Node, matches: (el: Element) => boolean): Element | undefined {
    for (const child of childrenOf(node)) {
        if (isElement(child) && matches(child)) return child;
        const inside = find(child, matches);
        if (inside) return inside;
    }
    return undefined;
}

/** The text of an element, with formulas as LaTeX, like in the abstracts from arXiv. */
function rawText(node: Node): string {
    if (defaultTreeAdapter.isTextNode(node)) return node.value;
    if (!isElement(node) || skipped(node) || node.tagName === "figure") return "";
    if (node.tagName === "math") {
        const formula = collapseWhitespace(attribute(node, "alttext") ?? "");
        // A plain number or letter reads better without the dollar signs.
        return /^[\w\s.,+=<>()-]*$/.test(formula) && !formula.includes("_") ? formula : `$${formula}$`;
    }
    const inside = node.childNodes.map(rawText).join("");
    // arXiv loses the space after "Table 5" when the paper writes it with \autoref.
    if (has(node, ["ltx_refmacro_autoref"]) && /^\p{L}/u.test(textAfter(node))) return `${inside} `;
    return SPACED.includes(node.tagName) ? ` ${inside} ` : inside;
}
function textAfter(el: Element): string {
    const siblings = el.parentNode?.childNodes ?? [];
    const next = siblings[siblings.indexOf(el) + 1];
    return next && defaultTreeAdapter.isTextNode(next) ? next.value : "";
}
const textOf = (node: Node) => collapseWhitespace(rawText(node)).replace(/ ([.,;:)])/g, "$1");

/** "4.2 Setup" -> number "4.2", title "Setup". */
function titleOf(el: Element): { number: string; title: string } {
    const tag = elementsIn(el).find((child) => has(child, ["ltx_tag"]));
    const title = el.childNodes.filter((child) => child !== tag).map(rawText).join("");
    return { number: tag ? textOf(tag).replace(/[.:\s]+$/, "") : "", title: collapseWhitespace(title) };
}

/** The caption of this figure, and not of a figure inside it. */
function captionOf(figure: Element): Element | undefined {
    for (const child of elementsIn(figure)) {
        if (child.tagName === "figure") continue;
        const found = child.tagName === "figcaption" ? child : captionOf(child);
        if (found) return found;
    }
    return undefined;
}

/** "Figure 3", "Table II" or "Algorithm 1", but not the "(a)" of one image in a figure. */
const isOwnLabel = (label: string) => /^\p{L}{3,}.*[\dIVXLC]/u.test(label);

/**
 * Reads the web version of a paper: its sections, and the captions of figures and tables. Undefined when it is
 * not a page of an arXiv paper. The license and version are what the page shows, so they belong to this text.
 */
export function readFullText(html: string): FullText | undefined {
    const page = parse(html);
    const byId = (id: string) => {
        const el = find(page, (candidate) => attribute(candidate, "id") === id);
        return el ? textOf(el) : "";
    };
    const [, arxivId, version] = byId("watermark-tr").match(/arXiv:(\S+?)v(\d+)\b/) ?? [];
    const article = find(page, (el) => el.tagName === "article" && has(el, ["ltx_document"]));
    if (!arxivId || !article) return undefined;
    const license = byId("license-tr").replace(/^License:\s*/, "");

    interface Unit { part: PaperPart; appendix: boolean; path: string[]; blocks: string[] }
    const units: Unit[] = [];
    const parts: PaperPart[] = [];
    const open = (part: Omit<PaperPart, "content">, appendix: boolean, path: string[]): Unit => {
        const unit = { part: { ...part, content: "" }, appendix, path, blocks: [] };
        units.push(unit);
        parts.push(unit.part);
        return unit;
    };

    const readFigure = (figure: Element, unit: Unit, outer?: PaperPart) => {
        const caption = captionOf(figure);
        let own = outer;
        if (caption) {
            const { number: label, title } = titleOf(caption);
            if (outer && !isOwnLabel(label)) {
                outer.content = `${outer.content} ${label} ${title}`.trim();
            } else if (title) {
                own = {
                    kind: "caption", label: isOwnLabel(label) ? label : null, heading: unit.path.join(" > "),
                    anchor: attribute(figure, "id") ?? null, content: title,
                };
                parts.push(own);
            }
        }
        const inside = (el: Element) => {
            for (const child of elementsIn(el)) {
                if (child.tagName === "figure") readFigure(child, unit, own);
                else inside(child);
            }
        };
        inside(figure);
    };

    /** A title such as "Models." that belongs to the start of the next paragraph. */
    let runIn = "";
    const walk = (el: Element, unit: Unit) => {
        for (const child of elementsIn(el)) {
            if (skipped(child)) continue;
            if (child.tagName === "figure") {
                readFigure(child, unit);
            } else if (has(child, UNIT)) {
                const heading = elementsIn(child).find((c) => has(c, ["ltx_title"]));
                const { number, title } = heading ? titleOf(heading) : { number: "", title: "" };
                const appendix = unit.appendix || has(child, ["ltx_appendix"]);
                const path = title ? [...unit.path, title] : unit.path;
                // "Appendix A" is complete. "4.2" and "III-B" are not.
                const label = number && (/^(\p{L}\p{Ll}{2,}|APPENDIX)/u.test(number) ? number : `${appendix ? "Appendix" : "Section"} ${number}`);
                runIn = "";
                walk(child, open(
                    { kind: "section", label: label || null, heading: path.join(" > "), anchor: attribute(child, "id") ?? null },
                    appendix, path,
                ));
                runIn = "";
            } else if (has(child, RUN_IN_TITLE)) {
                runIn = `${runIn} ${textOf(child)}`.trim();
            } else if (has(child, ["ltx_title"])) {
                continue; // read with its section
            } else if (has(child, BLOCK)) {
                const text = `${runIn} ${textOf(child)}`.trim();
                runIn = "";
                if (text) unit.blocks.push(text);
                figuresIn(child, unit);
            } else {
                walk(child, unit);
            }
        }
    };
    /** Some papers put a figure inside a paragraph. */
    const figuresIn = (el: Element, unit: Unit) => {
        for (const child of elementsIn(el)) {
            if (child.tagName === "figure") readFigure(child, unit);
            else figuresIn(child, unit);
        }
    };

    walk(article, open({ kind: "section", label: null, heading: "", anchor: null }, false, []));
    for (const unit of units) unit.part.content = unit.blocks.join("\n\n");
    // A section that only holds subsections has no text of its own.
    return { arxivId, version: Number(version), license, parts: parts.filter((part) => part.content !== "") };
}
