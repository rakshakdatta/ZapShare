// Moves files over one or more WebRTC data channels. Each file is cut into blocks, and
// every channel takes the next block as soon as it can, so a slow one does not hold up
// the others. On a channel, a block is one JSON header followed by its bytes in chunks.
import type { FileInfo } from './transfer';

// Both devices run this file, so they always agree on these sizes.
const chunkBytes = 64 * 1024;
const blockBytes = 1024 * 1024;
// How much may be on the way, unconfirmed, across all channels together.
const windowBlocks = 10;
// Even with many channels, each one keeps a few blocks on the way.
const minBlocksPerChannel = 3;
const bufferLimit = 1024 * 1024;
// The receiver refuses to hold more than this before writing it.
const maxQueuedBytes = 48 * 1024 * 1024;
const idleTimeout = 45_000;

type Progress = (fileIndex: number, fileBytes: number) => void;
type Block = { index: number; offset: number; length: number };
type Sink = {
  write(offset: number, parts: ArrayBuffer[]): void | Promise<void>;
  finish(): Promise<Blob | undefined>;
  abort(): void | Promise<void>;
};

// Resolves on the next matching event, or fails if the channel closes or goes quiet.
function waitFor(channel: RTCDataChannel, listen: (wake: () => void) => () => void) {
  return new Promise<void>((resolve, reject) => {
    if (channel.readyState !== 'open') {
      reject(new Error('The file connection closed.'));
      return;
    }
    const timeout = setTimeout(() => finish(new Error('The other device stopped responding.')), idleTimeout);
    const onClose = () => finish(new Error('The file connection closed.'));
    const stop = listen(() => finish());
    channel.addEventListener('close', onClose);
    channel.addEventListener('error', onClose);

    function finish(error?: Error) {
      clearTimeout(timeout);
      stop();
      channel.removeEventListener('close', onClose);
      channel.removeEventListener('error', onClose);
      if (error) reject(error);
      else resolve();
    }
  });
}

function drained(channel: RTCDataChannel) {
  return waitFor(channel, (wake) => {
    channel.addEventListener('bufferedamountlow', wake);
    return () => channel.removeEventListener('bufferedamountlow', wake);
  });
}

// One channel's share of a file: send blocks until none are left, then wait for the replies.
async function sendBlocks(
  channel: RTCDataChannel,
  file: File,
  index: number,
  limit: number,
  take: () => number | undefined,
  onAck: (bytes: number) => void,
) {
  const pending = new Map<number, number>();
  let invalid: Error | undefined;
  let wake: (() => void) | undefined;

  function onMessage({ data }: MessageEvent) {
    const ack = typeof data === 'string' ? JSON.parse(data) : null;
    const length = ack?.type === 'ack' && ack.index === index ? pending.get(ack.offset) : undefined;
    if (length === undefined) {
      invalid = new Error('The receiver sent an invalid acknowledgment.');
    } else {
      pending.delete(ack.offset);
      onAck(length);
    }
    wake?.();
  }

  // Waits only while `blocked` is true. Each acknowledgment checks again.
  async function waitWhile(blocked: () => boolean) {
    while (!invalid && blocked()) {
      await waitFor(channel, (resolve) => {
        wake = resolve;
        return () => { wake = undefined; };
      });
    }
    if (invalid) throw invalid;
  }

  channel.addEventListener('message', onMessage);
  try {
    for (;;) {
      await waitWhile(() => pending.size >= limit);
      const offset = take();
      if (offset === undefined) break;
      const length = Math.min(blockBytes, file.size - offset);
      const data = await file.slice(offset, offset + length).arrayBuffer();
      pending.set(offset, length);
      channel.send(JSON.stringify({ type: 'block', index, offset, length }));
      for (let start = 0; start < length; start += chunkBytes) {
        if (channel.bufferedAmount > bufferLimit) await drained(channel);
        channel.send(data.slice(start, start + chunkBytes));
      }
    }
    await waitWhile(() => pending.size > 0);
  } finally {
    channel.removeEventListener('message', onMessage);
  }
}

export async function sendFiles(channels: RTCDataChannel[], files: File[], onProgress: Progress) {
  for (const channel of channels) channel.bufferedAmountLowThreshold = bufferLimit;
  const limit = Math.max(minBlocksPerChannel, Math.floor(windowBlocks / channels.length));

  for (const [index, file] of files.entries()) {
    // An empty file still needs one empty block, so the receiver creates it.
    const blocks = Math.max(1, Math.ceil(file.size / blockBytes));
    let next = 0;
    let confirmed = 0;
    const take = () => (next < blocks ? blockBytes * next++ : undefined);
    // The file is done only when the receiver has written all of it.
    await Promise.all(channels.map((channel) =>
      sendBlocks(channel, file, index, limit, take, (bytes) => {
        confirmed += bytes;
        onProgress(index, confirmed);
      }),
    ));
  }
}

