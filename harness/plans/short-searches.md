# Card: good marks for very short searches

**Important.** Asked for by the author on 2027-01-02. Its own task, on its own branch from `release/ui`: `ui/evidence-short-searches`.
Nothing of it is written yet.

## The problem

Search marks the sentence closest to what was typed. With a question this works. With one to three words some marks say nothing:

| Search | Marked | Score |
|---|---|---|
| recommendation with llms | "We declare that all the generated content of LLMs has been reviewed by the authors." | 8.36 |
| bias in language models | "We see no specific risk beyond those common to work on language models." | 8.63 |
| low resource languages | "We study this question on focused crawling for low-resource languages, a widespread and open problem" (good) | 9.89 |

The score alone does not tell them apart. Of 23 passages from 10 short searches, 10 get a mark (`harness/FACTS.md`).

## Why it is hard

A topic is not a question, so no sentence "answers" it. What helps a reader is probably a sentence that says what the paper does about
the topic, and not one that only contains the words.

## Ways to try

1. No marks under a number of words. Simple, but it also loses the good ones.
2. A higher lowest score for short searches.
3. Leave out sentences that are never useful: declarations, acknowledgements, captions such as "Notation as in Figure 3".
4. Ask the model a full question, such as "What does this paper do about {search}?".
5. Show the sentence of the abstract that fits best, instead of one from a section.

## Steps

1. Collect about 50 short searches. Real ones from the author are better than invented ones.
2. A person marks for each passage: useful, harmless or misleading. The agent can prepare the list, the author decides.
3. Keep half aside. Compare the ways on the first half, then check the winner once on the other half.
4. Build the winner, and measure its time.

## Done when

- At most 1 in 10 marks for short searches is misleading, on the half that was kept aside. The author may change this number.
- Full questions do not get worse: still 48 of 49 right papers with a mark.
- The result is in `harness/FACTS.md`, also when nothing helps.
