# Plan: learning from conversations, privately

Status: design, 2026-12-30. Nothing is built. It needs login and chat, which do not exist yet.

## Goal

Keep the conversations that teach us something, for example how many times a question was rewritten before
the user found a paper. Each one is private to its user. Training on them is a later step: now only the
structure is prepared.

Designed to follow the GDPR. This is not legal advice, and a real launch needs a legal review.

## Decided by the author

| Question | Answer |
|---|---|
| What is kept | Only interesting conversations |
| Encryption key | In our infrastructure (AWS KMS), tied to the authenticated user and to the stored data |
| Training data | Opt-in, and only anonymous signals and topics, no text |
| Recommendation model | A Lambda trained on public and internal data, never on private conversations |
| Regions | In the European Union, chosen for low latency across it |

## Flow

```
chat turn -> encrypted, held for a short time
conversation ends -> signals calculated -> event (numbers and ids, no text) -> SNS
    |-> SQS -> private worker:  interesting? keep it encrypted : delete it
    |-> SQS -> training worker: only with consent. Signals and topics, without user or conversation id
```

- The private copy is kept with or without consent. Consent only adds the anonymous copy.
- Text never enters a queue or a log: a dead-letter queue would keep it for days.

## Which conversations are interesting

The limits are settings, and the numbers are first guesses.

| Signal | Rule |
|---|---|
| High success | A paper opened after one question |
| Low performance | 3 or more rewrites |
| Recovered | Rewrites, then a paper opened |
| Abandoned | Rewrites, and nothing opened |
| Missing content | No good papers found |
| Weak answer | The sources do not support it, or negative feedback |
| Random 1% | Avoids learning only from extremes |

Few rewrites can also mean the user gave up, so rewrites are always read together with success.
Conversations during an outage are left out.

## Keys and access

1. The user signs in with Cognito and gets temporary AWS credentials that carry their user id.
2. Each conversation has its own data key, wrapped by KMS. The user id is part of the wrapping
   (the encryption context), so asking with another user id fails.
3. Only a session with the same user id may unwrap the key or read the row.
4. Workers may delete conversations but not decrypt them. No staff role may decrypt.
5. Deleting the wrapped key makes every copy unreadable, backups of the text included.

**What this does not promise.** A KMS administrator could change the key policy and give themselves access.
We make that hard and visible: a separate administrator role, and an audit log and an alarm on every policy
change. So the honest claim is "no one on the team has access, and any change to that is recorded", not
"it is impossible for us". The impossible version needs a key that only the user holds, and then a lost key
means a lost history. The author chose the KMS version.

## GDPR

- **Consent** is off by default, separate from the terms, stored with its version and time, and as easy to
  withdraw as to give. It applies only to later conversations.
- **Anonymous** means no one can be re-identified, also in combination. So: no ids, only broad topics, the
  week instead of the time, and nothing is released until enough different users share it (proposal: 20).
  Until then it is still personal data, and withdrawing consent deletes it.
- After release it cannot be traced back or deleted. The consent text must say so.
- **Topics** can reveal health. Patterns are only detected across groups, never for one user.
- **User rights:** see, export and delete conversations. Kept ones expire (proposal: 12 months).
- To settle before building: the legal basis for the private copy, and an impact assessment.

## Tools

- **SNS and SQS, not Kafka.** Kafka is good for replaying events, strict order and very high volume. We have
  few events, and a log that keeps them makes deletion harder. Look again if several consumers need replay.
- **CDK, in its own stack,** with the training data in another, so access is separate. CDK generates
  the CloudFormation file. Terraform would be a second tool with its own state.
- **DynamoDB** for the private conversations (proposal): access per user id, expiry, copies between regions.

Checked on the emulator (v1.0.1511) on 2026-12-30: KMS opens a data key with the right user id and refuses it
with another; a Cognito user pool, an identity pool and a DynamoDB table can be created. Not checked: the full
sign-in, access rules per user, copies between regions. AWS says not to use the emulator to test security.

## Slices, after chat (slice 9 of the platform plan)

1. Login, the keys, and the private store, with tests that one user cannot read another's.
2. Signals and events, and the private worker.
3. Consent, export and delete.
4. The training worker and its separate store. No training yet.