export function folderPicker() {
  return (window as Window & {
    showDirectoryPicker?: (options: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
  }).showDirectoryPicker;
}

// Where an arriving file goes. Blocks may come in any order.
async function createSink(name: string, directory?: FileSystemDirectoryHandle): Promise<Sink> {
  if (!directory) {
    const blocks: ArrayBuffer[][] = [];
    return {
      write: (offset, parts) => { blocks[offset / blockBytes] = parts; },
      async finish() {
        const blob = new Blob(blocks.flat(), { type: 'application/octet-stream' });
        blocks.length = 0;
        return blob;
      },
      abort: () => { blocks.length = 0; },
    };
  }

  const extensionIndex = name.lastIndexOf('.');
  const stem = extensionIndex > 0 ? name.slice(0, extensionIndex) : name;
  const extension = extensionIndex > 0 ? name.slice(extensionIndex) : '';
  let outputName = name;
  for (let count = 1; ; count++) {
    try {
      await directory.getFileHandle(outputName);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotFoundError') break;
      if (!(error instanceof DOMException && error.name === 'TypeMismatchError')) throw error;
    }
    outputName = `${stem} (${count})${extension}`;
  }

  const handle = await directory.getFileHandle(outputName, { create: true });
  try {
    const writer = await handle.createWritable();
    return {
      async write(offset, parts) {
        let position = offset;
        for (const data of parts) {
          await writer.write({ type: 'write', position, data });
          position += data.byteLength;
        }
      },
      async finish() {
        await writer.close();
        return undefined;
      },
      async abort() {
        try {
          await writer.abort();
        } finally {
          await directory.removeEntry(outputName);
        }
      },
    };
  } catch (error) {
    await directory.removeEntry(outputName).catch(() => undefined);
    throw error;
  }
}

type ReceiveOptions = {
  directory?: FileSystemDirectoryHandle;
  onProgress: Progress;
  onFile: (index: number, blob: Blob | undefined) => void;
  onDone: () => void;
  onError: (error: unknown) => void;
};

// Collects blocks from every channel that is attached, and writes them one at a time.
export function createReceiver(files: FileInfo[], options: ReceiveOptions) {
  let index = 0;
  let written = 0;
  // Blocks of the current file already announced, to reject repeats.
  let claimed = new Set<number>();
  let sink: Sink | undefined;
  let stopped = false;
  let queuedBytes = 0;
  let queue = Promise.resolve();
  const detach: (() => void)[] = [];

  function stop() {
    if (stopped) return;
    stopped = true;
    detach.forEach((remove) => remove());
    void queue.then(() => sink?.abort()).catch(() => undefined);
  }

  function fail(error: unknown) {
    if (stopped) return;
    stop();
    options.onError(error);
  }

  async function write(channel: RTCDataChannel, block: Block, parts: ArrayBuffer[]) {
    const file = files[index];
    sink ??= await createSink(file.name, options.directory);
    if (stopped) return;
    if (block.length > 0) await sink.write(block.offset, parts);
    if (stopped) return;
    written += block.length;

    const fileDone = written === file.size;
    if (fileDone) {
      const blob = await sink.finish();
      sink = undefined;
      if (stopped) return;
      options.onFile(index, blob);
    }
    options.onProgress(index, written);
    const reply = JSON.stringify({ type: 'ack', index: block.index, offset: block.offset });
    if (fileDone) {
      // Move on before replying: the reply lets the sender start the next file.
      index++;
      written = 0;
      claimed = new Set();
    }
    channel.send(reply);
    if (index === files.length) {
      stop();
      options.onDone();
    }
  }

  function complete(channel: RTCDataChannel, block: Block, parts: ArrayBuffer[]) {
    queue = queue.then(async () => {
      try {
        if (!stopped) await write(channel, block, parts);
      } catch (error) {
        fail(error);
      } finally {
        queuedBytes -= block.length;
      }
    });
  }

  function attach(channel: RTCDataChannel) {
    // The block this channel is in the middle of.
    let block: Block | undefined;
    let parts: ArrayBuffer[] = [];
    let got = 0;

    function header(data: unknown) {
      const next = typeof data === 'string' ? JSON.parse(data) : null;
      const file = files[index];
      if (
        block || !file || next?.type !== 'block' || next.index !== index ||
        !Number.isSafeInteger(next.offset) || next.offset < 0 || next.offset % blockBytes !== 0 ||
        (next.offset >= file.size && !(file.size === 0 && next.offset === 0)) ||
        next.length !== Math.min(blockBytes, file.size - next.offset) ||
        claimed.has(next.offset)
      ) {
        throw new Error('The sender sent an invalid file message.');
      }
      claimed.add(next.offset);
      block = { index, offset: next.offset, length: next.length };
      parts = [];
      got = 0;
    }

    function chunk(data: ArrayBuffer) {
      if (!block || data.byteLength === 0 || data.byteLength > chunkBytes || got + data.byteLength > block.length) {
        throw new Error('The sender sent an invalid file chunk.');
      }
      queuedBytes += data.byteLength;
      if (queuedBytes > maxQueuedBytes) throw new Error('The sender exceeded the receive buffer.');
      parts.push(data);
      got += data.byteLength;
    }

    function onMessage({ data }: MessageEvent) {
      if (stopped) return;
      try {
        if (data instanceof ArrayBuffer) chunk(data);
        else header(data);
        if (block && got === block.length) {
          complete(channel, block, parts);
          block = undefined;
        }
      } catch (error) {
        fail(error);
      }
    }

    channel.addEventListener('message', onMessage);
    detach.push(() => channel.removeEventListener('message', onMessage));
  }

  return { attach, stop };
}
