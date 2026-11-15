import { IoAdapter } from '@nestjs/platform-socket.io';
import { Decoder, Encoder, Packet } from 'socket.io-parser';
import { stripSecrets } from './strip-secrets';

/**
 * Socket.IO encodes every outgoing packet through its parser, room broadcasts
 * and the Redis adapter included, so cleaning here covers every gateway emit.
 */
class SafeEncoder extends Encoder {
  encode(packet: Packet) {
    return super.encode({ ...packet, data: stripSecrets(packet.data) });
  }
}

export const safeParser = { Encoder: SafeEncoder, Decoder };

export class SafeIoAdapter extends IoAdapter {
  createIOServer(port: number, options?: any) {
    return super.createIOServer(port, { ...options, parser: safeParser });
  }
}
