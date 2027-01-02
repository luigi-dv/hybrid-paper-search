# Plan: tags, and answers that show their evidence

Asked for by the author on 2026-12-31. Separate from the current build. **Nothing here starts before the current build is
in `main`.**

## Before it starts

The current build is the full text of open papers. It is finished when:

- Ask reads the matching sections and cites them ("Section 4.2"), and its test questions show that it did not get worse
- `full-text-search` is merged into `main`, and `main` is pushed

## How the branches work

```
main
 └── release/ui                 starts from main when the current build is in it
      ├── ui/tags-*             feature 1, one or more branches
      ├── ui/evidence-*         feature 2
      ├── ui/ask-evidence-*     feature 3
      └── ui/explore-*          feature 4
```

- A feature is not a branch. It has as many branches as it has parts that can be reviewed alone.
- Every branch starts from `release/ui` and goes back into it when `harness/gates.sh` passes and the author has reviewed it.
- A feature is done when all its branches are in `release/ui` and its checks below pass.
- One pull request merges `release/ui` into `main`: that is the release. It lists the features and their measurements.
- Fixes for `main` go into `main` first, and from there into `release/ui`.

## Feature 1: tags with live suggestions

Typing `@` or `author:` in the search field suggests names from the database. A chosen tag narrows the search.

| Branch | What it adds |
|---|---|
| `ui/tags-api` (built) | Suggestions for authors and categories, with the number of papers. An author tag matches one full name: today "Maria Chen" also finds a paper by Maria Silva and Wei Chen. |
| `ui/tags-field` (built) | The tags `author:`, `topic:` and `year:` in the search field, by keyboard and screen reader too. They stay in the page address. |
| `ui/tags-everywhere` (built) | Authors and categories in results add a tag when clicked. The same tags in Ask. |

Checks: suggestions are measured, with 100 ms on this Mac as the goal. No invented names: only what is stored.
Limit: arXiv gives names, not identities, so two people with one name look like one. The page must say so.
Later: `paper:` (needs feature 4) and `type:` for figures, tables or sections.

## Feature 2: evidence in search results

| Branch | What it adds |
|---|---|
| `ui/evidence-formulas` (built) | Formulas drawn instead of `$s_{k}$`, readable by screen readers |
| `ui/evidence-sentence` (built) | The sentence that fits the question best is highlighted in the section |
| `ui/evidence-short-searches` | **Important.** Marks that help also with one to three words: [short-searches.md](short-searches.md) |
| `ui/evidence-cards` | Figures and tables look different from text |

Checks: the choice of the sentence is measured on our own questions, and so is its time. It may take about a second for all
results, so perhaps only the first ones get it. Without the ML service there is no highlight, and nothing pretends otherwise.
Open: show the figures themselves? We store only their captions, and a figure can have another license than its paper.

## Feature 3: evidence in answers

Needs feature 2 and an Ask that reads sections.

| Branch | What it adds |
|---|---|
| `ui/ask-evidence-api` | For each citation, the sentence behind it |
| `ui/ask-evidence-page` | That sentence next to the citation, by mouse, touch and keyboard |

Checks: how often the sentence really supports the answer, read by a person. A citation without a clear sentence says so.

## Feature 4: places to explore

| Branch | What it adds |
|---|---|
| `ui/explore-paper` | A page for each paper: its sections, the matching ones marked, and a field to ask only this paper. Adds the `paper:` tag. |
| `ui/explore-author` | An author's papers, topics and co-authors, always with "in our N papers" |

Checks: a paper without an open license shows its abstract and says why there is no more.

## Not in this plan

- A backend for the page (BFF). It fits better with private conversations, which need sign-in: [conversations.md](conversations.md).
