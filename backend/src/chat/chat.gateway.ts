import {
  WebSocketGateway,
  SubscribeMessage,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { ForbiddenException, Logger, NotFoundException } from '@nestjs/common';
import { ChatService } from './chat.service';
import { JwtService } from '@nestjs/jwt';
import { JwtPayload } from '../auth/auth.service';
import { Server, Socket } from 'socket.io';
import { RedisService } from '../redis/redis.service';

@WebSocketGateway({
  namespace: '/app',
  cors: {
    origin: '*',
  },
})
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(ChatGateway.name);

  constructor(
    private readonly chatService: ChatService,
    private readonly jwtService: JwtService,
    private readonly redisService: RedisService,
  ) {}

  async handleConnection(client: Socket) {
    client.setMaxListeners(Math.max(client.getMaxListeners(), 30));
    const token = client.handshake.auth?.token;
    if (!token) {
      this.logger.warn('Chat socket connection rejected: no token');
      this.rejectUnauthorized(client);
      return;
    }

    try {
      const payload = this.jwtService.verify<JwtPayload>(token);
      if (payload.tokenType !== 'access') {
        throw new Error('Invalid token type');
      }
      const userId = payload.sub;
      (client as any).userId = userId;
      await this.redisService.setUserPresence(userId, 'app', client.id);
      this.redisService.attachPresenceHeartbeat(client, userId, 'app');
      this.logger.log(`Chat client connected: ${client.id} (user: ${userId})`);
    } catch {
      this.logger.warn('Chat socket connection rejected: invalid token');
      this.rejectUnauthorized(client);
    }
  }

  handleDisconnect(client: Socket) {
    this.redisService.clearPresenceHeartbeat(client);
    void this.redisService.removeSocketPresence(client.id).catch(() => null);
    this.logger.log(`Chat client disconnected: ${client.id}`);
  }

  // The /app ride room carries both chat and driver location updates.
  @SubscribeMessage('join:ride')
  async handleJoinRide(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { rideId?: unknown } | string | null,
  ) {
    const userId = (client as any).userId;
    const rideId = typeof data === 'string' ? data : data?.rideId;
    if (!userId || typeof rideId !== 'string' || !rideId.trim()) {
      client.emit('error', { message: 'Invalid ride room' });
      return;
    }
    try {
      await this.chatService.assertRideParticipant(userId, rideId);
    } catch (error) {
      if (!(error instanceof ForbiddenException || error instanceof NotFoundException)) throw error;
      client.emit('error', { message: 'Access denied to ride room' });
      return;
    }
    await client.join(`ride:${rideId}`);
    (client as any).rideId = rideId;
    this.logger.log(`User ${userId} joined chat for ride ${rideId}`);
    return { rideId };
  }

  @SubscribeMessage('send:message')
  async handleSendMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { content: string; receiverType?: string },
  ) {
    try {
      const userId = (client as any).userId;
      const rideId = (client as any).rideId;
      
      if (!rideId) {
        client.emit('error', { message: 'Not joined to any ride room' });
        return;
      }
      
      const message = await this.chatService.sendMessage(userId, rideId, {
        content: data.content,
        receiverType: data.receiverType as any,
      });

      // Broadcast to ride room
      this.server.to(`ride:${rideId}`).emit('message:sent', message);

      this.logger.log(`Message sent from ${userId} in ride ${rideId}`);
    } catch (error) {
      this.logger.error(`Failed to send message:`, error);
      client.emit('error', { message: 'Failed to send message' });
    }
  }

  private rejectUnauthorized(client: Socket) {
    client.emit('error', { code: 'UNAUTHORIZED', message: 'UNAUTHORIZED' });
    client.disconnect();
  }
}
