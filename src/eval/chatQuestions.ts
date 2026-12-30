/**
 * Questions about papers in the database, written by the agent from their abstracts on 2026-12-30.
 * `facts`: every one must be in the answer. Several spellings are separated by "|".
 */
export interface ChatQuestion {
    text: string;
    /** The paper with the answer. Missing: no paper has it, and the right reply is "no answer". */
    arxivId?: string;
    facts?: string[];
}

export const ANSWERABLE: ChatQuestion[] = [
    { text: "How many people contributed websites to the AfriCC corpus, and from how many countries?", arxivId: "2612.46969", facts: ["67|sixty-seven", "18|eighteen"] },
    { text: "What gives a decode speed split between Q4_0 and Q2_K on ARM64 phones?", arxivId: "2612.46551", facts: ["repack"] },
    { text: "How many tool-calling LLMs does SPOF-Bench evaluate?", arxivId: "2612.46406", facts: ["10|ten"] },
    { text: "How low does the character error rate on Najdi speech get?", arxivId: "2612.46332", facts: ["7.7"] },
    { text: "How much faster did the four-way tree hybrid train than the binary one?", arxivId: "2612.45954", facts: ["1.90|1.9"] },
    { text: "What character accuracy does Gemma 4 reach on non-Latin scripts after the PanGlyph recipe?", arxivId: "2612.45915", facts: ["95.9"] },
    { text: "What can be changed in a handoff note's surroundings so agents stop following stale records?", arxivId: "2612.45789", facts: ["recent|later"] },
    { text: "Can page titles mentioned in a passage help two-hop retrieval, and how much on HotpotQA?", arxivId: "2612.45681", facts: ["92.68|92.7"] },
    { text: "Does adding invented decimals and confidence intervals make LLM judges think a claim is novel?", arxivId: "2612.45628", facts: ["0.95|95"] },
    { text: "How did steering toward contradiction change the share of contradiction proofs in Qwen3-4B?", arxivId: "2612.45557", facts: ["28", "38.5"] },
    { text: "What is the lowest possible altitude error when predicting reentry of a winged vehicle?", arxivId: "2612.45056", facts: ["2.21"] },
    { text: "Can a prompt be recovered from the hidden states of a diffusion language model?", arxivId: "2612.44796", facts: ["injective|unique|recover"] },
    { text: "Which model is used to test amplifying companion time series?", arxivId: "2612.44650", facts: ["chronos-2"] },
    { text: "How does Gradient-guided Fine-Tuning avoid collapse late in training?", arxivId: "2612.44613", facts: ["kl"] },
    { text: "How much does CodeWM-RL improve held-out test success with Qwen3.5-4B?", arxivId: "2612.44518", facts: ["36.3", "44.2"] },
    { text: "What human input does AutoLabel need to annotate driving behavior?", arxivId: "2612.44468", facts: ["taxonomy", "rules"] },
    { text: "How well do medical LLMs adapt to Chinese and international healthcare guidelines?", arxivId: "2612.44412", facts: ["48"] },
    { text: "How many verified finding cards did PsyLib get out of 30,000 articles?", arxivId: "2612.44179", facts: ["59,019|59019"] },
    { text: "When a push notification is withheld, what share of its clicks goes to the following pushes?", arxivId: "2612.44087", facts: ["60"] },
    { text: "How often do agents still check the evidence when a colleague's false note may be quoted?", arxivId: "2612.43858", facts: ["27"] },
    { text: "Can you tell from tool calls which company's model another model was distilled from?", arxivId: "2612.43650", facts: ["158|60%"] },
    { text: "Which audio model really relies on pitch and energy for emotion?", arxivId: "2612.43503", facts: ["kimi"] },
];

export const UNANSWERABLE: ChatQuestion[] = [
    // The paper is there, but its abstract does not say this. The hardest kind.
    { text: "How much money did it cost to build the AfriCC corpus?" },
    { text: "How many hours of Najdi speech were recorded for NAJD?" },
    { text: "What learning rate was used to train QuadScan?" },
    { text: "Which GPU was used to train CodeWM-RL?" },
    { text: "How many employees does the company behind the push notification filter have?" },
    { text: "What are the names of the eight physicians who helped with MedGlocal-Bench?" },
    { text: "What accuracy does TitleBridge reach on the Natural Questions dataset?" },
    // No paper about it.
    { text: "What is the boiling point of ethanol?" },
    { text: "Who won the FIFA World Cup in 2018?" },
    { text: "How does CRISPR-Cas9 cut DNA?" },
    { text: "What is the recommended daily dose of vitamin D for adults?" },
    { text: "How do I renew a passport in Spain?" },
];
