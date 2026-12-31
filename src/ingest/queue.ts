import {
    DeleteMessageBatchCommand, ReceiveMessageCommand, SendMessageBatchCommand, SQSClient,
} from "@aws-sdk/client-sqs";

/** The most messages SQS sends, returns or deletes in one call. */
export const QUEUE_BATCH = 10;

export interface QueueMessage {
    body: string;
    /** Needed to delete the message. Changes every time it is received. */
    receipt: string;
    /** How many times it was received, this time included. */
    tries: number;
}

export interface Queue {
    send: (bodies: string[]) => Promise<void>;
    /** Waits up to 20 s for messages. Returns none when the queue is empty. */
    receive: (signal?: AbortSignal) => Promise<QueueMessage[]>;
    remove: (messages: QueueMessage[]) => Promise<void>;
}

/** For the API: a user is waiting, so give up quickly. Reading a queue needs the default, which waits 20 s. */
export const impatientClient = () =>
    new SQSClient({ maxAttempts: 2, requestHandler: { connectionTimeout: 1000, requestTimeout: 2000 } });

export function createSqsQueue(QueueUrl: string, client = new SQSClient()): Queue {
    // These calls can succeed for some messages and fail for others, without throwing.
    const check = (action: string, failed: { Message?: string | undefined }[] = []) => {
        if (failed.length > 0) throw new Error(`could not ${action} ${failed.length} messages: ${failed[0]?.Message}`);
    };
    return {
        async send(bodies) {
            for (let i = 0; i < bodies.length; i += QUEUE_BATCH) {
                const Entries = bodies.slice(i, i + QUEUE_BATCH)
                    .map((MessageBody, n) => ({ Id: String(n), MessageBody }));
                check("send", (await client.send(new SendMessageBatchCommand({ QueueUrl, Entries }))).Failed);
            }
        },
        async receive(abortSignal) {
            const { Messages = [] } = await client.send(
                new ReceiveMessageCommand({
                    QueueUrl,
                    MaxNumberOfMessages: QUEUE_BATCH,
                    WaitTimeSeconds: 20,
                    MessageSystemAttributeNames: ["ApproximateReceiveCount"],
                }),
                abortSignal ? { abortSignal } : {},
            );
            return Messages.map((m) => ({
                body: m.Body ?? "",
                receipt: m.ReceiptHandle ?? "",
                tries: Number(m.Attributes?.ApproximateReceiveCount ?? 1),
            }));
        },
        async remove(messages) {
            if (messages.length === 0) return;
            const Entries = messages.map(({ receipt }, n) => ({ Id: String(n), ReceiptHandle: receipt }));
            check("delete", (await client.send(new DeleteMessageBatchCommand({ QueueUrl, Entries }))).Failed);
        },
    };
}
