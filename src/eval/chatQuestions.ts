/**
 * Questions about papers in the database, written by the agent: from their abstracts on 2026-12-30, and from their
 * full text on 2026-12-31.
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

/** The answer is in a section or a caption, and not in the abstract. */
export const IN_THE_BODY: ChatQuestion[] = [
    { text: "Without ties, how large is the MT-Bench gap on items with at least three votes?", arxivId: "2612.43286", facts: ["12.3", "18.1"] },
    { text: "To how many coordinates does the bottleneck in ELF reduce each row?", arxivId: "2612.44796", facts: ["128"] },
    { text: "How many links does the median clock have in MethylGraph?", arxivId: "2612.46034", facts: ["140"] },
    { text: "What is the most common antisemitic concept in the labeled posts, and how many posts have it?", arxivId: "2612.45229", facts: ["conspiracy", "607"] },
    { text: "What RMSE did GPT-6.0 Sol reach with a plain prompt without domain chain of thought?", arxivId: "2612.44447", facts: ["326"] },
    { text: "How many tokens are used to train the gene matrices of MASA?", arxivId: "2612.42686", facts: ["4m|4 m", "10m|10 m"] },
    { text: "How often did gpt-5-5 cite the twin document in the first seat and in the last seat?", arxivId: "2612.45621", facts: ["0.4881|48.8", "0.0982|9.8"] },
    { text: "Which models have a stretch of training with a constant learning rate and data mixture?", arxivId: "2612.45730", facts: ["smollm2", "smollm3", "apertus"] },
    { text: "How often is the simulated user justified when it ends a coding session?", arxivId: "2612.46964", facts: ["80.85|80.9"] },
    { text: "How much VRAM is freed by removing Python and PyTorch from the hot path?", arxivId: "2612.47041", facts: ["1.3"] },
    { text: "What does Gemma-26B score on MDP-test768 without and with the image transform tool?", arxivId: "2612.45915", facts: ["61.8", "70"] },
    { text: "What recall does Nova Pro reach with automatically translated image prompts?", arxivId: "2612.45639", facts: ["73"] },
    { text: "What share of source pairs is left after the class-contrast, uncertainty and word alignment filters?", arxivId: "2612.44570", facts: ["9.3"] },
    { text: "In what share of transplants does GPT-2 Coconut compute with the donor's value?", arxivId: "2612.46372", facts: ["66"] },
    { text: "What tetrad concordance does cosine similarity reach for Qwen, compared with transition affinity?", arxivId: "2612.43441", facts: ["0.518", "0.550|0.55"] },
    { text: "At which block does the active region of the attention heads begin in Qwen3-0.6B-Base?", arxivId: "2612.45342", facts: ["47"] },
    { text: "How many trajectories does each policy generate per step in the online GRPO runs with veRL and SGLang?", arxivId: "2612.46746", facts: ["128"] },
    { text: "By how many points does one retrieved solution in the prompt raise GSM8K accuracy?", arxivId: "2612.44519", facts: ["11.8"] },
    { text: "What share of generated safety samples does the Gemma-3-27B verifier reject?", arxivId: "2612.43401", facts: ["5"] },
    { text: "How many frames can a gaming agent get from one call to observe()?", arxivId: "2612.43281", facts: ["eight|8"] },
    { text: "From which web corpora did native speakers review samples of African languages?", arxivId: "2612.46969", facts: ["glotcc", "hplt", "fineweb", "madlad"] },
    { text: "Which GPU was used to train CodeWM-RL?", arxivId: "2612.44518", facts: ["v100"] },
    { text: "How does base accuracy correlate with the change under the Authoritarian-Left persona?", arxivId: "2612.45650", facts: ["0.79"] },
    { text: "What accuracy does the Q4_K_M baseline of Ling-3.0-tiny reach?", arxivId: "2612.46551", facts: ["88|176"] },
];

export const UNANSWERABLE: ChatQuestion[] = [
    // The paper is there, but it does not say this. The hardest kind. Checked in the full text where we have it.
    { text: "How much money did it cost to build the AfriCC corpus?" },
    { text: "How many hours of Najdi speech were recorded for NAJD?" },
    { text: "How much did the electricity to train QuadScan cost?" },
    { text: "How many people rated the games that CodeWM-RL learned?" },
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
