// Every region gets the same stack. Add one here to serve users closer to it.
export const REGIONS = ["eu-west-1", "eu-central-1"]; // Ireland, Frankfurt

// The same names in every region, so that one region can subscribe to the other without asking it.
export const PAPERS_QUEUE = "hps-papers";
export const NEW_PAPERS_TOPIC = "hps-new-papers";

// One zone can fail and two still answer.
export const ZONES = 3;

// Requests one address may send per minute to one region. More are refused before they reach a server.
export const REQUESTS_PER_MINUTE = 60;
// The same number: the page asks for the closest sentences at most once per search, so searches run out first.
export const SENTENCES_PER_MINUTE = REQUESTS_PER_MINUTE;
export const SUGGESTIONS_PER_MINUTE = 300; // one for almost every letter somebody types, and cheap
export const RERANKS_PER_MINUTE = 10; // the most expensive kind of search
