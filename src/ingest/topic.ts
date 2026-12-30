import { PublishBatchCommand, SNSClient } from "@aws-sdk/client-sns";

import { QUEUE_BATCH } from "./queue";

/**
 * Sends to every queue that is subscribed: one per region. SNS keeps trying for days when a
 * region is down, so the other region does not have to wait for it.
 */
export function createTopic(TopicArn: string, client = new SNSClient()) {
    return async (messages: string[]): Promise<void> => {
        for (let i = 0; i < messages.length; i += QUEUE_BATCH) {
            const { Failed = [] } = await client.send(new PublishBatchCommand({
                TopicArn,
                PublishBatchRequestEntries: messages.slice(i, i + QUEUE_BATCH)
                    .map((Message, n) => ({ Id: String(n), Message })),
            }));
            if (Failed.length > 0) throw new Error(`could not publish ${Failed.length} messages: ${Failed[0]?.Message}`);
        }
    };
}
